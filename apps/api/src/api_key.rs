//! An API key for a vendor (AC-009-64, AC-010-32), shared by moderation and chat. `Debug` redacts it, and it has
//! no `Display` or `Serialize`, so it can't reach a log line, an error message or a response by accident.

use std::fmt;

use reqwest::header::HeaderValue;

#[derive(Clone)]
pub struct ApiKey(String);

impl ApiKey {
    pub fn new(key: impl Into<String>) -> Self {
        Self(key.into())
    }

    /// The `Authorization` header value, marked sensitive so it never appears in `Debug` output. `None` when the
    /// key can't be a header value.
    pub fn bearer(&self) -> Option<HeaderValue> {
        let mut v = HeaderValue::from_str(&format!("Bearer {}", self.0)).ok()?;
        v.set_sensitive(true);
        Some(v)
    }
}

impl fmt::Debug for ApiKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ApiKey(<redacted>)")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ac_009_64_api_key_debug_is_redacted() {
        let k = ApiKey::new("sk-very-secret");
        assert_eq!(format!("{k:?}"), "ApiKey(<redacted>)");
        let h = k.bearer().unwrap();
        assert!(h.is_sensitive());
        assert!(!format!("{h:?}").contains("very-secret"));
        assert!(ApiKey::new("bad\nkey").bearer().is_none());
    }
}
