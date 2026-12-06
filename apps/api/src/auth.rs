//! Identity and sign-in (SPEC-003, CHG-006). The API is the OIDC client of Keycloak (ADR 0002): the browser
//! only ever holds the `hhd_session` cookie, and the tokens stay in Postgres.
//!
//! Keycloak has two URLs. `OIDC_ISSUER` is the public one, the browser's view, and it's checked against `iss`.
//! `OIDC_INTERNAL_URL` is the same realm as the API reaches it, used for discovery, the token call and JWKS.

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use axum::{
    extract::{FromRef, FromRequestParts, Query, State},
    http::{header, request::Parts, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use openidconnect::{
    core::{
        CoreAuthenticationFlow, CoreClient, CoreGenderClaim, CoreJsonWebKeySet, CoreJweContentEncryptionAlgorithm,
        CoreJwsSigningAlgorithm, CoreProviderMetadata,
    },
    AdditionalClaims, AuthorizationCode, ClientId, ClientSecret, CsrfToken, EndpointMaybeSet, EndpointNotSet,
    EndpointSet, IdToken, JsonWebKeySetUrl, Nonce, PkceCodeChallenge, PkceCodeVerifier, RedirectUrl, Scope,
    TokenResponse, TokenUrl,
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::postgres::PgPool;
use tokio::sync::RwLock;

pub const SESSION_COOKIE: &str = "hhd_session";
pub const LOGIN_COOKIE: &str = "hhd_login";
/// The roles the realm defines (AC-003-2). Anything else in the `roles` claim, like Keycloak's defaults, is dropped.
pub const ROLES: [&str; 4] = ["user", "employee", "moderator", "admin"];
/// A sign-in must come back from Keycloak within this long (AC-003-3).
const LOGIN_TTL_SECS: i64 = 600;
/// Sessions end 8 hours after sign-in, or after 1 hour without a request, whichever is first (AC-003-6).
pub(crate) const SESSION_ABSOLUTE_SECS: i64 = 8 * 60 * 60;
pub(crate) const SESSION_IDLE_SECS: i64 = 60 * 60;
/// A sign-in is recent for 10 minutes after the person authenticated (AC-003-43).
pub const RECENT_SIGN_IN_SECS: i64 = 10 * 60;
/// A re-authentication must have happened no earlier than this before the attempt started (AC-003-43).
const REAUTH_SKEW_SECS: i64 = 60;
/// Where the callback sends an account whose deletion is under way (AC-003-47).
const SIGN_IN_DELETED: &str = "/sign-in?error=deleted";
/// The reason the callback gives for that case. Never includes the subject.
const DELETION_PENDING: &str = "account deletion pending";
/// The longest `returnTo` the API keeps. Longer values are ignored, so a login can't store an arbitrary blob (AC-003-3).
const MAX_RETURN_TO_BYTES: usize = 2048;
/// The most clock skew the `iat` check allows (AC-003-4). `exp` gets none.
const MAX_LEEWAY_SECS: u64 = 60;
/// How long discovery and JWKS stay cached before they're fetched again.
const PROVIDER_TTL: Duration = Duration::from_secs(600);
const SIGN_IN_FAILED: &str = "/sign-in?error=1";

/// Sign-in configuration, from the environment.
#[derive(Clone, Debug)]
pub struct OidcSettings {
    /// The app's own public origin, for example `http://localhost:8080`. No trailing slash.
    pub public_url: String,
    /// The realm's public issuer URL, exactly as it appears in `iss`.
    pub issuer: String,
    /// The same realm as the API reaches it, for example `http://keycloak:8080/realms/hhd`.
    pub internal_url: String,
    pub client_id: String,
    pub client_secret: String,
}

impl OidcSettings {
    /// Reads the settings with `get` (the environment in production). Sign-in is off, `Ok(None)`, when
    /// `OIDC_ISSUER` isn't set. If it is, every other setting is required and a missing one is a startup error.
    pub fn from_env(get: impl Fn(&str) -> Option<String>) -> Result<Option<Self>, String> {
        let get = |name: &str| get(name).map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
        let Some(issuer) = get("OIDC_ISSUER") else { return Ok(None) };
        let need = |name: &str| get(name).ok_or_else(|| format!("{name} is not set. Sign-in needs it when OIDC_ISSUER is set."));
        let public_url = need("PUBLIC_URL")?.trim_end_matches('/').to_owned();
        if !(public_url.starts_with("http://") || public_url.starts_with("https://")) {
            return Err("PUBLIC_URL must start with http:// or https://.".into());
        }
        Ok(Some(Self {
            public_url,
            internal_url: get("OIDC_INTERNAL_URL").unwrap_or_else(|| issuer.clone()).trim_end_matches('/').to_owned(),
            issuer,
            client_id: need("OIDC_CLIENT_ID")?,
            client_secret: need("OIDC_CLIENT_SECRET")?,
        }))
    }

    pub fn callback_url(&self) -> String {
        format!("{}/api/auth/callback", self.public_url)
    }

    /// Home, the one post-logout redirect URI the realm allows (AC-003-2).
    pub fn home_url(&self) -> String {
        format!("{}/", self.public_url)
    }
}

/// Cookies are `Secure` unless `PUBLIC_URL` is plain-HTTP localhost (AC-003-6). This reads configuration,
/// never the request scheme, because the API may sit behind a TLS-terminating proxy. `http://localhost.evil.test`
/// isn't localhost, so it gets `Secure` too.
pub fn secure_cookies(public_url: &str) -> bool {
    match public_url.strip_prefix("http://localhost") {
        Some(rest) => !(rest.is_empty() || rest.starts_with(':') || rest.starts_with('/')),
        None => true,
    }
}

/// A `returnTo` value is kept only if it's a same-site path: one leading `/`, not `//` or `/\`, and no
/// backslashes or control characters anywhere, and at most 2048 bytes (AC-003-3).
pub fn safe_return_to(value: &str) -> Option<&str> {
    let ok = value.len() <= MAX_RETURN_TO_BYTES
        && value.starts_with('/')
        && !value.starts_with("//")
        && !value.contains('\\')
        && !value.chars().any(char::is_control);
    ok.then_some(value)
}

/// The `roles` claim Keycloak adds to the ID token (AC-003-2).
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct HhdClaims {
    #[serde(default)]
    pub roles: Vec<String>,
}
impl AdditionalClaims for HhdClaims {}

type HhdIdToken = IdToken<HhdClaims, CoreGenderClaim, CoreJweContentEncryptionAlgorithm, CoreJwsSigningAlgorithm>;
type HhdClient = CoreClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointMaybeSet, EndpointMaybeSet>;

/// The provider as discovered: the OIDC client and Keycloak's end-session endpoint.
struct Provider {
    client: HhdClient,
    end_session: Option<String>,
    fetched: Instant,
}

#[derive(Deserialize)]
struct LogoutMetadata {
    end_session_endpoint: Option<String>,
}

/// Sign-in state: settings, the session store and the cached provider.
pub struct Auth {
    settings: Option<OidcSettings>,
    pool: Option<PgPool>,
    http: reqwest::Client,
    provider: RwLock<Option<Arc<Provider>>>,
}

// The two session lookups (#241). Each is a whole `&'static str` literal, so nothing can be interpolated into
// either and both read the same at review time. They differ only in the statement: the first refreshes
// `last_seen_at` (every request), the second reads without touching it (the unread count, AC-002-58). The `WHERE`
// predicate (the session's hash, then the absolute and idle limits, AC-003-6) and the column list are copied, not
// shared, and `ac_002_58_session_lookups_share_one_predicate_and_column_list` fails if the copies drift. Binds: $1
// the ID's hash, $2 the absolute limit, $3 the idle limit, $4 the recent sign-in window.
const SESSION_LOOKUP_TOUCH: &str = "UPDATE auth_session s SET last_seen_at = now() \
    WHERE s.id_hash = $1 \
    AND s.created_at > now() - make_interval(secs => $2) \
    AND s.last_seen_at > now() - make_interval(secs => $3) \
    RETURNING s.subject, s.name, s.email, s.roles, \
    (SELECT t.account_type FROM account_type t WHERE t.subject = s.subject), \
    EXISTS (SELECT 1 FROM agent_revocation v WHERE v.subject = s.subject), \
    coalesce(s.authenticated_at > now() - make_interval(secs => $4), false), \
    to_char(s.authenticated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')";
const SESSION_LOOKUP_READ: &str = "SELECT s.subject, s.name, s.email, s.roles, \
    (SELECT t.account_type FROM account_type t WHERE t.subject = s.subject), \
    EXISTS (SELECT 1 FROM agent_revocation v WHERE v.subject = s.subject), \
    coalesce(s.authenticated_at > now() - make_interval(secs => $4), false), \
    to_char(s.authenticated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') \
    FROM auth_session s \
    WHERE s.id_hash = $1 \
    AND s.created_at > now() - make_interval(secs => $2) \
    AND s.last_seen_at > now() - make_interval(secs => $3)";

impl Auth {
    pub fn new(settings: Option<OidcSettings>, pool: PgPool) -> Self {
        Self::build(settings, Some(pool))
    }

    /// No identity provider and no session store: every visitor is signed out. For tests that don't need sign-in.
    pub fn disabled() -> Self {
        Self::build(None, None)
    }

    fn build(settings: Option<OidcSettings>, pool: Option<PgPool>) -> Self {
        // No redirects, so the token and JWKS calls can't be bounced somewhere else.
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(10))
            .build()
            .expect("the HTTP client builds with static settings");
        Self { settings, pool, http, provider: RwLock::new(None) }
    }

    pub(crate) fn secure(&self) -> bool {
        self.settings.as_ref().is_none_or(|s| secure_cookies(&s.public_url))
    }

    /// Discovery and JWKS, from the internal URL, cached for `PROVIDER_TTL`.
    async fn provider(&self) -> Result<Arc<Provider>, String> {
        if let Some(p) = self.provider.read().await.as_ref().filter(|p| p.fetched.elapsed() < PROVIDER_TTL) {
            return Ok(p.clone());
        }
        let p = Arc::new(self.discover().await?);
        *self.provider.write().await = Some(p.clone());
        Ok(p)
    }

    async fn discover(&self) -> Result<Provider, String> {
        let s = self.settings.as_ref().ok_or("sign-in is not configured")?;
        let url = format!("{}/.well-known/openid-configuration", s.internal_url);
        let res = self.http.get(&url).send().await.map_err(|e| format!("discovery request failed: {e}"))?;
        if !res.status().is_success() {
            return Err(format!("discovery returned {}", res.status()));
        }
        let body = res.bytes().await.map_err(|e| format!("discovery body: {e}"))?;
        let mut meta: CoreProviderMetadata =
            serde_json::from_slice(&body).map_err(|e| format!("discovery document is invalid: {e}"))?;
        let logout: LogoutMetadata = serde_json::from_slice(&body).map_err(|e| format!("discovery document is invalid: {e}"))?;
        if meta.issuer().as_str() != s.issuer {
            return Err(format!("discovered issuer {} isn't OIDC_ISSUER", meta.issuer().as_str()));
        }
        // Server-to-server calls go to the internal URL, whichever URL Keycloak advertised them on.
        let internal = |u: &str| match u.strip_prefix(&s.issuer) {
            Some(rest) => format!("{}{rest}", s.internal_url),
            None => u.to_owned(),
        };
        let token = meta.token_endpoint().ok_or("discovery has no token endpoint")?.as_str().to_owned();
        let token = TokenUrl::new(internal(&token)).map_err(|e| format!("token endpoint: {e}"))?;
        let jwks_url = JsonWebKeySetUrl::new(internal(meta.jwks_uri().as_str())).map_err(|e| format!("jwks_uri: {e}"))?;
        let jwks = CoreJsonWebKeySet::fetch_async(&jwks_url, &self.http).await.map_err(|e| format!("JWKS fetch failed: {e}"))?;
        meta = meta.set_token_endpoint(Some(token)).set_jwks_uri(jwks_url).set_jwks(jwks);
        let redirect = RedirectUrl::new(s.callback_url()).map_err(|e| format!("PUBLIC_URL: {e}"))?;
        let client = CoreClient::from_provider_metadata(
            meta,
            ClientId::new(s.client_id.clone()),
            Some(ClientSecret::new(s.client_secret.clone())),
        )
        .set_redirect_uri(redirect);
        Ok(Provider { client, end_session: logout.end_session_endpoint, fetched: Instant::now() })
    }

    pub(crate) fn pool(&self) -> Result<&PgPool, String> {
        self.pool.as_ref().ok_or_else(|| "sign-in is not configured".into())
    }

    /// The signed-in visitor for a session ID, if the session exists and hasn't expired. Touches `last_seen_at`.
    pub async fn session_user(&self, session_id: &str) -> Option<CurrentUser> {
        self.lookup(session_id, true).await
    }

    /// The signed-in visitor for a request's session cookie, checking both session limits (AC-003-6) without
    /// touching `last_seen_at`. Background polling (the unread count, AC-002-58) isn't activity, so it never keeps
    /// an idle session alive.
    pub async fn user_from_headers_untouched(&self, headers: &HeaderMap) -> Option<CurrentUser> {
        self.lookup(cookie(headers, SESSION_COOKIE)?, false).await
    }

    async fn lookup(&self, session_id: &str, touch: bool) -> Option<CurrentUser> {
        let pool = self.pool.as_ref()?;
        // The account type is read in the same query, so a change applies to every session's next request
        // (AC-003-30).
        // So is the revocation (AC-003-56).
        type Row = (String, String, String, Vec<String>, Option<String>, bool, bool, Option<String>);
        let sql = if touch { SESSION_LOOKUP_TOUCH } else { SESSION_LOOKUP_READ };
        let row: Option<Row> = sqlx::query_as(sql)
            .bind(hash(session_id))
            .bind(SESSION_ABSOLUTE_SECS as f64)
            .bind(SESSION_IDLE_SECS as f64)
            .bind(RECENT_SIGN_IN_SECS as f64)
            .fetch_optional(pool)
            .await
            .inspect_err(|e| tracing::error!(error = %e, "session lookup failed"))
            .ok()?;
        row.map(|(subject, name, email, token_roles, chosen, agent_revoked, signed_in_recently, authenticated_at)| CurrentUser {
            subject,
            name,
            email,
            roles: account_type::effective_roles(&token_roles, chosen.as_deref(), agent_revoked),
            agent_revoked,
            account_type_locked: account_type::locked(&token_roles),
            account_type: chosen,
            signed_in_recently,
            authenticated_at,
        })
    }

    /// The signed-in visitor for a request's session cookie, if any. The `CurrentUser` extractor uses this.
    pub async fn user_from_headers(&self, headers: &HeaderMap) -> Option<CurrentUser> {
        self.session_user(cookie(headers, SESSION_COOKIE)?).await
    }

    /// Keycloak's end-session URL for an ID token, or Home without one (AC-003-8, AC-003-44).
    pub(crate) async fn end_session_url_for(&self, id_token: &str) -> String {
        let Some(s) = self.settings.as_ref() else { return "/".into() };
        match self.provider().await.map(|p| p.end_session.clone()) {
            Ok(Some(endpoint)) => end_session_url(&endpoint, id_token, s),
            Ok(None) | Err(_) => {
                tracing::warn!("no end-session endpoint, signing out of the app only");
                s.home_url()
            }
        }
    }

    /// True if `Origin` is exactly the app's own public origin (ADR 0002). State-changing requests need it.
    /// With sign-in off there's no known origin, so nothing is same-origin.
    pub fn is_same_origin(&self, headers: &HeaderMap) -> bool {
        let origin = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok());
        matches!((origin, self.settings.as_ref()), (Some(o), Some(s)) if o == s.public_url)
    }
}

/// 32 random bytes, base64url: the session and login-attempt IDs (256 bits, AC-003-6).
fn random_id() -> String {
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub(crate) fn hash(id: &str) -> Vec<u8> {
    Sha256::digest(id.as_bytes()).to_vec()
}

/// The value of cookie `name` from the request's `Cookie` headers.
pub fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v)
}

