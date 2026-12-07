# CHG-034: Observability on AWS: request logs with IDs, metric filters and five alarms

- Spec: SPEC-013 (new: Observability), `touches: [api, infra]`, `trust-boundary: true` (logs are a store of what visitors do, and this change decides what may reach them; it also widens `hhd-tofu`'s permissions and lets CloudWatch publish to the alert topic). Adds AC-013-1 to AC-013-13. Modifies AC-002-19 in SPEC-002 (Quality), because the panic line must stop logging the panic's message and the raw path. Modifies AC-012-8 and AC-012-35 in SPEC-012 (AWS stack, CHG-030), because `hhd-tofu` must manage metric filters, alarms and saved queries, and the budget's SNS topic also carries alarms. Modifies AC-011-5 in SPEC-011 (Legal), because the Privacy Policy must say what the server logs hold and for how long (Q266).
- Status: proposed. **Needs Jon's approval** (Q73: Jon approves specs that touch IaC). The build PR touches a gated path (`infra/aws/`, including the bootstrap's role policy), so it gets `needs-human` and Jon merges it (Q77). It touches no `.github/` file.
- Depends on: **CHG-030's build** (PR #72, open), which creates SPEC-012, `infra/aws/`, the `/hhd/prod/<service>` log groups (AC-012-34) and the budget's SNS topic (AC-012-35). This build starts after PR #72 merges. The app and checker parts (AC-013-1 to AC-013-5) need no cloud and are tested in Docker like everything else. Independent of CHG-031 and CHG-033 (both specced, not built), apart from both editing `lib/legal-content.ts`: whichever builds later rebases onto the other's text.
- Decisions: Q102 (one cloud-neutral telemetry backend, later), Q103 (SLOs and burn-rate alerts, later), Q104 (status from synthetic checks), Q105 (an on-call agent, later), Q242 (what chat logs), Q266 and Q270 (the Privacy Policy says only what the code does), Q305 and Q340 (the $15 LLM cap and the $8 chat envelope), Q353 (CloudWatch Logs, 14 days), Q354 (the budget, its SNS topic and the kill switch), Q366 (Keycloak's sign-in records), and Q397 to Q405 (this change). Research: `docs/research/aws-hosting.md` (CloudWatch free tier).

## Why
Q102 and Q103 left observability for later, and four decisions since parked their metrics and alerts on it (Q242, Q332, Q340, Q343). CHG-030 sends every container's output to CloudWatch Logs, but nothing reads those logs. On the live site, Jon would learn that it's down, throwing errors, or spending faster than planned only when a visitor told him, and there's no contact route yet (Q269).

The site is a solo, low-traffic portfolio piece with about $14 a month of headroom (Q305, Q345). So this change does the smallest useful thing with what's already free: it makes the app's logs good enough to count, counts them with CloudWatch metric filters, and emails Jon through five alarms. Everything stays inside CloudWatch's always-free tier (10 custom metrics, 10 alarm metrics, 5 GB of logs). Q102's cloud-neutral OpenTelemetry backend and Q103's SLOs stay later changes; nothing here gets in their way (Q398).

The app's logs today also have two gaps this change closes:
- **Requests aren't logged.** `TraceLayer::new_for_http()` creates its request spans and events at `DEBUG`, below the `info` filter, so a request leaves no line, and a `5xx` leaves only a bare "response failed" with no route or status.
- **Turning them on would log the full URI.** The only way to see requests today is raising the level (`RUST_LOG=tower_http=debug`), and then every line carries the span's `uri`, query string included: a `GET /api/auth/callback?code=…&state=…` would put an authorization code and its state into CloudWatch for 14 days.

**Trust boundary.** Logs are a second copy of what visitors do, kept outside the database and outside export and deletion (CHG-033). This change decides what may never reach them, gives `hhd-tofu` new permissions, and lets CloudWatch publish to the alert topic.

## What changes and what doesn't
- **New (app):** a request-log middleware in `apps/api/src/observe.rs` that gives every request an ID, returns it as `x-request-id`, and writes one line per request; a test log capture in `apps/api/src/observe/tests.rs`.
- **Changed (app):** `main.rs` swaps `TraceLayer` for the new middleware; the checker (`apps/checker/src/main.rs`) writes one structured line per probe, and its levels become upper case like the API's; any existing log line that turns out to carry an account's name, email or subject loses it (AC-013-4). The Privacy Policy's `retention` section.
- **New (AWS, `stack` layer):** `infra/aws/stack/observability.tf`: four metric filters, five alarms, two saved Logs Insights queries. **Changed:** the bootstrap's `hhd-tofu` policy and boundary (AC-012-8), the base layer's SNS topic policy (AC-012-35), `infra/aws/README.md` (a "When an alarm fires" section), and `infra/aws/infracost-usage.yml`.
- **Unchanged:** `/api/health` (Q403), every route and response body, the database, `compose.yaml`, the log groups and their 14-day retention (Q353), the budget and kill switch (AC-012-35, AC-012-36), Keycloak's sign-in records (CHG-031, Q366), and every workflow.

## Delta (ADDED: SPEC-013 Observability)

**Request logs and request IDs (Q399)**
- **AC-013-1**: When the API finishes a response to any request, it shall write exactly one `INFO` line whose message is `request`, with the fields `method`, `route`, `status` (a number), `latency_ms` (a whole number) and `request_id`. `route` is the matched route's template (for example `/api/tickets/{number}`, and `/api/{*rest}` for an unknown `/api` path), or the fixed string `spa` for anything the SPA's static files or `index.html` answered. The line is written for every outcome, including the `408` timeout (AC-001-34), the `413` body limit, the JSON `404` (AC-002-10), a `405`, and the `500` from a panicking handler (AC-002-19). `TraceLayer` is removed; nothing else logs per request.
- **AC-013-2**: The API shall give every request a new request ID, 32 lowercase hexadecimal characters from 128 random bits, and return it in an `x-request-id` header on every response, including the ones AC-013-1 lists and SPA files. An `x-request-id` header from the client shall be ignored and replaced, never logged or echoed. Every line written while the request is being handled, by any module, shall carry the ID as `request_id` in its span. Work spawned to run after the response (the moderation worker, a chat reply job) doesn't carry it.

**What never reaches the logs (Q400)**
- **AC-013-3**: No API log line shall contain a request's query string, any request or response header value (`Cookie`, `Set-Cookie`, `Authorization`, `x-request-id` from the client, `User-Agent`, `Referer`, `X-Forwarded-For`, `CF-Connecting-IP` and the rest), a request or response body, an OIDC authorization code, `state`, PKCE verifier, ID token or access token, a session ID or its hash, or a secret from the environment.
- **AC-013-4**: No API log line shall contain an account's subject, name or email address, a client IP address, or text a person wrote (a ticket, reply, KB revision, appeal reason or chat message). "Account ID" here and in the Privacy Policy means the account's subject, the ID the sign-in service gives the site (what-we-store's "account ID"), and the same rule covers any value that contains, hashes or encodes it. Lines may carry the generated row IDs of **items**: ticket numbers and reply, KB revision, appeal, chat conversation and message, account type change, and (after CHG-033) export and deletion request IDs. They identify the item, not the person. The database links many of them to an author or owner, so someone who can read both the logs and the database (only Jon) can join them, and the Privacy Policy says so (AC-013-12). No other per-account identifier exists in the schema; if a later change adds one, this AC forbids logging it. Any existing line that breaks this rule is changed in the build.

**The checker's probe line (Q403)**
- **AC-013-5**: For every probe, whether or not recording its result succeeds, the checker shall write one line `{"timestamp":…,"level":"INFO","target":"hhd_checker","fields":{"message":"probe","service":<key>,"ok":<bool>,"latency_ms":<n>}}`, with `level` `WARN` when `ok` is false. All its other lines shall use the same shape, with `level` in upper case (`INFO`, `WARN`, `ERROR`) and the text in `fields.message`, so one set of filters reads both programs.

**Metrics (Q401)**
- **AC-013-6**: The `stack` layer shall create exactly four CloudWatch Logs metric filters, on the `web` service's log group (`/hhd/prod/web`), each publishing to namespace `HHD` with no dimensions:

  | Metric | Pattern | Value |
  |---|---|---|
  | `Http5xx` | `{ $.fields.message = "request" && $.fields.status >= 500 }` | 1 |
  | `ApiHealthUp` | `{ $.target = "hhd_checker" && $.fields.message = "probe" && $.fields.service = "api-health" && $.fields.ok IS TRUE }` | 1 |
  | `ErrorLines` | `{ $.level = "ERROR" }` | 1 |
  | `ChatSettledMicros` | `{ $.fields.message = "chat reply" && $.fields.settled_micros > 0 }` | `$.fields.settled_micros` |

  No filter shall extract a field other than `settled_micros` as a value, and none shall use a field as a dimension.

**Alarms (Q402)**
- **AC-013-7**: The `stack` layer shall create exactly five CloudWatch alarms, standard resolution, each with the alert topic (AC-012-35) as its alarm action and its OK action, and thresholds from variables with these defaults:

  | Alarm | Metric and statistic | Period × periods | Fires when | Missing data |
  |---|---|---|---|---|
  | `hhd-web-5xx` | `HHD/Http5xx`, Sum | 5 min × 1 | ≥ 3 | not breaching |
  | `hhd-site-down` | `HHD/ApiHealthUp`, Sum | 5 min × 3 | < 1 | **breaching** |
  | `hhd-error-lines` | `HHD/ErrorLines`, Sum | 15 min × 1 | ≥ 5 | not breaching |
  | `hhd-chat-spend` | `HHD/ChatSettledMicros`, Sum | 1 day × 1 | > 500000 ($0.50) | not breaching |
  | `hhd-log-volume` | `AWS/Logs IncomingBytes`, Sum over the stack's log groups (metric math) | 1 day × 1 | > 157286400 (150 MiB) | not breaching |

  Each alarm's description shall say in one sentence what it means and point to the README section for it (AC-013-11). They live in `stack`, so they're destroyed by `stop` and recreated by `start`, and a stopped stack sends no alarm.
- **AC-013-8**: Across `base` and `stack`, the custom metrics in namespace `HHD` shall number at most 10 and the metrics referenced by all alarms at most 10, with no high-resolution alarm, no CloudWatch dashboard, no anomaly detector, no Contributor Insights rule, no CloudWatch agent, and Container Insights still off (AC-012-34). This keeps the change inside CloudWatch's always-free tier.

**Alert delivery (Q402)**
- **AC-013-9**: The alert topic's policy shall allow `sns:Publish` from `cloudwatch.amazonaws.com` only when `aws:SourceAccount` is the stack's account and `aws:SourceArn` matches `arn:aws:cloudwatch:us-east-1:<account>:alarm:hhd-*`. The budget statement stays as AC-012-35 has it, and no other principal may publish. The topic's email subscription is the one AC-012-35 creates, so Jon confirms no new subscription.

**Finding things (Q399)**
- **AC-013-10**: The `stack` layer shall save two CloudWatch Logs Insights queries over the stack's log groups: `hhd/request-by-id` (every line whose `fields.request_id` or `span.request_id` matches a placeholder ID, oldest first) and `hhd/recent-errors` (the last 100 `ERROR` and `WARN` lines, newest first, with `request_id` where there is one).
- **AC-013-11**: `infra/aws/README.md` shall have a section "When an alarm fires" with one subsection per alarm in AC-013-7: what it means, the first three things to check (with the saved query to run), and how to tell a real problem from a known cause (`hhd-site-down` during a slow `start`, or after the budget action stopped the instance). It also says how to find a request from the `x-request-id` a browser's developer tools show.

**Privacy Policy (Q404)**
- **AC-013-12**: The Privacy Policy's `retention` section shall say how long server logs are kept and what they hold and don't hold (the text under "Delta (MODIFIED: SPEC-011 Legal)"), and that text shall be true of AC-013-1 to AC-013-5 and AC-013-13.

**Error lines (Q400)**
- **AC-013-13**: No line the API or the checker writes after startup shall contain the `Display` or `Debug` text of an error value (a `sqlx`, `reqwest`, `serde_json`, I/O or OIDC error) or a panic's payload, because those can carry row values, URLs or the text being processed. A failure line shall instead carry a fixed message and an `error_kind` from a closed set: `db_unique_violation`, `db_foreign_key_violation`, `db_check_violation`, `db_other`, `db_unavailable`, `db_pool_timeout`, `http_timeout`, `http_connect`, `http_status`, `decode`, `io`, `panic` and `other`, plus, where there is one, the SQLSTATE `code` or the HTTP `status` as a number. The existing `cause` fields of the moderation and chat lines (Q242, Q332) already follow this rule and stay. Startup lines (before "listening") may keep their current text: they describe configuration, never a request, and AC-013-3 still keeps secrets out of them. Because Rust's default panic hook prints the payload and location to stderr, which reaches the same log group, the API and the checker shall each install a panic hook at startup that replaces the default output. The hook writes nothing to stderr itself. In the API, a panic inside a request handler is left to `catch_panic`'s line (AC-002-19), so it is counted once in `ErrorLines`. Any other panic, in a spawned task such as the moderation worker or a chat reply job (AC-013-2), makes the hook write one `ERROR` line itself, with a fixed message, `error_kind = panic` and the task's name where it has one. The hook tells the two apart by whether the request span (AC-013-1) is current. In the checker, which has no `catch_panic`, it writes one `ERROR` line with a fixed message and `error_kind = panic`.

## Delta (MODIFIED: SPEC-002 Accessibility and end-to-end quality)
- **AC-002-19** (modified): the panic line carries the request's `method`, its `route` template (AC-013-1), its `request_id` and `error_kind = panic`, and never the panic's message or the raw path. The `500` response doesn't change.

## Delta (MODIFIED: SPEC-012 AWS stack, CHG-030)
- **AC-012-8** (modified): `hhd-tofu`, and `hhd-tofu-boundary` with it, also get: `logs:PutMetricFilter`, `logs:DeleteMetricFilter` and `logs:DescribeMetricFilters` on the `/hhd/prod/*` log groups; `logs:PutQueryDefinition`, `logs:DeleteQueryDefinition` and `logs:DescribeQueryDefinitions` (these support no resource-level scoping); `cloudwatch:PutMetricAlarm`, `cloudwatch:DeleteAlarms`, `cloudwatch:TagResource`, `cloudwatch:UntagResource` and `cloudwatch:ListTagsForResource` on `arn:aws:cloudwatch:us-east-1:<account>:alarm:hhd-*`, and `cloudwatch:DescribeAlarms`; and `sns:SetTopicAttributes` and `sns:GetTopicAttributes` on the alert topic. The builder leaves out any action CHG-030's build already grants. No workload role and no workload-boundary permission changes: the containers already write their logs (AC-012-24).
- **AC-012-35** (modified): the budget's SNS topic is also the alert topic for AC-013-7, and its policy gains AC-013-9's statement. Its name and its one email subscription don't change.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy says that the server keeps logs for 14 days and what they hold (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-031 and CHG-033 have changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

**Privacy Policy** (`privacy`), `retention`, new bullet after "Sessions: until they end, as described under Cookies.":

"Server logs: 14 days. For each request, they record when it happened, which page or part of the site it was for, whether it worked, and how long it took. The site’s own server logs don’t record your IP address, name, email address, or account ID, or anything you write. Some lines record the number or ID of the item involved, such as a ticket, a reply, a chat message, or a request to download your data. Those IDs name the item, not you, but our database links each item to the account that made it."

If CHG-031's bullet ("Sign-in records … and up to 14 days in our logs.") is already there, this bullet goes after it and both stay: the sign-in service's records are Keycloak's, which this change doesn't touch. In that case the bullet ends with one more sentence, so the two can't be read as contradicting each other: "This doesn’t cover sign-in records, which can include your IP address and are described above." If CHG-031's bullet isn't there yet, CHG-031's build adds that sentence when it adds its own bullet. The "own server logs" scope is deliberate: the app's lines (AC-013-4) hold no IP address; the sign-in service's records do, and are disclosed in their own bullet. cloudflared's error lines (see Accepted, under Security) can name an origin URL, the site's own internal address, which is the "which page or part of the site" the bullet already discloses, not a visitor's.

## Design

```mermaid
flowchart LR
  subgraph web[ECS service web]
    app[app: one 'request' line per request, x-request-id]
    checker[checker: one 'probe' line per probe, through Cloudflare]
  end
  app -- awslogs --> lg[(/hhd/prod/web, 14 days)]
  checker -- awslogs --> lg
  lg -- 4 metric filters --> m[(HHD metrics)]
  logs[(AWS/Logs IncomingBytes)] --> a
  m --> a[5 alarms, stack layer]
  a -- "alarm and OK" --> sns[SNS topic shared with the budget]
  budget[Budget $34] --> sns
  sns -- email --> jon[Jon]
```

- **The request line.** One middleware, outermost, so the `408`, `413`, `404` and panic `500` responses pass through it (it replaces `TraceLayer` in `with_layers`). It reads `MatchedPath` from the request, which axum sets before `Router::layer` middleware runs (`spa` when there is none), creates a `request` span holding only `request_id`, runs the inner service inside it, then writes the line and sets `x-request-id`. Random bits come from `rand`, already a dependency, so no new crate is added. A sample line:

  ```json
  {"timestamp":"2026-12-05T10:00:00.000Z","level":"INFO","fields":{"message":"request","method":"GET","route":"/api/tickets/{number}","status":200,"latency_ms":12,"request_id":"4f1c…"},"target":"hhd_api::observe","span":{"request_id":"4f1c…","name":"request"},"spans":[…]}
  ```

- **Why route templates, not paths.** A template has bounded cardinality, can't carry a query string, and can't carry text an attacker typed into the URL. A ticket number in a path isn't personal data, but a template still answers "which route is failing".
- **The heartbeat.** The checker already probes `/api/health` every 60 seconds **through Cloudflare** (`CHECK_BASE_URL=https://aws.humanhelpdesk.com`, AC-012-22). `hhd-site-down` counts successful probes and treats missing data as breaching, so it fires when the app, the tunnel, Cloudflare's route to it, the checker or the whole instance (including after the budget action) stops working for 15 minutes. It doesn't fire for a database outage on its own, because `/api/health` doesn't touch the database; that shows up as `5xx` on the `kb-list` probe and as `ERROR` lines.
- **Thresholds.** At this traffic a ratio means little (a single visitor's failing request is 100%), so `hhd-web-5xx` is a count. `hhd-chat-spend` at $0.50 a day is about twice the pace of the $8 a month chat envelope (Q340); the ledger and the provider's key limit still do the capping. `hhd-log-volume` at 150 MiB a day is about 4.4 GiB a month, just under the 5 GB free allowance (Q353). All are variables.
- **Cost.** $0 inside the always-free tier: 4 custom metrics, 7 alarm metrics (`hhd-log-volume`'s math reads the 3 log groups), 2 saved queries (free), a few emails a month (1,000 free). Expected extra log volume: the request lines are about 300 bytes each, and the checker alone makes about 5,800 requests a day, so about 1.7 MB a day, or 52 MB a month. Infracost doesn't model the free tier, so its estimate rises by about $1.90 a month ($0.30 × 4 metrics + $0.10 × 7 alarm metrics), still under AC-012-10's $34.

## Security
`trust-boundary: true`. STRIDE for the logs, the request ID, the alert path and the new permissions.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | An OIDC code, `state`, session cookie, bearer token or secret reaches CloudWatch through a URI, header or error line | No URI, query string or header is ever logged; `route` is a template; `TraceLayer`'s `uri` span is gone (AC-013-1, AC-013-3) | `ac_013_3_no_secrets_in_logs` (drives the callback with a code and state, a cookie, an `Authorization` header and a failing route, captures every line, and asserts none of the values appears) |
| Information disclosure | A visitor's name, email, subject, IP address or written text sits in logs for 14 days, outside export and deletion | The app logs none of them (AC-013-4); IPs stay with Cloudflare and Keycloak's disclosed sign-in records (CHG-031); the Privacy Policy says what the logs hold (AC-013-12) | `ac_013_4_no_personal_data_in_logs` (signs in, files a ticket, replies and chats with known values, and asserts none appears), `CHG-034 the Privacy Policy says how long server logs are kept` |
| Information disclosure | An error's text (a database constraint message with a row value, a vendor URL, a panic message built from input) carries personal data or written text into the logs | Failure lines carry a fixed message, an `error_kind` from a closed set and a numeric code, never an error's `Display` or `Debug` text or a panic payload. A startup panic hook replaces Rust's default stderr output in the API and the checker, and logs panics outside requests without their payload (AC-013-13, AC-002-19) | `ac_013_13_unique_violation_logs_only_its_kind`, `ac_013_13_panic_payload_is_not_logged`, `ac_013_13_spawned_task_panic_is_logged_once`, `ac_013_13_checker_panic_hook_hides_the_payload`, `ac_013_13_no_error_text_in_log_calls` |
| Spoofing | A client sends its own `x-request-id` to forge or collide with another request's lines, or to inject text into logs | The client's header is ignored and replaced; IDs are 128 random bits (AC-013-2) | `ac_013_2_client_request_id_is_replaced`, `ac_013_2_request_id_is_32_hex_characters` |
| Tampering | An attacker crafts a path to forge log lines or alarm counts | Paths never reach the line, only templates; the JSON formatter escapes every field; filters match on fields, not text (AC-013-1, AC-013-6) | `ac_013_1_unmatched_paths_log_a_template`, `ac_013_6_log_lines_match_the_filter_fields` |
| Spoofing | Another account or service publishes fake alarms to the topic, or uses it to send Jon mail | The CloudWatch statement requires this account and `hhd-*` alarm ARNs (AC-013-9) | `ac_013_9_alert_topic_policy` |
| Repudiation | A failure can't be traced from what a visitor saw to what the server did | `x-request-id` on every response, the same ID on every line inside the request, and a saved query to find it (AC-013-2, AC-013-10) | `ac_013_2_request_id_on_every_response`, `ac_013_2_lines_inside_a_request_carry_its_id`, `ac_013_10_saved_queries` |
| Denial of service | The site is down or failing and nobody knows | `hhd-site-down` with missing data breaching, `hhd-web-5xx`, `hhd-error-lines`, with alarm and OK emails (AC-013-7) | `ac_013_7_alarms`, `ac_013_5_probe_line_written_when_record_fails` |
| Denial of service | Denial of wallet: a log loop or chat spend runs up the bill | `hhd-log-volume` and `hhd-chat-spend` warn early; the free-tier bound is a test; the budget and its action still stop the instance (AC-013-7, AC-013-8, AC-012-35, AC-012-36) | `ac_013_8_fits_the_free_tier`, `ac_013_7_alarms` |
| Elevation of privilege | The new `hhd-tofu` permissions let it change alarms or topics outside HHD, or silence the budget | Alarm actions scoped to `hhd-*` ARNs, topic actions to the alert topic, metric filters to `/hhd/prod/*`; boundary and role change together; `hhd-deploy` gets nothing (AC-012-8) | `ac_012_8_tofu_role_boundary` (extended), `ac_012_7_deploy_role_is_narrow` |
| Information disclosure | Alarm emails leak data | Notifications carry the alarm's name, description, metric and threshold only, never a log line (AC-013-7) | `ac_013_7_alarms` (asserts each description is fixed text) |

**Accepted:** an alarm email goes to one address, so an outage while Jon is away waits for him (Q105's on-call agent is later). `hhd-site-down` can fire once during a `start` that takes over 15 minutes; its OK email follows. cloudflared's own error lines may name a failing origin URL; they're kept 14 days like everything else and the app's callback answers only through the tunnel.

## Test plan
- **API** (`apps/api/src/observe/tests.rs`, in `docker build --target api-test`): the real router through `tower::ServiceExt::oneshot`, with a `tracing` subscriber that writes the production JSON format into a buffer, so tests assert on the exact lines CloudWatch will see. Named `ac_013_<n>_…`.
- **Checker** (`apps/checker/src/main.rs` tests): the probe line's shape, and that it's written when the insert fails.
- **Infra** (`infra/aws/stack/tests/observability.tftest.hcl`, `base/tests/budget.tftest.hcl`, `bootstrap/tests/identity.tftest.hcl`): `tofu test`, plan only, mock providers, as CHG-030 runs them in `infra-checks`. The README section is checked by the policy tests.
- **Web** (`lib/legal-content.test.ts`): the new retention bullet, scoped to "The site’s own server logs"; and, when CHG-031's sign-in bullet is present, that it comes first and that the server-logs bullet ends with "This doesn’t cover sign-in records, which can include your IP address and are described above."

| AC | Tests |
|---|---|
| AC-013-1 | `ac_013_1_one_line_per_request` (fields and types), `ac_013_1_unmatched_paths_log_a_template` (`/api/nope?x=1` logs `/api/{*rest}`), `ac_013_1_spa_routes_log_spa`, `ac_013_1_timeout_413_405_and_panic_are_logged`, `ac_013_1_no_trace_layer` |
| AC-013-2 | `ac_013_2_request_id_on_every_response`, `ac_013_2_request_id_is_32_hex_characters`, `ac_013_2_client_request_id_is_replaced`, `ac_013_2_lines_inside_a_request_carry_its_id` |
| AC-013-3 | `ac_013_3_no_secrets_in_logs` |
| AC-013-4 | `ac_013_4_no_personal_data_in_logs` (signs in, chooses an account type, files a ticket, replies and chats with a known subject, name, email and text, then asserts that none of them appears in any line, nor the subject's SHA-256 or base64, and that every numeric or ID field on the captured lines is one of the allowed item IDs) |
| AC-013-5 | `ac_013_5_probe_line_shape`, `ac_013_5_probe_line_written_when_record_fails`, `ac_013_5_levels_are_upper_case` |
| AC-013-6 | `observability.tftest.hcl`: `ac_013_6_metric_filters` (exactly four, patterns, namespace, no dimensions); API: `ac_013_6_log_lines_match_the_filter_fields` (a `5xx` request line, a chat reply line and an `ERROR` line have the fields and types the patterns read: `fields.status` and `fields.settled_micros` are numbers, `level` is `ERROR`) |
| AC-013-7 | `observability.tftest.hcl`: `ac_013_7_alarms` (names, metrics, periods, thresholds, missing-data rules, alarm and OK actions, fixed descriptions) |
| AC-013-8 | `observability.tftest.hcl`: `ac_013_8_fits_the_free_tier` (counts `HHD` metrics and alarm metrics across both layers; no dashboard, anomaly detector or Contributor Insights resource) |
| AC-013-9 | `base/tests/budget.tftest.hcl`: `ac_013_9_alert_topic_policy` |
| AC-013-10 | `observability.tftest.hcl`: `ac_013_10_saved_queries` |
| AC-013-11 | `test_ac_013_11_runbook_alarm_sections` (one heading per alarm under "When an alarm fires") |
| AC-013-12 | `lib/legal-content.test.ts`: `CHG-034 the Privacy Policy says how long server logs are kept` |
| AC-013-13 | `ac_013_13_unique_violation_logs_only_its_kind` (forces a unique violation whose conflicting value is a known string, and asserts the line has `error_kind = db_unique_violation` and `code = "23505"` and not the string), `ac_013_13_vendor_error_logs_only_its_kind` (a fake vendor that fails with a URL and body holding a known string), `ac_013_13_panic_payload_is_not_logged` (a test route panics with a known string; the test runs the API as a child process and captures its stdout and stderr, not only `tracing` output, and asserts the string appears in neither and that exactly one `error_kind = panic` line is written), `ac_013_13_spawned_task_panic_is_logged_once` (a spawned task panics with a known string: exactly one `ERROR` line with `error_kind = panic`, and the string on neither stream), `ac_013_13_no_error_text_in_log_calls` (scans `apps/api/src` and `apps/checker/src` and fails on any `tracing` call or checker `log` after startup that formats an error value with `%`, `?` or `{}`, outside an allowlist of startup lines); checker: `ac_013_13_record_failure_logs_only_its_kind`, `ac_013_13_checker_panic_hook_hides_the_payload` (a panic with a known string in a child process: one `error_kind = panic` line, and the string on neither stream) |
| AC-002-19 | `ac_002_19_panic_logs_route_and_request_id` (replaces the method-and-path assertion), `ac_013_13_panic_payload_is_not_logged` |
| AC-011-5 | `lib/legal-content.test.ts`: `CHG-034 the Privacy Policy says how long server logs are kept` |
| AC-012-8, AC-012-35 | `bootstrap/tests/identity.tftest.hcl`: `ac_012_8_tofu_role_boundary` (extended with the new actions and their scopes), `ac_012_8_boundary_covers_workload_roles` (unchanged, still passes); `base/tests/budget.tftest.hcl`: `ac_012_35_budget_and_alerts` (extended: the topic policy keeps the budget statement) |

## Delta notes
- **New living spec `specs/SPEC-013-observability.md`** from `specs/_template.md`, with `touches: [api, infra]`, `trust-boundary: true`, `decisions: [Q102, Q103, Q104, Q242, Q353, Q354, Q397, …, Q405]`, these criteria, the Security table and the test map.
- **New:** `apps/api/src/observe.rs` and `observe/tests.rs`, `infra/aws/stack/observability.tf`, `infra/aws/stack/tests/observability.tftest.hcl`. **Changed:** `apps/api/src/main.rs` (`with_layers`), `apps/checker/src/main.rs`, any log call that fails AC-013-4 or AC-013-13 (every `error = %e` after startup becomes an `error_kind`, through one small `observe::error_kind` mapping for `sqlx` and `reqwest` errors), `catch_panic` in `main.rs` (AC-002-19), `specs/SPEC-002-quality.md` (AC-002-19's wording), `apps/api/Cargo.toml` (drop the `trace` feature of `tower-http` if nothing else uses it), `lib/legal-content.ts`, the bootstrap's role and boundary, the base topic policy, `infra/aws/README.md`, `infra/aws/infracost-usage.yml`.
- **Gated:** `infra/aws/` (Q77). The build PR gets `needs-human`; Jon merges it and then re-applies the bootstrap by hand ("Needs Jon").
- **`docs/architecture.md`:** a short "Logs and alarms" part of "Running in AWS". **`docs/features.md`:** CHG-034 moves to Shipped. **`docs/build-journal.md`:** the milestone. **Decision log:** Q102's Research Backlog row says CHG-034 shipped the AWS-native minimum.

## What this leaves out (Q405)
Q102's cloud-neutral OpenTelemetry backend and a collector; traces and spans exported anywhere; Q103's SLOs, error budgets and burn-rate alerts; Q105's on-call agent; dashboards; host metrics such as memory and disk (they need the CloudWatch agent and paid custom metrics); Keycloak's metrics endpoint; a Route 53 or other external health check (Q403); browser error reporting; ledger reconciliation against OpenRouter (Q340); an alarm on moderation spend (`hhd-chat-spend` counts only the `chat reply` lines' settled cost, so it isn't total LLM spend; moderation's $1 envelope, Q329, is capped by its ledger, and the budget covers the rest); paging by SMS, Slack or phone; log export to S3 or longer retention; and the GCP and Azure equivalents. Each is its own change.

## Needs Jon
Building and testing need nothing from Jon except approving this spec (Q73: it touches IaC) and later merging the build PR (gated, Q77). **Running it** needs one step:

1. **Approve this spec** (merge this PR) and later the build PR.
2. **Re-apply the bootstrap** once, after the build PR merges and before the next `apply-base` or `start`, because `hhd-tofu`'s policy and boundary change (AC-012-8): as `hhd-prod` admin, `cd infra/aws/bootstrap && tofu init && tofu plan`, check that the plan changes only `hhd-tofu`'s policy and `hhd-tofu-boundary`, then `tofu apply`. About 2 minutes, no cost. The README repeats this.

Nothing else: the alarms email the address Jon already confirmed for the budget (AC-012-35). Q397 to Q405 are logged 🟡 for you to override, in particular Q398 (CloudWatch now, the OpenTelemetry backend later) and Q402 (five alarms, email only).
