//! Security headers on every response (CHG-066, AC-002-50, AC-002-51).
//!
//! One `map_response` layer, outermost in `with_layers`, sets each header below that a response doesn't already
//! carry. The values are fixed strings: nothing from the request reaches a header. To let the SPA load something
//! from another source (a third-party script, an image host), widen `CONTENT_SECURITY_POLICY` here and say why in
//! the change that does it.

use axum::{
    http::{header, HeaderName, HeaderValue},
    response::Response,
};

/// The policy (AC-002-51): the app's own origin and nothing else. No inline script or style, no `eval`, no `data:`
/// or `blob:` source, and no framing.
pub const CONTENT_SECURITY_POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; \
font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/// What `Permissions-Policy` turns off: features the app never uses.
pub const PERMISSIONS_POLICY: &str =
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()";

/// Every header the layer sets, with its value (AC-002-50).
pub const HEADERS: [(HeaderName, &str); 7] = [
    (header::CONTENT_SECURITY_POLICY, CONTENT_SECURITY_POLICY),
    (header::X_FRAME_OPTIONS, "DENY"),
    (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    (header::REFERRER_POLICY, "same-origin"),
    (HeaderName::from_static("permissions-policy"), PERMISSIONS_POLICY),
    (HeaderName::from_static("cross-origin-opener-policy"), "same-origin"),
    (HeaderName::from_static("cross-origin-resource-policy"), "same-origin"),
];

/// Adds each of `HEADERS` that `res` doesn't already carry. Only the head changes, so a streamed body still streams.
pub async fn add(mut res: Response) -> Response {
    let headers = res.headers_mut();
    for (name, value) in HEADERS {
        if !headers.contains_key(&name) {
            headers.insert(name, HeaderValue::from_static(value));
        }
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::StatusCode};
    use http_body_util::BodyExt;

    #[test]
    fn ac_002_51_the_policy_is_exactly_the_spec() {
        assert_eq!(
            CONTENT_SECURITY_POLICY,
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; \
             connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        );
    }

    #[test]
    fn ac_002_51_the_policy_allows_nothing_inline_eval_data_or_foreign() {
        for banned in ["unsafe-", "data:", "blob:", "*", "http", "nonce-", "sha256-", "report-"] {
            assert!(!CONTENT_SECURITY_POLICY.contains(banned), "{banned}");
        }
        for directive in CONTENT_SECURITY_POLICY.split("; ") {
            let mut parts = directive.split(' ');
            parts.next(); // the directive name
            let sources: Vec<&str> = parts.collect();
            assert!(sources == ["'self'"] || sources == ["'none'"], "{directive}");
        }
    }

    #[tokio::test]
    async fn ac_002_50_add_sets_every_header_on_a_bare_response() {
        let res = add(Response::new(Body::empty())).await;
        let expected = [
            ("content-security-policy", CONTENT_SECURITY_POLICY),
            ("x-frame-options", "DENY"),
            ("x-content-type-options", "nosniff"),
            ("referrer-policy", "same-origin"),
            ("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()"),
            ("cross-origin-opener-policy", "same-origin"),
            ("cross-origin-resource-policy", "same-origin"),
        ];
        assert_eq!(res.headers().len(), expected.len());
        for (name, value) in expected {
            let all: Vec<_> = res.headers().get_all(name).iter().collect();
            assert_eq!(all, [value], "{name}");
        }
    }

    #[tokio::test]
    async fn ac_002_50_add_keeps_a_value_already_set_and_does_not_repeat_it() {
        let mut res = Response::new(Body::empty());
        res.headers_mut().insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
        res.headers_mut().insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("sandbox"));
        let res = add(res).await;
        assert_eq!(res.headers().get_all(header::X_CONTENT_TYPE_OPTIONS).iter().count(), 1);
        let csp: Vec<_> = res.headers().get_all(header::CONTENT_SECURITY_POLICY).iter().collect();
        assert_eq!(csp, ["sandbox"]);
        assert_eq!(res.headers()[header::X_FRAME_OPTIONS], "DENY");
    }

    #[tokio::test]
    async fn ac_002_50_add_changes_nothing_else() {
        let mut res = Response::new(Body::from("hello"));
        *res.status_mut() = StatusCode::IM_A_TEAPOT;
        res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        res.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain"));
        res.headers_mut().append(header::SET_COOKIE, HeaderValue::from_static("a=1"));
        res.headers_mut().append(header::SET_COOKIE, HeaderValue::from_static("b=2"));
        let res = add(res).await;
        assert_eq!(res.status(), StatusCode::IM_A_TEAPOT);
        assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
        assert_eq!(res.headers()[header::CONTENT_TYPE], "text/plain");
        let cookies: Vec<_> = res.headers().get_all(header::SET_COOKIE).iter().collect();
        assert_eq!(cookies, ["a=1", "b=2"]);
        assert_eq!(res.headers().len(), 4 + HEADERS.len());
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], b"hello");
    }
}