/// A `Set-Cookie` value: `HttpOnly`, `SameSite=Lax`, and `Secure` by configuration (AC-003-3, AC-003-6).
pub(crate) fn set_cookie(name: &str, value: &str, path: &str, max_age: i64, secure: bool) -> HeaderValue {
    let secure = if secure { "; Secure" } else { "" };
    let v = format!("{name}={value}; HttpOnly; SameSite=Lax; Path={path}; Max-Age={max_age}{secure}");
    HeaderValue::from_str(&v).expect("cookie values are base64url")
}

#[derive(Serialize)]
struct ApiError {
    error: &'static str,
}

pub(crate) fn json_error(status: StatusCode, error: &'static str) -> Response {
    let mut res = (status, Json(ApiError { error })).into_response();
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

pub(crate) fn not_signed_in() -> Response {
    json_error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.")
}

/// The signed-in visitor. Every authenticated route takes this extractor, and it denies by default: no valid
/// session, no request (`401` with the JSON error body).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentUser {
    /// The identity provider's `sub`. Never sent to the browser.
    #[serde(skip)]
    pub subject: String,
    pub name: String,
    pub email: String,
    /// The effective roles (AC-003-30): the ID token's, plus the chosen account type's.
    pub roles: Vec<String>,
    /// `"user"`, `"employee"`, or `null` when none is chosen (AC-003-7).
    pub account_type: Option<String>,
    /// True when the ID token carried `employee`, so the choice can't be changed here (AC-003-7, AC-003-33).
    pub account_type_locked: bool,
    /// True while an Admin has turned Agent off for this account (AC-003-56).
    pub agent_revoked: bool,
    /// The person authenticated at the identity provider in the last 10 minutes (AC-003-7, AC-003-43).
    pub signed_in_recently: bool,
    /// The session's `authenticated_at`, RFC 3339 UTC. Only the export sends it (AC-003-6).
    #[serde(skip)]
    pub authenticated_at: Option<String>,
}

