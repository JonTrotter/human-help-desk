# CHG-005: API hardening (from the CHG-004 security review)

- Spec: SPEC-001 (Knowledge Base)
- Status: implemented
- Decisions: Q182 (anonymous counts; edge rate limiting later)
- Source: a retroactive security review of human-help-desk#24, run with the factory's `security-reviewer` instructions. Verdict: "fix before next release". It found three low issues and two informational ones. Nothing critical, high or medium.

## Why
CHG-004 added the first unauthenticated writes. The review found nothing serious. But three cheap fixes make the accepted risk ("anyone can inflate the counts") no worse than the spec describes, and keep the edge rate limiting effective once it arrives.

## Delta (ADDED)
- **AC-001-32**: If `POST /api/kb/articles/:number/feedback` arrives without `Content-Type: application/json` (parameters such as `charset` are allowed), the API shall return `415` with the JSON error body, and change nothing. This forces a CORS preflight, so another site can't make visitors' browsers vote.
- **AC-001-33**: When a client sends `HEAD /api/kb/articles/:number`, the API shall respond as for `GET`, but without adding a view. Only `GET` adds a view. Every article response (`GET` and `HEAD`) shall carry `Cache-Control: no-store`, so caches can't swallow views.
- **AC-001-34**: The API shall time out any request that takes longer than 10 seconds, including the time spent reading its body, with `408` and the JSON error body `{ "error": "<message>" }`. A slow-body client can't hold a connection open indefinitely. Tests may shorten the limit through configuration.
- **AC-001-35**: If an article path segment isn't valid percent-encoded UTF-8, the API shall return `404` with the JSON error body, not the framework's plain-text `400`.
- **AC-001-36**: When an article isn't found, the page shall show the not-found state without repeating the requested number, unless it's a well-formed `KB` number.

## Design
- **Content type:** check the header before reading the body. Keep the existing order after that: number, then existence (404), then size (413), then shape (400). The content-type check (415) comes after the 404 checks, so a bad number still gets 404.
- **HEAD:** use a separate `head` handler, or check the method, so `view_article` runs only for `GET`. `Cache-Control: no-store` is part of AC-001-33.
- **Timeout:** add `tower_http::timeout::TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, …)`, plus a body-read timeout, for the API routes. Use a 10-second default that the tests can override, and map the response to the JSON error body. Enable the `timeout` feature in `tower-http`.
- **Path rejection:** use a custom extractor, or map `Path` rejections to the JSON 404.
- **Tests:** every criterion has a named test over HTTP. The Postgres tests follow CHG-002's rules: they fail without `DATABASE_URL` and never skip.
- **Out of scope:** rate limiting (edge), sign-in, and per-user feedback.

## Delta notes
- SPEC-001 gains AC-001-32 to AC-001-36 when this change merges. It stays `trust-boundary: true`.
