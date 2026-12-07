//! SPEC-003 tests. A fake OIDC provider on a real socket stands in for Keycloak, so every ID token check is
//! exercised with tokens the test controls. Sessions live in a throwaway Postgres schema.

use std::sync::{Arc, Mutex, OnceLock};

use axum::{
    body::Body,
    extract::State as AxState,
    http::{header, HeaderMap, Request, StatusCode},
    routing::{get, post},
    Form, Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use http_body_util::BodyExt;
use rsa::{
    pkcs1v15::SigningKey,
    signature::{SignatureEncoding, Signer},
    traits::PublicKeyParts,
    RsaPrivateKey,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

use super::*;
use crate::db::{self, test_db::TestDb};

const ISSUER: &str = "http://idp.public.test/realms/hhd";
const CLIENT_ID: &str = "hhd-web";
const CLIENT_SECRET: &str = "hhd-web-secret-local-only";
const GOOD_CODE: &str = "good-code-1234567890";

fn rsa_key(which: usize) -> &'static RsaPrivateKey {
    static KEYS: [OnceLock<RsaPrivateKey>; 2] = [OnceLock::new(), OnceLock::new()];
    KEYS[which].get_or_init(|| RsaPrivateKey::new(&mut rand::thread_rng(), 2048).unwrap())
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64
}

type Tweak = Box<dyn Fn(&mut Value) + Send>;

/// How the fake signs the ID token.
#[derive(Clone, Copy)]
enum Sig {
    Rs256,
    /// RS256 with a key that isn't in the JWKS.
    OtherKey,
    None,
    /// HS256 keyed with the client secret: the classic algorithm-confusion attack.
    Hs256,
}

#[derive(Default)]
struct FakeState {
    challenge: Option<String>,
    nonce: Option<String>,
    /// Applied to the default claims, then the token is signed with `sig`.
    tweak: Option<Tweak>,
    sig: Option<Sig>,
}

#[derive(Clone)]
struct Fake(Arc<Mutex<FakeState>>);

fn jwt(header: Value, claims: &Value, sig: Sig) -> String {
    let b64 = |v: &Value| URL_SAFE_NO_PAD.encode(serde_json::to_vec(v).unwrap());
    let input = format!("{}.{}", b64(&header), b64(claims));
    let signature = match sig {
        Sig::Rs256 => SigningKey::<Sha256>::new(rsa_key(0).clone()).sign(input.as_bytes()).to_vec(),
        Sig::OtherKey => SigningKey::<Sha256>::new(rsa_key(1).clone()).sign(input.as_bytes()).to_vec(),
        Sig::None => vec![],
        Sig::Hs256 => {
            use hmac::{Hmac, Mac};
            let mut mac = Hmac::<Sha256>::new_from_slice(CLIENT_SECRET.as_bytes()).unwrap();
            mac.update(input.as_bytes());
            mac.finalize().into_bytes().to_vec()
        }
    };
    format!("{input}.{}", URL_SAFE_NO_PAD.encode(signature))
}

async fn discovery() -> Json<Value> {
    Json(json!({
        "issuer": ISSUER,
        "authorization_endpoint": format!("{ISSUER}/protocol/openid-connect/auth"),
        // Advertised on the public URL; the API must call them on the internal one.
        "token_endpoint": format!("{ISSUER}/protocol/openid-connect/token"),
        "jwks_uri": format!("{ISSUER}/protocol/openid-connect/certs"),
        "end_session_endpoint": format!("{ISSUER}/protocol/openid-connect/logout"),
        "response_types_supported": ["code"],
        "subject_types_supported": ["public"],
        "id_token_signing_alg_values_supported": ["RS256"],
    }))
}

async fn jwks() -> Json<Value> {
    let key = rsa_key(0).to_public_key();
    Json(json!({ "keys": [{
        "kty": "RSA", "use": "sig", "alg": "RS256", "kid": "k1",
        "n": URL_SAFE_NO_PAD.encode(key.n().to_bytes_be()),
        "e": URL_SAFE_NO_PAD.encode(key.e().to_bytes_be()),
    }]}))
}

async fn token(AxState(fake): AxState<Fake>, headers: HeaderMap, Form(form): Form<std::collections::HashMap<String, String>>) -> Result<Json<Value>, StatusCode> {
    let basic = format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!("{CLIENT_ID}:{CLIENT_SECRET}")));
    if headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) != Some(basic.as_str()) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let st = fake.0.lock().unwrap();
    let verifier = form.get("code_verifier").ok_or(StatusCode::BAD_REQUEST)?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    if form.get("grant_type").map(String::as_str) != Some("authorization_code")
        || form.get("code").map(String::as_str) != Some(GOOD_CODE)
        || st.challenge.as_deref() != Some(challenge.as_str())
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut claims = json!({
        "iss": ISSUER, "aud": CLIENT_ID, "azp": CLIENT_ID, "sub": "user-1",
        "iat": now(), "exp": now() + 300, "nonce": st.nonce,
        "name": "Ada User", "preferred_username": "user", "email": "user@hhd.local",
        "roles": ["user", "default-roles-hhd", "offline_access"],
    });
    if let Some(tweak) = &st.tweak {
        tweak(&mut claims);
    }
    let sig = st.sig.unwrap_or(Sig::Rs256);
    let alg = match sig {
        Sig::Rs256 | Sig::OtherKey => "RS256",
        Sig::None => "none",
        Sig::Hs256 => "HS256",
    };
    let id_token = jwt(json!({ "alg": alg, "typ": "JWT", "kid": "k1" }), &claims, sig);
    Ok(Json(json!({ "access_token": "at", "token_type": "Bearer", "expires_in": 300, "id_token": id_token })))
}