impl<S> FromRequestParts<S> for CurrentUser
where
    S: Send + Sync,
    Arc<Auth>: FromRef<S>,
{
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let auth = Arc::<Auth>::from_ref(state);
        auth.user_from_headers(&parts.headers).await.ok_or_else(not_signed_in)
    }
}

/// Every role check lives here (CHG-009).
impl CurrentUser {
    fn has(&self, role: &str) -> bool {
        self.roles.iter().any(|r| r == role)
    }

    /// Filing tickets is a User or Employee action (Q43, AC-006-1). Moderators and Admins need one of those too.
    pub fn can_file_tickets(&self) -> bool {
        self.has("user") || self.has("employee")
    }

    /// Chat is for Users and Employees (Agents), like filing tickets (AC-010-7). Moderators and Admins need one
    /// of those too.
    pub fn can_chat(&self) -> bool {
        self.has("user") || self.has("employee")
    }

    /// Employees, Moderators and Admins: help desk staff. They read every `published` ticket (AC-006-6).
    pub fn is_staff(&self) -> bool {
        self.has("employee") || self.has("moderator") || self.has("admin")
    }

    /// Moderators and Admins also see content that isn't published: pending, held or rejected (AC-009-9).
    pub fn sees_unpublished(&self) -> bool {
        self.has("moderator") || self.has("admin")
    }

