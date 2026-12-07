//! The SPA fallback (SPEC-002, CHG-064): every path that isn't an API route or a file gets `index.html`, with `200`
//! when it matches a page route in `config/spa-routes.json` (AC-002-43, AC-002-44) and `404` otherwise (AC-002-45).
//! Every `200`, `206` or `304` from the static directory carries one fixed `Cache-Control` (CHG-076, AC-002-69).

use std::sync::Arc;

use axum::{
    extract::{Request, State},
    http::{header, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::Response,
    Router,
};
use serde::Deserialize;
use tower_http::services::{ServeDir, ServeFile};

/// The SPA's route patterns, the same list as `App.tsx`'s `ROUTES` (a web unit test keeps them equal).
pub const ROUTES_JSON: &str = include_str!("../../../config/spa-routes.json");

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RoutesFile {
    routes: Vec<String>,
}

#[derive(Debug, PartialEq)]
enum Segment {
    Static(String),
    Param,
}

/// The parsed route list. Matching mirrors React Router 7's `matchRoutes` with no basename (AC-002-44).
#[derive(Debug)]
pub struct Routes(Vec<Vec<Segment>>);

impl Routes {
    /// Parses and checks the list. A bad or repeated pattern is an error naming it (AC-002-43).
    pub fn load(json: &str) -> Result<Self, String> {
        let file: RoutesFile =
            serde_json::from_str(json).map_err(|e| format!("config/spa-routes.json isn't valid: {e}"))?;
        let mut seen = std::collections::HashSet::new();
        let mut routes = Vec::with_capacity(file.routes.len());
        for pattern in &file.routes {
            let bad = |why: &str| format!("config/spa-routes.json: the pattern {pattern:?} {why}");
            if !seen.insert(pattern.as_str()) {
                return Err(bad("appears twice"));
            }
            let Some(rest) = pattern.strip_prefix('/') else {
                return Err(bad("doesn't start with /"));
            };
            if pattern.contains('*') || pattern.contains('?') {
                return Err(bad("holds a * or a ?"));
            }
            let mut segments = Vec::new();
            if !rest.is_empty() {
                for segment in rest.split('/') {
                    if segment.is_empty() {
                        return Err(bad("holds an empty segment"));
                    }
                    if segment == ":" {
                        return Err(bad("holds a parameter with no name"));
                    }
                    segments.push(if segment.starts_with(':') {
                        Segment::Param
                    } else {
                        Segment::Static(segment.to_owned())
                    });
                }
            }
            routes.push(segments);
        }
        Ok(Routes(routes))
    }

    /// Whether React Router would render a page (not the Not Found page) for `target`, a path that may carry a
    /// query string or fragment. Parameter values are never checked.
    pub fn matches(&self, target: &str) -> bool {
        let path = target.split(['?', '#']).next().unwrap_or("");
        let path = path.trim_end_matches('/');
        let segments: Vec<&str> = if path.is_empty() {
            // Only slashes (or nothing): Home.
            Vec::new()
        } else {
            let Some(rest) = path.strip_prefix('/') else { return false };
            rest.split('/').collect()
        };
        if segments.iter().any(|s| s.is_empty()) {
            return false;
        }
        // React Router decodes every segment, or, if any segment isn't valid, none.
        let decoded: Option<Vec<String>> = segments.iter().map(|s| percent_decode(s)).collect();
        match decoded {
            Some(decoded) => self.matches_segments(&decoded),
            None => self.matches_segments(&segments),
        }
    }

    fn matches_segments<S: AsRef<str>>(&self, segments: &[S]) -> bool {
        self.0.iter().any(|pattern| {
            pattern.len() == segments.len()
                && pattern.iter().zip(segments).all(|(p, s)| match p {
                    Segment::Param => !s.as_ref().is_empty(),
                    Segment::Static(name) => name.eq_ignore_ascii_case(s.as_ref()),
                })
        })
    }
}

/// Percent-decodes one segment as `decodeURIComponent` does, or `None` if it isn't valid percent-encoded UTF-8.
fn percent_decode(segment: &str) -> Option<String> {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = bytes.get(i + 1..i + 3)?;
            let hex = std::str::from_utf8(hex).ok()?;
            if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                return None;
            }
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The static directory's service: real files from `ServeDir`, and `index.html` for everything else, with the
/// status from the route list (AC-002-45), all inside the cache layer (AC-002-69). Fails, naming the pattern, if
/// the list is bad.
pub fn service(static_dir: &str) -> Result<Router, String> {
    let routes = Arc::new(Routes::load(ROUTES_JSON)?);
    let index = Router::new()
        .fallback_service(ServeFile::new(format!("{static_dir}/index.html")))
        .layer(middleware::from_fn_with_state(routes, set_status));
    Ok(Router::new()
        .fallback_service(ServeDir::new(static_dir).fallback(index))
        .layer(middleware::from_fn(set_cache_control)))
}

/// Vite's content-hashed files: their bytes never change under their name (AC-002-70).
pub const IMMUTABLE: &str = "public, max-age=31536000, immutable";
/// `index.html` and every unhashed file: keep a copy, but ask before each use.
pub const NO_CACHE: &str = "no-cache";

/// The `Cache-Control` for a static answer to the request path `path` with `status`, or `None` to leave the answer
/// as it is (AC-002-69). Reads the path as it arrived: only a literal `/assets/` prefix is long-lived.
pub fn cache_control(path: &str, status: StatusCode) -> Option<&'static str> {
    if !matches!(status, StatusCode::OK | StatusCode::PARTIAL_CONTENT | StatusCode::NOT_MODIFIED) {
        return None;
    }
    Some(if path.starts_with("/assets/") { IMMUTABLE } else { NO_CACHE })
}