/// Starts the fake provider and returns it with its internal base URL.
async fn start_fake() -> (Fake, String) {
    // Generate the signing keys now, before the API's first request. RSA-2048 key generation in the debug
    // profile is slow, and done lazily in the JWKS handler it raced the API's 10-second HTTP timeout: under
    // CPU load, tests waiting on the shared `OnceLock` failed discovery with "JWKS fetch failed" (issue #32).
    tokio::task::spawn_blocking(|| (rsa_key(0), rsa_key(1))).await.unwrap();
    let fake = Fake(Arc::new(Mutex::new(FakeState::default())));
    let app = Router::new()
        .route("/.well-known/openid-configuration", get(discovery))
        .route("/protocol/openid-connect/certs", get(jwks))
        .route("/protocol/openid-connect/token", post(token))
        .with_state(fake.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (fake, base)
}

fn settings(internal_url: &str, public_url: &str) -> OidcSettings {
    OidcSettings {
        public_url: public_url.into(),
        issuer: ISSUER.into(),
        internal_url: internal_url.into(),
        client_id: CLIENT_ID.into(),
        client_secret: CLIENT_SECRET.into(),
    }
}

struct Harness {
    app: Router,
    auth: Arc<Auth>,
    fake: Fake,
    pool: PgPool,
}

impl Harness {
    async fn new(url: &str, public_url: &str) -> Self {
        let (fake, base) = start_fake().await;
        let pool = db::connect_and_migrate(url).await.unwrap();
        let auth = Arc::new(Auth::new(Some(settings(&base, public_url)), pool.clone()));
        Self { app: router(auth.clone()), auth, fake, pool }
    }

    async fn send(&self, req: Request<Body>) -> axum::response::Response {
        self.app.clone().oneshot(req).await.unwrap()
    }

    /// `GET /api/auth/login`; returns the redirect's query parameters and the login cookie.
    async fn login(&self, return_to: Option<&str>) -> (std::collections::HashMap<String, String>, String, HeaderMap) {
        let uri = match return_to {
            Some(r) => format!("/api/auth/login?returnTo={}", urlencode(r)),
            None => "/api/auth/login".into(),
        };
        let res = self.send(Request::get(uri).body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        let location = res.headers()[header::LOCATION].to_str().unwrap().to_owned();
        assert!(location.starts_with(&format!("{ISSUER}/protocol/openid-connect/auth?")), "{location}");
        let params = reqwest::Url::parse(&location).unwrap().query_pairs().into_owned().collect();
        let set = res.headers()[header::SET_COOKIE].to_str().unwrap();
        let cookie = set.split(';').next().unwrap().to_owned();
        (params, cookie, res.headers().clone())
    }

    /// A full login up to the callback. Returns the callback response.
    async fn sign_in_with(&self, return_to: Option<&str>, state_override: Option<&str>, code: &str) -> axum::response::Response {
        let (params, cookie, _) = self.login(return_to).await;
        {
            let mut st = self.fake.0.lock().unwrap();
            st.challenge = Some(params["code_challenge"].clone());
            st.nonce = Some(params["nonce"].clone());
        }
        let state = state_override.unwrap_or(&params["state"]);
        let uri = format!("/api/auth/callback?code={code}&state={}", urlencode(state));
        self.send(Request::get(uri).header(header::COOKIE, cookie).body(Body::empty()).unwrap()).await
    }

    async fn sign_in(&self) -> String {
        let res = self.sign_in_with(None, None, GOOD_CODE).await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        session_cookie(&res).expect("a session cookie")
    }

    /// Stores a choice directly, as if it had been made earlier.
    async fn store_choice(&self, subject: &str, account_type: &str) {
        sqlx::query("INSERT INTO account_type (subject, account_type) VALUES ($1, $2)")
            .bind(subject)
            .bind(account_type)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    /// `POST /api/me/account-type` with a raw body, a content type and an origin.
    async fn post_type(&self, cookie: Option<&str>, origin: Option<&str>, content_type: Option<&str>, body: &str) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::post("/api/me/account-type");
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(ct) = content_type {
            req = req.header(header::CONTENT_TYPE, ct);
        }
        let res = self.send(req.body(Body::from(body.to_owned())).unwrap()).await;
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, headers, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn choose(&self, cookie: &str, account_type: &str) -> (StatusCode, HeaderMap, Value) {
        let body = json!({ "accountType": account_type }).to_string();
        self.post_type(Some(cookie), Some("http://localhost:8080"), Some("application/json"), &body).await
    }

    async fn count(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    async fn sessions(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM auth_session").fetch_one(&self.pool).await.unwrap()
    }

    async fn me(&self, cookie: Option<&str>) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::get("/api/me");
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        let res = self.send(req.body(Body::empty()).unwrap()).await;
        let (status, headers) = (res.status(), res.headers().clone());
        let body = res.into_body().collect().await.unwrap().to_bytes();
        (status, headers, serde_json::from_slice(&body).unwrap())
    }

    fn set(&self, sig: Sig, tweak: impl Fn(&mut Value) + Send + 'static) {
        let mut st = self.fake.0.lock().unwrap();
        st.sig = Some(sig);
        st.tweak = Some(Box::new(tweak));
    }
}

fn urlencode(s: &str) -> String {
    reqwest::Url::parse_with_params("http://x/", [("v", s)]).unwrap().query().unwrap()[2..].to_owned()
}

/// `hhd_session=<id>` from the response, if it sets a non-empty one.
fn session_cookie(res: &axum::response::Response) -> Option<String> {
    res.headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|v| v.to_str().unwrap())
        .find(|v| v.starts_with("hhd_session=") && !v.starts_with("hhd_session=;"))
        .map(|v| v.split(';').next().unwrap().to_owned())
}

fn set_cookies(res: &axum::response::Response) -> Vec<String> {
    res.headers().get_all(header::SET_COOKIE).iter().map(|v| v.to_str().unwrap().to_owned()).collect()
}

async fn with_harness<F, Fut>(public_url: &'static str, test: F)
where
    F: FnOnce(Harness) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send,
{
    TestDb::create().await.run(|url| async move { test(Harness::new(&url, public_url).await).await }).await
}

// ---- The two session lookups (#241) ----

/// Both lookups are static literals that must apply the same session checks and read the same columns (AC-003-6,
/// AC-002-58): only the statement differs, so a change to one copy that misses the other fails here.
#[test]
fn ac_002_58_session_lookups_share_one_predicate_and_column_list() {
    let predicate = "WHERE s.id_hash = $1 \
                     AND s.created_at > now() - make_interval(secs => $2) \
                     AND s.last_seen_at > now() - make_interval(secs => $3)";
    let (touch_head, touch_rest) = SESSION_LOOKUP_TOUCH.split_once(" WHERE ").expect("touching lookup has a WHERE");
    let (touch_where, touch_columns) = touch_rest.split_once(" RETURNING ").expect("touching lookup returns columns");
    let (read_head, read_where) = SESSION_LOOKUP_READ.split_once(" FROM auth_session s ").expect("read lookup reads auth_session");
    let read_columns = read_head.strip_prefix("SELECT ").expect("read lookup is a SELECT");

    assert_eq!(format!("WHERE {touch_where}"), predicate);
    assert_eq!(read_where, predicate);
    assert!(SESSION_LOOKUP_TOUCH.contains(predicate) && SESSION_LOOKUP_READ.contains(predicate));
    assert_eq!(touch_columns, read_columns);
    assert_eq!(touch_head, "UPDATE auth_session s SET last_seen_at = now()");
    // Only the touching lookup writes.
    assert!(!SESSION_LOOKUP_READ.contains("UPDATE") && !SESSION_LOOKUP_READ.contains("SET "));
}

// ---- Configuration ----

#[test]
fn ac_003_6_cookie_secure_rule_reads_public_url_config() {
    for local in ["http://localhost", "http://localhost:8080", "http://localhost/"] {
        assert!(!secure_cookies(local), "{local}");
    }
    for public in ["https://hhd.example", "https://localhost:8080", "http://hhd.example", "http://localhost.evil.test", "http://127.0.0.1:8080"] {
        assert!(secure_cookies(public), "{public}");
    }
}

#[test]
fn ac_003_3_return_to_must_be_a_same_site_path() {
    for ok in ["/", "/kb", "/kb/KB0000001?x=1#y", "/tickets/new"] {
        assert_eq!(safe_return_to(ok), Some(ok));
    }
    for bad in ["", "kb", "//evil.test", "/\\evil.test", "https://evil.test/", "/kb\\x", "/kb\nx", "javascript:alert(1)"] {
        assert_eq!(safe_return_to(bad), None, "{bad:?}");
    }
}

#[test]
fn ac_003_3_return_to_is_capped_at_2048_bytes() {
    let max = format!("/{}", "a".repeat(2047));
    assert_eq!(safe_return_to(&max), Some(max.as_str()));
    let over = format!("/{}", "a".repeat(2048));
    assert_eq!(safe_return_to(&over), None);
}

#[test]
fn ac_003_1_settings_come_from_the_environment() {
    let env = |pairs: &'static [(&'static str, &'static str)]| move |k: &str| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string());
    assert!(OidcSettings::from_env(env(&[])).unwrap().is_none(), "sign-in is off without OIDC_ISSUER");
    let s = OidcSettings::from_env(env(&[
        ("PUBLIC_URL", "http://localhost:8080/"),
        ("OIDC_ISSUER", "http://localhost:8081/realms/hhd"),
        ("OIDC_INTERNAL_URL", "http://keycloak:8080/realms/hhd/"),
        ("OIDC_CLIENT_ID", "hhd-web"),
        ("OIDC_CLIENT_SECRET", "x-local-only"),
    ]))
    .unwrap()
    .unwrap();
    assert_eq!(s.public_url, "http://localhost:8080");
    assert_eq!(s.internal_url, "http://keycloak:8080/realms/hhd");
    assert_eq!(s.callback_url(), "http://localhost:8080/api/auth/callback");
    assert_eq!(s.home_url(), "http://localhost:8080/");
    let err = OidcSettings::from_env(env(&[("OIDC_ISSUER", "http://localhost:8081/realms/hhd")])).unwrap_err();
    assert!(err.contains("PUBLIC_URL is not set"), "{err}");
}

// ---- Login ----

#[tokio::test]
async fn ac_003_3_login_redirects_with_code_pkce_s256_state_and_nonce() {
    with_harness("http://localhost:8080", |h| async move {
        let (p1, cookie, headers) = h.login(Some("/kb")).await;
        assert_eq!(p1["response_type"], "code");
        assert_eq!(p1["client_id"], CLIENT_ID);
        assert_eq!(p1["redirect_uri"], "http://localhost:8080/api/auth/callback");
        assert_eq!(p1["code_challenge_method"], "S256");
        assert_eq!(URL_SAFE_NO_PAD.decode(&p1["code_challenge"]).unwrap().len(), 32);
        assert!(p1["scope"].split(' ').any(|s| s == "openid"));
        let (p2, _, _) = h.login(None).await;
        assert!(p1["state"].len() >= 16 && p1["nonce"].len() >= 16);
        assert_ne!(p1["state"], p2["state"], "fresh state each time");
        assert_ne!(p1["nonce"], p2["nonce"], "fresh nonce each time");
        assert_ne!(p1["code_challenge"], p2["code_challenge"]);
        // Bound to the browser by a short-lived HttpOnly, SameSite=Lax cookie. Localhost: no Secure.
        let set = headers[header::SET_COOKIE].to_str().unwrap();
        assert!(cookie.starts_with("hhd_login=") && cookie.len() > 40, "{set}");
        for attr in ["HttpOnly", "SameSite=Lax", "Max-Age=600"] {
            assert!(set.contains(attr), "{set}");
        }
        assert!(!set.contains("Secure"), "{set}");
    })
    .await
}

#[tokio::test]
async fn ac_003_3_login_cookie_is_secure_for_an_https_public_url() {
    with_harness("https://hhd.example", |h| async move {
        let (_, _, headers) = h.login(None).await;
        assert!(headers[header::SET_COOKIE].to_str().unwrap().contains("; Secure"));
    })
    .await
}

#[tokio::test]
async fn ac_003_3_unsafe_return_to_is_ignored() {
    with_harness("http://localhost:8080", |h| async move {
        h.store_choice("user-1", "user").await;
        for bad in ["//evil.test/x", "/\\evil.test", "https://evil.test/"] {
            let res = h.sign_in_with(Some(bad), None, GOOD_CODE).await;
            assert_eq!(res.status(), StatusCode::SEE_OTHER);
            assert_eq!(res.headers()[header::LOCATION], "/", "{bad}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_3_over_long_return_to_is_not_stored() {
    with_harness("http://localhost:8080", |h| async move {
        h.login(Some(&format!("/{}", "a".repeat(60_000)))).await;
        let stored: Option<String> = sqlx::query_scalar("SELECT return_to FROM auth_login").fetch_one(&h.pool).await.unwrap();
        assert_eq!(stored, None);
    })
    .await
}

#[tokio::test]
async fn ac_003_3_login_deletes_expired_login_attempts() {
    with_harness("http://localhost:8080", |h| async move {
        let count = || {
            let pool = h.pool.clone();
            async move { sqlx::query_scalar::<_, i64>("SELECT count(*) FROM auth_login").fetch_one(&pool).await.unwrap() }
        };
        h.login(None).await;
        h.login(None).await;
        sqlx::query("UPDATE auth_login SET created_at = now() - interval '11 minutes' WHERE ctid IN (SELECT ctid FROM auth_login LIMIT 1)")
            .execute(&h.pool)
            .await
            .unwrap();
        h.login(None).await;
        assert_eq!(count().await, 2, "the abandoned attempt past the 10-minute limit is gone");
    })
    .await
}

// ---- Callback ----

#[tokio::test]
async fn ac_003_4_callback_creates_a_session_and_returns_to_the_page() {
    with_harness("http://localhost:8080", |h| async move {
        // CHG-032: this account has already chosen, so the callback goes straight back (AC-003-31).
        h.store_choice("user-1", "user").await;
        let res = h.sign_in_with(Some("/kb/KB0000001"), None, GOOD_CODE).await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        assert_eq!(res.headers()[header::LOCATION], "/kb/KB0000001");
        let cookies = set_cookies(&res);
        let session = cookies.iter().find(|c| c.starts_with("hhd_session=")).expect("session cookie");
        for attr in ["HttpOnly", "SameSite=Lax", "Path=/;"] {
            assert!(session.contains(attr), "{session}");
        }
        assert!(cookies.iter().any(|c| c.starts_with("hhd_login=;") && c.contains("Max-Age=0")), "login cookie cleared");
        assert_eq!(h.sessions().await, 1);

        // Without returnTo the visitor goes Home.
        let res = h.sign_in_with(None, None, GOOD_CODE).await;
        assert_eq!(res.headers()[header::LOCATION], "/");
    })
    .await
}

#[tokio::test]
async fn ac_003_6_sessions_store_only_the_hash_of_a_256_bit_id() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        let id = cookie.strip_prefix("hhd_session=").unwrap();
        assert_eq!(URL_SAFE_NO_PAD.decode(id).unwrap().len(), 32, "256 bits");
        let (stored, id_token): (Vec<u8>, String) =
            sqlx::query_as("SELECT id_hash, id_token FROM auth_session").fetch_one(&h.pool).await.unwrap();
        assert_eq!(stored, Sha256::digest(id.as_bytes()).to_vec());
        assert_eq!(id_token.split('.').count(), 3, "the ID token is kept for id_token_hint");
        let raw: i64 = sqlx::query_scalar("SELECT count(*) FROM auth_session WHERE encode(id_hash, 'escape') LIKE '%' || $1 || '%'")
            .bind(id)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(raw, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_6_session_cookie_is_secure_for_an_https_public_url() {
    with_harness("https://hhd.example", |h| async move {
        let res = h.sign_in_with(None, None, GOOD_CODE).await;
        let cookies = set_cookies(&res);
        let session = cookies.iter().find(|c| c.starts_with("hhd_session=")).unwrap();
        assert!(session.ends_with("; Secure"), "{session}");
    })
    .await
}

/// Each case must end at `/sign-in?error=1` with no session.
async fn assert_rejected(h: &Harness, res: axum::response::Response, case: &str) {
    assert_eq!(res.status(), StatusCode::SEE_OTHER, "{case}");
    assert_eq!(res.headers()[header::LOCATION], "/sign-in?error=1", "{case}");
    assert!(session_cookie(&res).is_none(), "{case}");
    assert_eq!(h.sessions().await, 0, "{case}");
}

#[tokio::test]
async fn ac_003_5_state_mismatch_creates_no_session() {
    with_harness("http://localhost:8080", |h| async move {
        let res = h.sign_in_with(None, Some("not-the-state"), GOOD_CODE).await;
        assert_rejected(&h, res, "state mismatch").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_5_failed_code_exchange_creates_no_session() {
    with_harness("http://localhost:8080", |h| async move {
        let res = h.sign_in_with(None, None, "wrong-code").await;
        assert_rejected(&h, res, "bad code").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_5_callback_without_login_cookie_or_replayed_creates_no_session() {
    with_harness("http://localhost:8080", |h| async move {
        let (params, cookie, _) = h.login(None).await;
        {
            let mut st = h.fake.0.lock().unwrap();
            st.challenge = Some(params["code_challenge"].clone());
            st.nonce = Some(params["nonce"].clone());
        }
        let uri = format!("/api/auth/callback?code={GOOD_CODE}&state={}", urlencode(&params["state"]));
        let res = h.send(Request::get(&uri).body(Body::empty()).unwrap()).await;
        assert_rejected(&h, res, "no cookie").await;
        // The attempt is single use.
        let ok = h.send(Request::get(&uri).header(header::COOKIE, &cookie).body(Body::empty()).unwrap()).await;
        assert!(session_cookie(&ok).is_some());
        let replay = h.send(Request::get(&uri).header(header::COOKIE, &cookie).body(Body::empty()).unwrap()).await;
        assert_eq!(replay.headers()[header::LOCATION], "/sign-in?error=1");
    })
    .await
}

#[tokio::test]
async fn ac_003_5_id_token_failing_any_check_creates_no_session() {
    type Case = (&'static str, Sig, fn(&mut Value));
    let cases: [Case; 10] = [
        ("alg none", Sig::None, |_| {}),
        ("HS256 with the client secret", Sig::Hs256, |_| {}),
        ("signed by an unknown key", Sig::OtherKey, |_| {}),
        ("wrong issuer", Sig::Rs256, |c| c["iss"] = json!("http://localhost:8081/realms/other")),
        ("issuer with a trailing slash", Sig::Rs256, |c| c["iss"] = json!(format!("{ISSUER}/"))),
        ("wrong audience", Sig::Rs256, |c| c["aud"] = json!("someone-else")),
        ("wrong nonce", Sig::Rs256, |c| c["nonce"] = json!("another-nonce")),
        ("expired", Sig::Rs256, |c| c["exp"] = json!(now() - 1)),
        ("issued 2 minutes in the future", Sig::Rs256, |c| c["iat"] = json!(now() + 120)),
        ("no nonce", Sig::Rs256, |c| { c.as_object_mut().unwrap().remove("nonce"); }),
    ];
    for (case, sig, tweak) in cases {
        TestDb::create()
            .await
            .run(move |url| async move {
                let h = Harness::new(&url, "http://localhost:8080").await;
                h.set(sig, tweak);
                let res = h.sign_in_with(None, None, GOOD_CODE).await;
                assert_rejected(&h, res, case).await;
            })
            .await;
    }
}

#[tokio::test]
async fn ac_003_4_iat_within_60_seconds_of_skew_is_accepted() {
    with_harness("http://localhost:8080", |h| async move {
        h.set(Sig::Rs256, |c| c["iat"] = json!(now() + 30));
        let res = h.sign_in_with(None, None, GOOD_CODE).await;
        assert!(session_cookie(&res).is_some());
    })
    .await
}

#[tokio::test]
async fn ac_003_5_failure_reasons_never_contain_tokens_or_codes() {
    with_harness("http://localhost:8080", |h| async move {
        h.set(Sig::Rs256, |c| c["aud"] = json!("someone-else"));
        let (params, cookie, _) = h.login(None).await;
        {
            let mut st = h.fake.0.lock().unwrap();
            st.challenge = Some(params["code_challenge"].clone());
            st.nonce = Some(params["nonce"].clone());
        }
        let id = cookie.strip_prefix("hhd_login=").unwrap();
        let q = CallbackQuery { code: Some(GOOD_CODE.into()), state: Some(params["state"].clone()), error: None };
        let reason = complete_sign_in(&h.auth, Some(id), q).await.unwrap_err();
        assert!(reason.contains("ID token rejected"), "{reason}");
        for secret in [GOOD_CODE, id, params["state"].as_str(), params["nonce"].as_str(), "eyJ"] {
            assert!(!reason.contains(secret), "{reason}");
        }
        let (params, cookie, _) = h.login(None).await;
        let id = cookie.strip_prefix("hhd_login=").unwrap();
        let q = CallbackQuery { code: Some("wrong-code-abc".into()), state: Some(params["state"].clone()), error: None };
        let reason = complete_sign_in(&h.auth, Some(id), q).await.unwrap_err();
        assert!(reason.contains("code exchange failed") && !reason.contains("wrong-code-abc"), "{reason}");
    })
    .await
}

// ---- /api/me ----

#[tokio::test]
async fn ac_003_7_me_returns_name_email_roles_and_account_type_with_no_store() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        let (status, headers, body) = h.me(Some(&cookie)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(
            body,
            json!({ "name": "Ada User", "email": "user@hhd.local", "roles": ["user"], "accountType": null, "accountTypeLocked": false, "agentRevoked": false, "signedInRecently": false })
        );
        h.choose(&cookie, "employee").await;
        let (_, _, body) = h.me(Some(&cookie)).await;
        assert_eq!((body["roles"].clone(), body["accountType"].clone()), (json!(["user", "employee"]), json!("employee")));
    })
    .await
}

#[tokio::test]
async fn ac_003_7_me_without_a_valid_session_is_401_json() {
    with_harness("http://localhost:8080", |h| async move {
        for cookie in [None, Some("hhd_session=not-a-session"), Some("other=1")] {
            let (status, headers, body) = h.me(cookie).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{cookie:?}");
            assert_eq!(headers[header::CONTENT_TYPE], "application/json");
            assert_eq!(body.as_object().unwrap().len(), 1);
            assert!(!body["error"].as_str().unwrap().is_empty());
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_7_me_is_401_when_sign_in_is_off() {
    let res = router(Arc::new(Auth::disabled()))
        .oneshot(Request::get("/api/me").header(header::COOKIE, "hhd_session=x").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn ac_003_6_sessions_expire_after_8_hours_absolute_or_1_hour_idle() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        assert_eq!(h.me(Some(&cookie)).await.0, StatusCode::OK);
        let age = |sql: &'static str| {
            let pool = h.pool.clone();
            async move { sqlx::query(sql).execute(&pool).await.unwrap() }
        };
        // Active 59 minutes ago, created 7 hours ago: still valid, and the request refreshes last_seen_at.
        age("UPDATE auth_session SET created_at = now() - interval '7 hours', last_seen_at = now() - interval '59 minutes'").await;
        assert_eq!(h.me(Some(&cookie)).await.0, StatusCode::OK);
        // Idle for over an hour.
        age("UPDATE auth_session SET last_seen_at = now() - interval '61 minutes'").await;
        assert_eq!(h.me(Some(&cookie)).await.0, StatusCode::UNAUTHORIZED);
        // Active just now, but signed in over 8 hours ago.
        age("UPDATE auth_session SET created_at = now() - interval '8 hours 1 minute', last_seen_at = now()").await;
        assert_eq!(h.me(Some(&cookie)).await.0, StatusCode::UNAUTHORIZED);
    })
    .await
}

#[tokio::test]
async fn ac_003_6_expired_sessions_are_deleted_when_a_login_starts() {
    with_harness("http://localhost:8080", |h| async move {
        let idle = h.sign_in().await;
        let old = h.sign_in().await;
        let live = h.sign_in().await;
        let set = |sql: &'static str, cookie: String| {
            let pool = h.pool.clone();
            async move {
                let id = cookie.strip_prefix("hhd_session=").unwrap().to_owned();
                sqlx::query(sql).bind(Sha256::digest(id.as_bytes()).to_vec()).execute(&pool).await.unwrap();
            }
        };
        set("UPDATE auth_session SET last_seen_at = now() - interval '61 minutes' WHERE id_hash = $1", idle).await;
        set("UPDATE auth_session SET created_at = now() - interval '8 hours 1 minute' WHERE id_hash = $1", old).await;
        h.login(None).await;
        assert_eq!(h.sessions().await, 1, "only the live session is left");
        assert_eq!(h.me(Some(&live)).await.0, StatusCode::OK);
    })
    .await
}

// ---- Logout ----

async fn logout_req(h: &Harness, origin: Option<&str>, cookie: &str) -> (StatusCode, Vec<String>, Value) {
    let mut req = Request::post("/api/auth/logout").header(header::COOKIE, cookie);
    if let Some(o) = origin {
        req = req.header(header::ORIGIN, o);
    }
    let res = h.send(req.body(Body::empty()).unwrap()).await;
    let (status, cookies) = (res.status(), set_cookies(&res));
    let body = res.into_body().collect().await.unwrap().to_bytes();
    (status, cookies, serde_json::from_slice(&body).unwrap())
}

#[tokio::test]
async fn ac_003_8_logout_deletes_the_session_and_returns_the_end_session_url() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        let id_token: String = sqlx::query_scalar("SELECT id_token FROM auth_session").fetch_one(&h.pool).await.unwrap();
        let (status, cookies, body) = logout_req(&h, Some("http://localhost:8080"), &cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(h.sessions().await, 0);
        assert!(cookies.iter().any(|c| c.starts_with("hhd_session=;") && c.contains("Max-Age=0")), "{cookies:?}");
        let url = reqwest::Url::parse(body["logoutUrl"].as_str().unwrap()).unwrap();
        assert_eq!(format!("{}://{}{}", url.scheme(), url.host_str().unwrap(), url.path()), format!("{ISSUER}/protocol/openid-connect/logout"));
        let q: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(q["id_token_hint"], id_token);
        assert_eq!(q["client_id"], CLIENT_ID);
        assert_eq!(q["post_logout_redirect_uri"], "http://localhost:8080/");
        assert_eq!(h.me(Some(&cookie)).await.0, StatusCode::UNAUTHORIZED);
    })
    .await
}

#[tokio::test]
async fn ac_003_8_logout_without_same_origin_is_403_and_keeps_the_session() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        for origin in [None, Some("https://evil.test"), Some("http://localhost:8081"), Some("null")] {
            let (status, cookies, body) = logout_req(&h, origin, &cookie).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{origin:?}");
            assert!(cookies.is_empty(), "{origin:?}");
            assert!(body["error"].is_string());
            assert_eq!(h.sessions().await, 1, "{origin:?}");
        }
        assert_eq!(h.me(Some(&cookie)).await.0, StatusCode::OK);
    })
    .await
}

#[tokio::test]
async fn ac_003_6_id_token_is_never_sent_to_the_browser_outside_the_logout_url() {
    with_harness("http://localhost:8080", |h| async move {
        let res = h.sign_in_with(None, None, GOOD_CODE).await;
        let cookie = session_cookie(&res).unwrap();
        let id_token: String = sqlx::query_scalar("SELECT id_token FROM auth_session").fetch_one(&h.pool).await.unwrap();
        let everything = format!("{:?}", res.headers());
        assert!(!everything.contains(&id_token));
        let (_, headers, body) = h.me(Some(&cookie)).await;
        assert!(!format!("{headers:?}{body}").contains(&id_token[..20]));
    })
    .await
}

// ---- CHG-032: the account type ----

fn strs(v: &[&str]) -> Vec<String> {
    v.iter().map(|r| r.to_string()).collect()
}

#[test]
fn ac_003_30_effective_roles_never_adds_a_staff_role() {
    let token_sets: [&[&str]; 8] = [
        &[], &["user"], &["employee"], &["moderator"], &["admin"], &["user", "moderator"], &["user", "employee"], &["user", "employee", "moderator", "admin"],
    ];
    for token in token_sets {
        for chosen in [None, Some("user"), Some("employee"), Some("moderator"), Some("admin"), Some("Employee"), Some("")] {
            let roles = account_type::effective_roles(&strs(token), chosen, false);
            for staff in ["moderator", "admin"] {
                assert_eq!(roles.iter().any(|r| r == staff), token.contains(&staff), "{token:?} {chosen:?}");
            }
            let added: Vec<_> = roles.iter().filter(|r| !token.contains(&r.as_str())).collect();
            assert!(added.len() <= 1, "{token:?} {chosen:?}");
            for r in added {
                assert!(Some(r.as_str()) == chosen && (r == "user" || r == "employee"), "{token:?} {chosen:?} added {r}");
            }
        }
    }
}

#[test]
fn ac_003_30_a_choice_never_removes_a_token_role() {
    for token in [&["employee"][..], &["user", "employee"], &["moderator"], &["admin", "employee"]] {
        for chosen in [Some("user"), Some("employee"), None] {
            let roles = account_type::effective_roles(&strs(token), chosen, false);
            for t in token {
                assert!(roles.iter().any(|r| r == t), "{token:?} {chosen:?} lost {t}");
            }
        }
    }
    assert_eq!(account_type::effective_roles(&strs(&["employee"]), Some("user"), false), strs(&["employee", "user"]));
    assert_eq!(account_type::effective_roles(&strs(&["user"]), Some("user"), false), strs(&["user"]), "no duplicates");
}

#[test]
fn ac_003_30_no_choice_adds_nothing() {
    for token in [&[][..], &["user"], &["moderator"]] {
        assert_eq!(account_type::effective_roles(&strs(token), None, false), strs(token));
    }
}

#[test]
fn ac_003_56_effective_roles_skips_only_a_chosen_employee() {
    let token_sets: [&[&str]; 8] = [
        &[], &["user"], &["employee"], &["moderator"], &["admin"], &["user", "moderator"], &["user", "employee"], &["user", "employee", "moderator", "admin"],
    ];
    for token in token_sets {
        for chosen in [None, Some("user"), Some("employee"), Some("moderator"), Some("admin")] {
            let revoked = account_type::effective_roles(&strs(token), chosen, true);
            let free = account_type::effective_roles(&strs(token), chosen, false);
            // Every token role is kept and no staff role is added.
            for t in token {
                assert!(revoked.iter().any(|r| r == t), "{token:?} {chosen:?} lost {t}");
            }
            for staff in ["moderator", "admin"] {
                assert_eq!(revoked.iter().any(|r| r == staff), token.contains(&staff), "{token:?} {chosen:?}");
            }
            if chosen == Some("employee") {
                assert_eq!(revoked, strs(token), "{token:?}: a chosen employee adds nothing while revoked");
            } else {
                assert_eq!(revoked, free, "{token:?} {chosen:?}: only a chosen employee changes");
            }
        }
    }
}

#[tokio::test]
async fn ac_003_30_a_change_applies_to_every_session_at_the_next_request() {
    with_harness("http://localhost:8080", |h| async move {
        let a = h.sign_in().await;
        let b = h.sign_in().await;
        assert_eq!(h.choose(&a, "employee").await.0, StatusCode::OK);
        for c in [&a, &b] {
            assert_eq!(h.me(Some(c)).await.2["roles"], json!(["user", "employee"]));
        }
        assert_eq!(h.choose(&b, "user").await.0, StatusCode::OK);
        for c in [&a, &b] {
            let (_, _, me) = h.me(Some(c)).await;
            assert_eq!((me["roles"].clone(), me["accountType"].clone()), (json!(["user"]), json!("user")));
        }
        // The session keeps exactly what the ID token said.
        let stored: Vec<Vec<String>> = sqlx::query_scalar("SELECT roles FROM auth_session").fetch_all(&h.pool).await.unwrap();
        assert!(stored.iter().all(|r| r == &strs(&["user"])));
    })
    .await
}

#[tokio::test]
async fn ac_003_29_the_table_refuses_any_other_role() {
    with_harness("http://localhost:8080", |h| async move {
        for bad in ["moderator", "admin", "Employee", ""] {
            let r = sqlx::query("INSERT INTO account_type (subject, account_type) VALUES ('x', $1)").bind(bad).execute(&h.pool).await;
            assert!(r.is_err(), "{bad}");
            let r = sqlx::query("INSERT INTO account_type_change (subject, from_type, to_type) VALUES ('x', NULL, $1)").bind(bad).execute(&h.pool).await;
            assert!(r.is_err(), "{bad}");
            let r = sqlx::query("INSERT INTO account_type_change (subject, from_type, to_type) VALUES ('x', $1, 'user')").bind(bad).execute(&h.pool).await;
            assert!(r.is_err(), "{bad}");
        }
        assert_eq!(h.count("SELECT count(*) FROM account_type").await, 0);
    })
    .await
}

#[test]
fn ac_003_29_the_api_never_calls_the_keycloak_admin_api() {
    fn walk(dir: &std::path::Path, out: &mut Vec<(String, String)>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") && !path.ends_with("auth/tests/mod.rs") {
                out.push((path.display().to_string(), std::fs::read_to_string(&path).unwrap()));
            }
        }
    }
    let mut files = vec![];
    walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut files);
    assert!(files.len() > 10);
    for (path, text) in files {
        for banned in ["/admin/realms", "KEYCLOAK_ADMIN", "KC_BOOTSTRAP_ADMIN", "admin-cli"] {
            assert!(!text.contains(banned), "{path} contains {banned}");
        }
    }
}

#[tokio::test]
async fn ac_003_31_first_sign_in_without_a_choice_goes_to_account_type() {
    with_harness("http://localhost:8080", |h| async move {
        let res = h.sign_in_with(Some("/kb"), None, GOOD_CODE).await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        assert_eq!(res.headers()[header::LOCATION], "/account-type?returnTo=%2Fkb");
        assert!(session_cookie(&res).is_some(), "the session exists already");
        let res = h.sign_in_with(None, None, GOOD_CODE).await;
        assert_eq!(res.headers()[header::LOCATION], "/account-type?returnTo=%2F");
        // Leaving without choosing changes nothing, and the next sign-in asks again.
        let cookie = session_cookie(&res).unwrap();
        assert_eq!(h.me(Some(&cookie)).await.2["roles"], json!(["user"]));
        let res = h.sign_in_with(Some("/kb"), None, GOOD_CODE).await;
        assert_eq!(res.headers()[header::LOCATION], "/account-type?returnTo=%2Fkb");
    })
    .await
}

#[tokio::test]
async fn ac_003_31_staff_token_roles_skip_account_type() {
    for role in ["employee", "moderator", "admin"] {
        TestDb::create()
            .await
            .run(move |url| async move {
                let h = Harness::new(&url, "http://localhost:8080").await;
                h.set(Sig::Rs256, move |c| c["roles"] = json!([role]));
                let res = h.sign_in_with(Some("/kb"), None, GOOD_CODE).await;
                assert_eq!(res.headers()[header::LOCATION], "/kb", "{role}");
            })
            .await;
    }
}

#[tokio::test]
async fn ac_003_31_a_chosen_account_goes_to_return_to() {
    with_harness("http://localhost:8080", |h| async move {
        let res = h.sign_in_with(Some("/kb"), None, GOOD_CODE).await;
        let cookie = session_cookie(&res).unwrap();
        assert_eq!(h.choose(&cookie, "user").await.0, StatusCode::OK);
        let res = h.sign_in_with(Some("/kb"), None, GOOD_CODE).await;
        assert_eq!(res.headers()[header::LOCATION], "/kb");
    })
    .await
}

#[tokio::test]
async fn ac_003_31_return_to_is_the_checked_value() {
    with_harness("http://localhost:8080", |h| async move {
        for (asked, encoded) in [
            ("//evil.test/x", "%2F"),
            ("https://evil.test/", "%2F"),
            ("/kb/KB0000001?x=1&y=2#z", "%2Fkb%2FKB0000001%3Fx%3D1%26y%3D2%23z"),
        ] {
            let res = h.sign_in_with(Some(asked), None, GOOD_CODE).await;
            assert_eq!(res.headers()[header::LOCATION].to_str().unwrap(), format!("/account-type?returnTo={encoded}"), "{asked}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_32_choosing_employee_stores_and_returns_the_new_roles() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        let (status, headers, body) = h.choose(&cookie, "employee").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(
            body,
            json!({ "name": "Ada User", "email": "user@hhd.local", "roles": ["user", "employee"], "accountType": "employee", "accountTypeLocked": false, "agentRevoked": false, "signedInRecently": false })
        );
        let (subject, t): (String, String) = sqlx::query_as("SELECT subject, account_type FROM account_type").fetch_one(&h.pool).await.unwrap();
        assert_eq!((subject.as_str(), t.as_str()), ("user-1", "employee"));
        let (from, to): (Option<String>, String) = sqlx::query_as("SELECT from_type, to_type FROM account_type_change").fetch_one(&h.pool).await.unwrap();
        assert_eq!((from, to.as_str()), (None, "employee"));
    })
    .await
}

#[tokio::test]
async fn ac_003_32_choosing_the_current_type_records_nothing() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        h.choose(&cookie, "user").await;
        for _ in 0..7 {
            let (status, _, body) = h.choose(&cookie, "user").await;
            assert_eq!((status, body["accountType"].as_str()), (StatusCode::OK, Some("user")), "never 429");
        }
        assert_eq!(h.count("SELECT count(*) FROM account_type_change").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_003_32_the_change_applies_only_to_the_session_account() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        sqlx::query("INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token) VALUES ($1, 'other', 'O', 'o@x', '{user}', 'x')")
            .bind(Sha256::digest(b"other-session").to_vec())
            .execute(&h.pool)
            .await
            .unwrap();
        let body = json!({ "accountType": "employee", "subject": "other" }).to_string();
        assert_eq!(h.post_type(Some(&cookie), Some("http://localhost:8080"), Some("application/json"), &body).await.0, StatusCode::BAD_REQUEST);
        h.choose(&cookie, "employee").await;
        assert_eq!(h.me(Some("hhd_session=other-session")).await.2["roles"], json!(["user"]));
        assert_eq!(h.count("SELECT count(*) FROM account_type WHERE subject = 'other'").await, 0);
    })
    .await
}

async fn assert_nothing_stored(h: &Harness, case: &str) {
    assert_eq!(h.count("SELECT count(*) FROM account_type").await, 0, "{case}");
    assert_eq!(h.count("SELECT count(*) FROM account_type_change").await, 0, "{case}");
}

fn assert_error(status: StatusCode, headers: &HeaderMap, body: &Value, want: StatusCode, msg: &str) {
    assert_eq!(status, want, "{body}");
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(body, &json!({ "error": msg }));
}

#[tokio::test]
async fn ac_003_33_without_a_session_is_401() {
    with_harness("http://localhost:8080", |h| async move {
        for cookie in [None, Some("hhd_session=nope")] {
            let (s, hd, b) = h.post_type(cookie, Some("http://localhost:8080"), Some("application/json"), r#"{"accountType":"employee"}"#).await;
            assert_eq!(s, StatusCode::UNAUTHORIZED);
            assert_eq!(hd[header::CACHE_CONTROL], "no-store");
            assert!(b["error"].is_string());
        }
        assert_nothing_stored(&h, "401").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_33_cross_site_origin_is_403_and_changes_nothing() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        for origin in [None, Some("https://evil.test"), Some("http://localhost:8081"), Some("null")] {
            let (s, hd, b) = h.post_type(Some(&cookie), origin, Some("application/json"), r#"{"accountType":"employee"}"#).await;
            assert_error(s, &hd, &b, StatusCode::FORBIDDEN, "Change your account type from Human Help Desk itself.");
        }
        assert_nothing_stored(&h, "403").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_33_staff_and_unknown_values_are_400_and_store_nothing() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        for body in [
            r#"{"accountType":"moderator"}"#, r#"{"accountType":"admin"}"#, r#"{"accountType":"Employee"}"#,
            r#"{"accountType":["employee"]}"#, r#"{"accountType":null}"#, r#"{}"#, r#""employee""#, "not json", "",
        ] {
            let (s, hd, b) = h.post_type(Some(&cookie), Some("http://localhost:8080"), Some("application/json"), body).await;
            assert_error(s, &hd, &b, StatusCode::BAD_REQUEST, "Choose User or Agent.");
        }
        assert_nothing_stored(&h, "400").await;
        assert_eq!(h.me(Some(&cookie)).await.2["roles"], json!(["user"]));
    })
    .await
}

#[tokio::test]
async fn ac_003_33_extra_fields_are_400() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        for body in [r#"{"accountType":"employee","roles":["admin"]}"#, r#"{"accountType":"user","subject":"x"}"#] {
            let (s, hd, b) = h.post_type(Some(&cookie), Some("http://localhost:8080"), Some("application/json"), body).await;
            assert_error(s, &hd, &b, StatusCode::BAD_REQUEST, "Choose User or Agent.");
        }
        assert_nothing_stored(&h, "extra").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_33_form_content_type_is_415() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        for ct in [None, Some("application/x-www-form-urlencoded"), Some("text/plain")] {
            let (s, hd, _) = h.post_type(Some(&cookie), Some("http://localhost:8080"), ct, r#"{"accountType":"employee"}"#).await;
            assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE, "{ct:?}");
            assert_eq!(hd[header::CACHE_CONTROL], "no-store");
        }
        assert_nothing_stored(&h, "415").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_33_over_1_kib_is_413() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        let body = format!(r#"{{"accountType":"employee"{}}}"#, " ".repeat(1100));
        let (s, _, _) = h.post_type(Some(&cookie), Some("http://localhost:8080"), Some("application/json"), &body).await;
        assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
        assert_nothing_stored(&h, "413").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_33_admin_granted_employee_is_409() {
    with_harness("http://localhost:8080", |h| async move {
        h.set(Sig::Rs256, |c| c["roles"] = json!(["user", "employee"]));
        let cookie = h.sign_in().await;
        let (_, _, me) = h.me(Some(&cookie)).await;
        assert_eq!((me["accountTypeLocked"].as_bool(), me["accountType"].clone()), (Some(true), Value::Null));
        for t in ["user", "employee"] {
            let (s, hd, b) = h.choose(&cookie, t).await;
            assert_error(s, &hd, &b, StatusCode::CONFLICT, "An administrator made you an Agent, so you can't change your account type here.");
        }
        assert_nothing_stored(&h, "409").await;
    })
    .await
}

#[tokio::test]
async fn ac_003_33_a_sixth_change_in_24_hours_is_429_with_retry_after() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        for t in ["employee", "user", "employee", "user", "employee"] {
            assert_eq!(h.choose(&cookie, t).await.0, StatusCode::OK, "{t}");
        }
        // Make the oldest of the five 23 hours old: an hour to wait.
        sqlx::query("ALTER TABLE account_type_change DISABLE TRIGGER account_type_change_append_only").execute(&h.pool).await.unwrap();
        sqlx::query("UPDATE account_type_change SET changed_at = now() - interval '23 hours' WHERE id = (SELECT min(id) FROM account_type_change)")
            .execute(&h.pool)
            .await
            .unwrap();
        sqlx::query("ALTER TABLE account_type_change ENABLE TRIGGER account_type_change_append_only").execute(&h.pool).await.unwrap();
        let (s, hd, b) = h.choose(&cookie, "user").await;
        assert_error(s, &hd, &b, StatusCode::TOO_MANY_REQUESTS, "You've changed your account type 5 times today. Try again later.");
        let retry: i64 = hd[header::RETRY_AFTER].to_str().unwrap().parse().unwrap();
        assert!((3590..=3600).contains(&retry), "{retry}");
        assert_eq!(h.count("SELECT count(*) FROM account_type_change").await, 5);
        assert_eq!(h.me(Some(&cookie)).await.2["accountType"], "employee");
        // The current choice is still a no-op, never 429.
        assert_eq!(h.choose(&cookie, "employee").await.0, StatusCode::OK);
        // Once the oldest is over 24 hours old, a change goes through.
        sqlx::query("ALTER TABLE account_type_change DISABLE TRIGGER account_type_change_append_only").execute(&h.pool).await.unwrap();
        sqlx::query("UPDATE account_type_change SET changed_at = now() - interval '25 hours' WHERE id = (SELECT min(id) FROM account_type_change)")
            .execute(&h.pool)
            .await
            .unwrap();
        sqlx::query("ALTER TABLE account_type_change ENABLE TRIGGER account_type_change_append_only").execute(&h.pool).await.unwrap();
        assert_eq!(h.choose(&cookie, "user").await.0, StatusCode::OK);
    })
    .await
}

#[derive(Clone, Default)]
struct Captured(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Captured {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn ac_003_34_each_change_is_recorded_and_logged_without_personal_data() {
    let captured = Captured::default();
    let writer = captured.clone();
    let subscriber = tracing_subscriber::fmt().json().with_writer(move || writer.clone()).finish();
    let _guard = crate::test_tracing::set_default(subscriber);
    let db = TestDb::create().await;
    let h = Harness::new(&db.url, "http://localhost:8080").await;
    let cookie = h.sign_in().await;
    h.choose(&cookie, "employee").await;
    h.choose(&cookie, "user").await;
    let rows: Vec<(i64, String, Option<String>, String)> =
        sqlx::query_as("SELECT id, subject, from_type, to_type FROM account_type_change ORDER BY id").fetch_all(&h.pool).await.unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!((rows[0].1.as_str(), rows[0].2.as_deref(), rows[0].3.as_str()), ("user-1", None, "employee"));
    assert_eq!((rows[1].2.as_deref(), rows[1].3.as_str()), (Some("employee"), "user"));
    h.pool.close().await;
    drop(_guard);
    let log = String::from_utf8(captured.0.lock().unwrap().clone()).unwrap();
    let lines: Vec<Value> = log.lines().filter_map(|l| serde_json::from_str(l).ok()).filter(|v: &Value| v["fields"]["message"] == "account type changed").collect();
    // tracing caches callsite interest process-wide, so a line may be missed under parallel tests; every line that
    // is captured must match its row exactly, by id, and carry nothing else.
    assert!(lines.len() <= 2, "{log}");
    for line in &lines {
        let f = &line["fields"];
        let row = rows.iter().find(|r| Some(r.0) == f["id"].as_i64()).expect("the line names a stored row");
        assert_eq!((f["from"].as_str(), f["to"].as_str()), (Some(row.2.as_deref().unwrap_or("none")), Some(row.3.as_str())));
        let mut keys: Vec<_> = f.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["from", "id", "message", "to"]);
    }
    for secret in ["user-1", "Ada User", "user@hhd.local"] {
        assert!(!log.contains(secret), "{log}");
    }
    db.run(|_| async {}).await;
}

#[tokio::test]
async fn ac_003_34_change_rows_reject_update_and_early_delete() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        h.choose(&cookie, "employee").await;
        assert!(sqlx::query("UPDATE account_type_change SET to_type = 'user'").execute(&h.pool).await.is_err());
        assert!(sqlx::query("UPDATE account_type_change SET changed_at = now() - interval '91 days'").execute(&h.pool).await.is_err());
        assert!(sqlx::query("DELETE FROM account_type_change").execute(&h.pool).await.is_err());
        assert_eq!(h.count("SELECT count(*) FROM account_type_change").await, 1);
        sqlx::query("INSERT INTO account_type_change (subject, from_type, to_type, changed_at) VALUES ('old', NULL, 'user', now() - interval '91 days')")
            .execute(&h.pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM account_type_change WHERE subject = 'old'").execute(&h.pool).await.unwrap();
    })
    .await
}

#[tokio::test]
async fn ac_003_34_rows_older_than_90_days_are_deleted() {
    with_harness("http://localhost:8080", |h| async move {
        for (subject, age) in [("old", "91 days"), ("recent", "89 days")] {
            sqlx::query(&format!(
                "INSERT INTO account_type_change (subject, from_type, to_type, changed_at) VALUES ($1, NULL, 'user', now() - interval '{age}')"
            ))
            .bind(subject)
            .execute(&h.pool)
            .await
            .unwrap();
        }
        let cookie = h.sign_in().await;
        h.choose(&cookie, "employee").await;
        let left: Vec<String> = sqlx::query_scalar("SELECT subject FROM account_type_change ORDER BY id").fetch_all(&h.pool).await.unwrap();
        assert_eq!(left, ["recent", "user-1"]);
    })
    .await
}

#[tokio::test]
async fn ac_003_34_concurrent_changes_record_one_row_each_and_respect_the_limit() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        let h = Arc::new(h);
        let mut tasks = vec![];
        for i in 0..12 {
            let (h, cookie) = (h.clone(), cookie.clone());
            tasks.push(tokio::spawn(async move { h.choose(&cookie, if i % 2 == 0 { "employee" } else { "user" }).await.0 }));
        }
        for t in tasks {
            let s = t.await.unwrap();
            assert!(s == StatusCode::OK || s == StatusCode::TOO_MANY_REQUESTS, "{s}");
        }
        let changes = h.count("SELECT count(*) FROM account_type_change").await;
        assert!((1..=5).contains(&changes), "{changes}");
        // Each stored change follows on from the one before it.
        let rows: Vec<(Option<String>, String)> =
            sqlx::query_as("SELECT from_type, to_type FROM account_type_change ORDER BY id").fetch_all(&h.pool).await.unwrap();
        assert_eq!(rows[0].0, None);
        for w in rows.windows(2) {
            assert_eq!(w[1].0.as_deref(), Some(w[0].1.as_str()));
            assert_ne!(w[1].0.as_deref(), Some(w[1].1.as_str()));
        }
        let current: String = sqlx::query_scalar("SELECT account_type FROM account_type").fetch_one(&h.pool).await.unwrap();
        assert_eq!(current, rows.last().unwrap().1);
    })
    .await
}

#[tokio::test]
async fn ac_009_30_agents_do_not_see_author_names() {
    with_harness("http://localhost:8080", |h| async move {
        let cookie = h.sign_in().await;
        h.choose(&cookie, "employee").await;
        let me = h.auth.user_from_headers(&{
            let mut hm = HeaderMap::new();
            hm.insert(header::COOKIE, cookie.parse().unwrap());
            hm
        }).await.unwrap();
        assert!(me.is_staff(), "a self-chosen Agent is staff");
        assert!(!shows_author_name(Some(&me), "someone-else"));
        assert!(shows_author_name(Some(&me), "user-1"));
    })
    .await
}

mod account;
mod agent_access;

/// CHG-050 (AC-006-112): who changes a ticket's state as an Agent. The `can_add_note` rule.
#[test]
fn ac_006_112_can_change_state_by_role() {
    let as_user = |subject: &str, roles: &[&str]| CurrentUser {
        subject: subject.into(),
        roles: roles.iter().map(|r| r.to_string()).collect(),
        ..Default::default()
    };
    // (roles, is the ticket's author, can change state as an Agent)
    let cases: [(&[&str], bool, bool); 12] = [
        (&["user"], false, false),
        (&["user"], true, false),
        (&["employee"], false, true),
        (&["employee"], true, false),
        (&["moderator"], false, false),
        (&["admin"], false, false),
        (&["moderator", "employee"], false, true),
        (&["admin", "employee"], false, true),
        (&["moderator", "employee"], true, false),
        (&["user", "employee"], false, true),
        (&[], false, false),
        (&[], true, false),
    ];
    for (roles, own, can) in cases {
        let author = if own { "s1" } else { "someone-else" };
        assert_eq!(as_user("s1", roles).can_change_state(author), can, "{roles:?} own={own}");
    }
    // An Agent turned off (AC-003-56) has no `employee` from the account type, so it isn't one.
    let roles = account_type::effective_roles(&[], Some("employee"), true);
    assert!(!CurrentUser { subject: "s1".into(), roles, ..Default::default() }.can_change_state("someone-else"));
    let roles = account_type::effective_roles(&[], Some("employee"), false);
    assert!(CurrentUser { subject: "s1".into(), roles, ..Default::default() }.can_change_state("someone-else"));
}