    /// Employees and Moderators create and edit KB articles (AC-001-39, Q150). An Admin edits only if they also
    /// hold one of those.
    pub fn can_edit_kb(&self) -> bool {
        self.has("employee") || self.has("moderator")
    }

    /// Only the `moderator` role reviews the Spicy box. An Admin moderates only if they also hold it (AC-009-9).
    pub fn can_moderate(&self) -> bool {
        self.has("moderator")
    }

    /// Appeals are decided by a Moderator or an Admin (AC-009-44, Q315). This gates only the appeals routes: the
    /// held queue and its decisions keep `can_moderate()`.
    pub fn can_decide_appeals(&self) -> bool {
        self.has("moderator") || self.has("admin")
    }

    /// Replying is for the ticket's author, while they can still file tickets, and for any Employee (AC-006-20,
    /// Q204). Moderators and Admins can read every ticket but can't reply without one of those.
    pub fn can_reply_to(&self, ticket_author_subject: &str) -> bool {
        self.has("employee") || (self.is_author(ticket_author_subject) && self.can_file_tickets())
    }

    /// Internal notes are written by Agents who didn't file the ticket (AC-006-98, Q464). A Moderator or Admin
    /// without `employee` reads notes but doesn't write them.
    pub fn can_add_note(&self, ticket_author_subject: &str) -> bool {
        self.has("employee") && !self.is_author(ticket_author_subject)
    }