/// Fills in `Cache-Control` from `cache_control` when the answer has none yet, so the fallback's `no-cache` on
/// `index.html` and its `no-store` on a `404` stand (AC-002-69).
async fn set_cache_control(req: Request, next: Next) -> Response {
    let path = req.uri().path().to_owned();
    let mut res = next.run(req).await;
    if !res.headers().contains_key(header::CACHE_CONTROL) {
        if let Some(value) = cache_control(&path, res.status()) {
            res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(value));
        }
    }
    res
}

/// The headers that could make `ServeFile` answer `304`, `412` or `206` instead of the whole page.
const CONDITIONAL: [header::HeaderName; 6] = [
    header::IF_NONE_MATCH,
    header::IF_MODIFIED_SINCE,
    header::IF_MATCH,
    header::IF_UNMODIFIED_SINCE,
    header::IF_RANGE,
    header::RANGE,
];

/// Leaves a matching path's answer as `ServeFile` gives it, and turns any other into an uncacheable `404` with
/// the same body. If `index.html` can't be read, `ServeFile`'s own answer stands.
async fn set_status(State(routes): State<Arc<Routes>>, mut req: Request, next: Next) -> Response {
    if routes.matches(req.uri().path()) {
        // `index.html` is never immutable, whatever path it answers (AC-002-69).
        let mut res = next.run(req).await;
        if matches!(res.status(), StatusCode::OK | StatusCode::PARTIAL_CONTENT | StatusCode::NOT_MODIFIED) {
            res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(NO_CACHE));
        }
        return res;
    }
    for name in CONDITIONAL {
        req.headers_mut().remove(name);
    }
    let mut res = next.run(req).await;
    if res.status() != StatusCode::OK {
        return res;
    }
    *res.status_mut() = StatusCode::NOT_FOUND;
    let headers = res.headers_mut();
    headers.remove(header::ETAG);
    headers.remove(header::LAST_MODIFIED);
    headers.remove(header::ACCEPT_RANGES);
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"));
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    fn routes() -> Routes {
        Routes::load(ROUTES_JSON).unwrap()
    }

    /// One group of the case table that `apps/web/src/test/spa-routes.test.ts` also checks against React Router.
    fn check(group: &str) {
        let table: serde_json::Value = serde_json::from_str(include_str!("spa_cases.json")).unwrap();
        let rows = table[group].as_array().unwrap_or_else(|| panic!("no case group {group}"));
        assert!(!rows.is_empty(), "{group}");
        let routes = routes();
        for row in rows {
            let path = row[0].as_str().unwrap();
            let expected = row[1].as_bool().unwrap();
            assert_eq!(routes.matches(path), expected, "{group}: {path}");
        }
    }

    #[test]
    fn ac_002_43_the_route_list_loads_with_no_duplicates_or_bad_patterns() {
        let routes = routes();
        assert!(routes.0.len() >= 20);
        check("every_pattern");
    }

    #[test]
    fn ac_002_43_a_bad_pattern_is_refused_with_its_name() {
        for (pattern, why) in [
            ("kb", "doesn't start with /"),
            ("/kb//edit", "empty segment"),
            ("/kb/", "empty segment"),
            ("/kb/*", "* or a ?"),
            ("*", "doesn't start with /"),
            ("/kb/:number?", "* or a ?"),
            ("/kb/:", "no name"),
        ] {
            let json = format!(r#"{{"routes":["/", {}]}}"#, serde_json::to_string(pattern).unwrap());
            let err = Routes::load(&json).unwrap_err();
            assert!(err.contains(&format!("{pattern:?}")) && err.contains(why), "{pattern}: {err}");
        }
        let err = Routes::load(r#"{"routes":["/kb","/status","/kb"]}"#).unwrap_err();
        assert!(err.contains(r#""/kb""#) && err.contains("twice"), "{err}");
        assert!(Routes::load(r#"{"paths":[]}"#).is_err());
    }

    #[test]
    fn ac_002_43_the_committed_list_builds_the_service() {
        // `service` parses the committed list; it loads, so the router builds.
        assert!(service("./static").is_ok());
    }

    #[test]
    fn ac_002_69_only_static_answers_get_a_cache_header() {
        for status in [StatusCode::OK, StatusCode::PARTIAL_CONTENT, StatusCode::NOT_MODIFIED] {
            assert_eq!(cache_control("/assets/index-a1B2c3D4.js", status), Some(IMMUTABLE), "{status}");
            for path in ["/", "/index.html", "/theme-init.js", "/%61ssets/x.js", "/kb", "/assetsx/a.js"] {
                assert_eq!(cache_control(path, status), Some(NO_CACHE), "{path} {status}");
            }
        }
        for status in [
            StatusCode::NOT_FOUND,
            StatusCode::METHOD_NOT_ALLOWED,
            StatusCode::MOVED_PERMANENTLY,
            StatusCode::TEMPORARY_REDIRECT,
            StatusCode::PERMANENT_REDIRECT,
            StatusCode::PRECONDITION_FAILED,
            StatusCode::RANGE_NOT_SATISFIABLE,
            StatusCode::INTERNAL_SERVER_ERROR,
        ] {
            for path in ["/assets/app.js", "/", "/kb", "/theme-init.js"] {
                assert_eq!(cache_control(path, status), None, "{path} {status}");
            }
        }
    }

    #[test]
    fn ac_002_69_values_are_fixed_and_index_is_never_immutable() {
        assert_eq!(IMMUTABLE, "public, max-age=31536000, immutable");
        assert_eq!(NO_CACHE, "no-cache");
        // Only the literal prefix is long-lived; the page routes never start with it.
        let routes = routes();
        for path in ["/", "/index.html", "/kb", "/kb/KB0000001", "/status"] {
            assert!(!cache_control(path, StatusCode::OK).unwrap().contains("immutable"), "{path}");
        }
        assert!(!routes.matches("/assets/app.js"));
    }

    #[test]
    fn ac_002_44_query_and_fragment_are_ignored() {
        check("query_and_fragment");
    }

    #[test]
    fn ac_002_44_static_segments_ignore_ascii_case() {
        check("ascii_case");
    }

    #[test]
    fn ac_002_44_trailing_slashes_are_ignored() {
        check("trailing_slashes");
    }

    #[test]
    fn ac_002_44_a_parameter_is_one_non_empty_segment() {
        check("one_non_empty_segment");
    }

    #[test]
    fn ac_002_44_segments_are_percent_decoded_like_react_router() {
        check("percent_decoding");
    }

    #[test]
    fn ac_002_44_bad_encoding_matches_undecoded() {
        check("bad_encoding");
    }

    #[test]
    fn ac_002_44_parameter_values_are_never_checked() {
        check("parameter_values_never_checked");
    }

    #[test]
    fn ac_002_44_empty_inner_segments_and_extra_segments_match_nothing() {
        check("empty_inner_and_extra_segments");
        let long = "/kb".repeat(4000);
        assert!(!routes().matches(&long));
        let long_param = format!("/kb/{}", "x".repeat(8000));
        assert!(routes().matches(&long_param));
    }

    #[test]
    fn ac_002_44_percent_decode_follows_decode_uri_component() {
        assert_eq!(percent_decode("%6Bb").as_deref(), Some("kb"));
        assert_eq!(percent_decode("a%2Fb").as_deref(), Some("a/b"));
        assert_eq!(percent_decode("%E2%9C%93").as_deref(), Some("✓"));
        for bad in ["%", "%z", "%zz", "%C3", "%FF", "%ED%A0%80", "%+1"] {
            assert_eq!(percent_decode(bad), None, "{bad}");
        }
    }
}