    /// Changing a ticket's state as an Agent (AC-006-112, Q499): the `can_add_note` rule. Moderators and Admins act
    /// as Agents only with `employee`, and an Agent on their own ticket acts only as its requester (Q464).
    pub fn can_change_state(&self, ticket_author_subject: &str) -> bool {
        self.can_add_note(ticket_author_subject)
    }

    /// Who reads a ticket's internal notes (AC-006-98, Q464): Moderators and Admins, and Agents who didn't file
    /// it. The ticket's own author never does, unless they're a Moderator or Admin.
    pub fn reads_notes(&self, ticket_author_subject: &str) -> bool {
        self.sees_unpublished() || self.can_add_note(ticket_author_subject)
    }

    /// Only Admins list accounts and turn Agent off or back on (AC-003-57).
    pub fn can_manage_agents(&self) -> bool {
        self.has("admin")
    }

    /// Whether this visitor wrote a row. Never true for a deleted account's rows (AC-003-46).
    pub fn is_author(&self, author_subject: &str) -> bool {
        self.subject == author_subject && !author_subject.starts_with("system:")
    }
}

/// `is_author` in SQL (AC-003-46, issue #91): `column` equals the bound reader `param` and is never a `system:`
/// subject. Every query that grants something to a row's author tests authorship through this.
///
/// Both arguments are pasted into the SQL text, not bound, so they're `&'static str`: only string literals written
/// in the source (a column name such as `"r.author_subject"` and a placeholder such as `"$2"`) can reach the query,
/// never a value built at run time from a request (issue #99). Bind the reader's subject to `param`.
pub fn is_author_sql(column: &'static str, param: &'static str) -> String {
    format!("({column} = {param} AND {column} NOT LIKE 'system:%')")
}

/// The one read rule for a ticket or a reply (AC-006-6, AC-006-23, AC-009-9, AC-009-30): anyone, signed in or
/// not, reads a public item; its author, Moderators and Admins always read it; other staff once it's `published`.
pub fn can_read(viewer: Option<&CurrentUser>, author_subject: &str, moderation_status: &str, is_public: bool) -> bool {
    is_public
        || viewer.is_some_and(|u| {
            u.is_author(author_subject)
                || u.sees_unpublished()
                || (moderation_status == "published" && u.is_staff())
        })
}

/// Whether a reader sees an item's author name (AC-009-30 as modified by CHG-032, Q258, Q378): only its author,
/// Moderators and Admins. Everyone else, signed out, a User or an Agent, reads it without the name.
pub fn shows_author_name(viewer: Option<&CurrentUser>, author_subject: &str) -> bool {
    author_subject != crate::account::DELETED_SUBJECT && viewer.is_some_and(|u| u.is_author(author_subject) || u.sees_unpublished())
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/auth/login", get(login))
        .route("/api/auth/callback", get(callback))
        .route("/api/auth/logout", post(logout))
        .route("/api/me", get(me))
        .route("/api/me/account-type", post(account_type::set_account_type))
        .route("/api/me/export", post(crate::account::export_route))
        .route("/api/me/deletion", post(crate::account::deletion_route))
        .route("/api/admin/agents", get(agent_access::list))
        .route("/api/admin/agents/revocations", post(agent_access::revoke))
        .route("/api/admin/agents/restorations", post(agent_access::restore))
        .with_state(auth)
}

fn sign_in_failed(reason: &str, secure: bool) -> Response {
    // The reason never includes a token or a code (AC-003-5).
    tracing::warn!(reason, "sign-in failed");
    let to = if reason == DELETION_PENDING { SIGN_IN_DELETED } else { SIGN_IN_FAILED };
    let mut res = Redirect::to(to).into_response();
    res.headers_mut().append(header::SET_COOKIE, set_cookie(LOGIN_COOKIE, "", "/api/auth", 0, secure));
    res
}

#[derive(Deserialize)]
struct LoginQuery {
    #[serde(rename = "returnTo")]
    return_to: Option<String>,
    /// `1` asks the person to sign in again (AC-003-43). Any other value is ignored (AC-003-3).
    reauth: Option<String>,
}

/// `GET /api/auth/login` (AC-003-3): starts Authorization Code with PKCE S256.
async fn login(State(auth): State<Arc<Auth>>, Query(q): Query<LoginQuery>) -> Response {
    let secure = auth.secure();
    let reauth = q.reauth.as_deref() == Some("1");
    match start_login(&auth, q.return_to.as_deref(), reauth).await {
        Ok((url, login_id)) => {
            let mut res = Redirect::to(&url).into_response();
            res.headers_mut()
                .append(header::SET_COOKIE, set_cookie(LOGIN_COOKIE, &login_id, "/api/auth", LOGIN_TTL_SECS, secure));
            res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            res
        }
        Err(reason) => sign_in_failed(&reason, secure),
    }
}

async fn start_login(auth: &Auth, return_to: Option<&str>, reauth: bool) -> Result<(String, String), String> {
    let pool = auth.pool()?;
    let provider = auth.provider().await?;
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let mut request = provider
        .client
        .authorize_url(CoreAuthenticationFlow::AuthorizationCode, CsrfToken::new_random, Nonce::new_random)
        .add_scope(Scope::new("profile".into()))
        .add_scope(Scope::new("email".into()))
        .set_pkce_challenge(challenge);
    if reauth {
        // Keycloak asks for the credentials again even with a live session (AC-003-43).
        request = request.add_extra_param("prompt", "login").add_extra_param("max_age", "0");
    }
    let (url, state, nonce) = request.url();
    prune_expired(pool).await?;
    let login_id = random_id();
    sqlx::query("INSERT INTO auth_login (id_hash, state, nonce, pkce_verifier, return_to, reauth) VALUES ($1, $2, $3, $4, $5, $6)")
        .bind(hash(&login_id))
        .bind(state.secret())
        .bind(nonce.secret())
        .bind(verifier.secret())
        .bind(return_to.and_then(safe_return_to))
        .bind(reauth)
        .execute(pool)
        .await
        .map_err(|e| format!("couldn't store the login attempt: {e}"))?;
    Ok((url.to_string(), login_id))
}

/// Deletes login attempts past the 10-minute limit (AC-003-3) and sessions past the absolute or idle limit
/// (AC-003-6). It runs on every login, the one endpoint anyone can call to write a row, so storage stays bounded.
async fn prune_expired(pool: &PgPool) -> Result<(), String> {
    sqlx::query("DELETE FROM auth_login WHERE created_at <= now() - make_interval(secs => $1)")
        .bind(LOGIN_TTL_SECS as f64)
        .execute(pool)
        .await
        .map_err(|e| format!("couldn't delete expired login attempts: {e}"))?;
    sqlx::query(
        "DELETE FROM auth_session \
         WHERE created_at <= now() - make_interval(secs => $1) \
            OR last_seen_at <= now() - make_interval(secs => $2)",
    )
    .bind(SESSION_ABSOLUTE_SECS as f64)
    .bind(SESSION_IDLE_SECS as f64)
    .execute(pool)
    .await
    .map_err(|e| format!("couldn't delete expired sessions: {e}"))?;
    Ok(())
}

#[derive(Deserialize)]
pub struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

/// `GET /api/auth/callback` (AC-003-4, AC-003-5, AC-003-31).
async fn callback(State(auth): State<Arc<Auth>>, headers: HeaderMap, Query(q): Query<CallbackQuery>) -> Response {
    let secure = auth.secure();
    match complete_sign_in(&auth, cookie(&headers, LOGIN_COOKIE), q).await {
        Ok((session_id, return_to)) => {
            let mut res = Redirect::to(&return_to).into_response();
            let h = res.headers_mut();
            h.append(header::SET_COOKIE, set_cookie(LOGIN_COOKIE, "", "/api/auth", 0, secure));
            h.append(header::SET_COOKIE, set_cookie(SESSION_COOKIE, &session_id, "/", SESSION_ABSOLUTE_SECS, secure));
            h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            res
        }
        Err(reason) => sign_in_failed(&reason, secure),
    }
}

/// Checks the callback and creates a session. Returns the session ID and where to send the visitor, or the
/// reason it failed. Reasons name the check that failed and never contain a token or a code (AC-003-5).
async fn complete_sign_in(auth: &Auth, login_id: Option<&str>, q: CallbackQuery) -> Result<(String, String), String> {
    let pool = auth.pool()?;
    let login_id = login_id.ok_or("no login cookie")?;
    // Single use: the attempt is deleted whatever happens next.
    type Attempt = (String, String, String, Option<String>, bool, bool, i64);
    let attempt: Option<Attempt> = sqlx::query_as(
        "DELETE FROM auth_login WHERE id_hash = $1 RETURNING state, nonce, pkce_verifier, return_to, \
         created_at > now() - make_interval(secs => $2) AS fresh, reauth, \
         floor(EXTRACT(EPOCH FROM created_at))::bigint",
    )
    .bind(hash(login_id))
    .bind(LOGIN_TTL_SECS as f64)
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("login attempt lookup failed: {e}"))?;
    let (state, nonce, verifier, return_to, fresh, reauth, attempt_at) = attempt.ok_or("unknown login attempt")?;
    if !fresh {
        return Err("expired login attempt".into());
    }
    if q.error.is_some() {
        return Err("the identity provider returned an error".into());
    }
    let returned_state = q.state.ok_or("no state")?;
    // Constant-time comparison (timing-resistant-secret-traits).
    if CsrfToken::new(returned_state) != CsrfToken::new(state) {
        return Err("state mismatch".into());
    }
    let code = q.code.ok_or("no code")?;

    let provider = auth.provider().await?;
    let tokens = provider
        .client
        .exchange_code(AuthorizationCode::new(code))
        .map_err(|e| format!("token endpoint: {e}"))?
        .set_pkce_verifier(PkceCodeVerifier::new(verifier))
        .request_async(&auth.http)
        .await
        .map_err(|e| format!("code exchange failed: {}", exchange_error(&e)))?;
    let raw = tokens.id_token().ok_or("no ID token in the token response")?.to_string();
    let id_token: HhdIdToken = raw.parse().map_err(|_| "the ID token isn't a valid JWT")?;
    let verifier = provider
        .client
        .id_token_verifier()
        .set_allowed_algs([
            CoreJwsSigningAlgorithm::RsaSsaPkcs1V15Sha256,
            CoreJwsSigningAlgorithm::RsaSsaPssSha256,
            CoreJwsSigningAlgorithm::EcdsaP256Sha256,
        ])
        .set_issue_time_verifier_fn(|iat| {
            let latest = std::time::SystemTime::now() + Duration::from_secs(MAX_LEEWAY_SECS);
            if std::time::SystemTime::from(iat) <= latest {
                Ok(())
            } else {
                Err("iat is in the future".into())
            }
        });
    let claims = id_token
        .claims(&verifier, &Nonce::new(nonce))
        .map_err(|e| format!("ID token rejected: {e}"))?;

    let roles = claims.additional_claims().roles.iter().filter(|r| ROLES.contains(&r.as_str())).cloned().collect::<Vec<_>>();
    let email = claims.email().map(|e| e.as_str().to_owned()).unwrap_or_default();
    let name = claims
        .name()
        .and_then(|n| n.get(None))
        .map(|n| n.as_str().to_owned())
        .or_else(|| claims.preferred_username().map(|u| u.as_str().to_owned()))
        .unwrap_or_else(|| email.clone());
    let subject = claims.subject().as_str();
    // No identity can claim a reserved subject such as `system:deleted` (AC-003-47).
    if subject.starts_with("system:") {
        return Err("reserved subject".into());
    }
    let auth_time = claims.auth_time().map(|t| t.timestamp());
    if reauth && !auth_time.is_some_and(|t| t >= attempt_at - REAUTH_SKEW_SECS) {
        return Err("re-authentication not fresh".into());
    }
    // The pending check and the session insert run in one transaction under the account's lock, the lock a
    // deletion takes: a deletion either sees this session and erases it, or this sees its open row (AC-003-47).
    let mut tx = pool.begin().await.map_err(|e| format!("couldn't start the sign-in: {e}"))?;
    crate::account::lock(&mut tx, subject).await.map_err(|e| format!("account lock failed: {e}"))?;
    let pending: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM account_deletion WHERE subject = $1 AND completed_at IS NULL)")
            .bind(subject)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| format!("deletion lookup failed: {e}"))?;
    if pending {
        return Err(DELETION_PENDING.into());
    }
    let session_id = random_id();
    sqlx::query(
        "INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token, authenticated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7::float8))",
    )
        .bind(hash(&session_id))
        .bind(subject)
        .bind(&name)
        .bind(&email)
        .bind(&roles)
        .bind(&raw)
        .bind(auth_time.map(|t| t as f64))
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("couldn't store the session: {e}"))?;
    tx.commit().await.map_err(|e| format!("couldn't store the session: {e}"))?;
    tracing::info!("signed in");
    let return_to = return_to.unwrap_or_else(|| "/".into());
    // A first-time account chooses its type before going on (AC-003-31). `return_to` was checked by AC-003-3.
    let needs_choice = account_type::needs_choice(pool, subject, &roles)
        .await
        .map_err(|e| format!("couldn't read the account type: {e}"))?;
    if needs_choice {
        return Ok((session_id, format!("/account-type?returnTo={}", percent_encode(&return_to))));
    }
    Ok((session_id, return_to))
}

/// Percent-encodes every byte but RFC 3986's unreserved characters, for a query value (AC-003-31).
pub fn percent_encode(value: &str) -> String {
    value
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// The kind of token-call failure, without the response body, which could echo the code.
fn exchange_error<RE: std::error::Error + 'static, T: openidconnect::ErrorResponse + 'static>(
    e: &openidconnect::RequestTokenError<RE, T>,
) -> String {
    match e {
        openidconnect::RequestTokenError::ServerResponse(_) => "the provider refused the code".into(),
        openidconnect::RequestTokenError::Request(_) => "request failed".into(),
        openidconnect::RequestTokenError::Parse(_, _) => "unreadable response".into(),
        openidconnect::RequestTokenError::Other(_) => "unexpected response".into(),
    }
}

/// `GET /api/me` (AC-003-7).
async fn me(user: CurrentUser) -> Response {
    let mut res = Json(user).into_response();
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LogoutResponse {
    logout_url: String,
}

/// `POST /api/auth/logout` (AC-003-8). Same-origin only. Deletes the session and returns Keycloak's
/// end-session URL for the SPA to visit.
async fn logout(State(auth): State<Arc<Auth>>, headers: HeaderMap) -> Response {
    let Some(s) = auth.settings.as_ref() else { return json_error(StatusCode::FORBIDDEN, "Sign-out isn't available.") };
    let origin = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok());
    if origin != Some(s.public_url.as_str()) {
        return json_error(StatusCode::FORBIDDEN, "Sign out from Human Help Desk itself.");
    }
    let secure = auth.secure();
    let clear = set_cookie(SESSION_COOKIE, "", "/", 0, secure);
    let id_token: Option<String> = match (cookie(&headers, SESSION_COOKIE), auth.pool.as_ref()) {
        (Some(id), Some(pool)) => sqlx::query_scalar("DELETE FROM auth_session WHERE id_hash = $1 RETURNING id_token")
            .bind(hash(id))
            .fetch_optional(pool)
            .await
            .inspect_err(|e| tracing::error!(error = %e, "session delete failed"))
            .ok()
            .flatten(),
        _ => None,
    };
    let Some(id_token) = id_token else {
        let mut res = not_signed_in();
        res.headers_mut().append(header::SET_COOKIE, clear);
        return res;
    };
    let logout_url = match auth.provider().await.map(|p| p.end_session.clone()) {
        Ok(Some(endpoint)) => end_session_url(&endpoint, &id_token, s),
        Ok(None) | Err(_) => {
            tracing::warn!("no end-session endpoint, signing out of the app only");
            s.home_url()
        }
    };
    let mut res = Json(LogoutResponse { logout_url }).into_response();
    res.headers_mut().append(header::SET_COOKIE, clear);
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// Keycloak's end-session URL with `id_token_hint`, `client_id` and `post_logout_redirect_uri` (AC-003-8).
pub fn end_session_url(endpoint: &str, id_token: &str, s: &OidcSettings) -> String {
    let mut url = match reqwest::Url::parse(endpoint) {
        Ok(url) => url,
        Err(_) => return s.home_url(),
    };
    url.query_pairs_mut()
        .append_pair("id_token_hint", id_token)
        .append_pair("client_id", &s.client_id)
        .append_pair("post_logout_redirect_uri", &s.home_url());
    url.to_string()
}

pub mod account_type;
pub mod agent_access;

#[cfg(test)]
mod tests;
