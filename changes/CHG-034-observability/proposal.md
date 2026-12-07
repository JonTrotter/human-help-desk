# CHG-034: Observability: a cloud-neutral contract, built on AWS first

- Spec: SPEC-013 (new: Observability), the cloud-neutral contract every stack meets, `touches: [api, infra]`, `trust-boundary: true` (logs are a store of what visitors do, and this change decides what may reach them; on AWS it also widens `hhd-tofu`'s permissions and lets CloudWatch publish to the alert topic). Adds AC-013-1 to AC-013-14. Adds AC-012-39 to AC-012-44 to SPEC-012 (AWS stack, CHG-030), which realize the contract on AWS, and modifies AC-012-8, AC-012-34 and AC-012-35 there, because `hhd-tofu` must manage metric filters, alarms and saved queries, the log groups must stay unexported, and the budget's SNS topic also carries alarms. Modifies AC-002-19 in SPEC-002 (Quality), because the panic line must stop logging the panic's message and the raw path. Modifies AC-011-5 in SPEC-011 (Legal), because the Privacy Policy must say what the server logs hold and for how long (Q266).
- Status: proposed. **Needs Jon's approval** (Q73: Jon approves specs that touch IaC). The build PR touches a gated path (`infra/aws/`, including the bootstrap's role policy), so it gets `needs-human` and Jon merges it (Q77). It touches no `.github/` file.
- Depends on: **CHG-030's build** (PR #72, open), which creates SPEC-012, `infra/aws/`, the `/hhd/prod/<service>` log groups (AC-012-34) and the budget's SNS topic (AC-012-35). This build starts after PR #72 merges. The app and checker parts (AC-013-1 to AC-013-5, AC-013-13) need no cloud and are tested in Docker like everything else. Independent of CHG-031 and CHG-033 (both specced, not built), apart from both editing `lib/legal-content.ts`: whichever builds later rebases onto the other's text. AC-012-39 to AC-012-44 are the next numbers after PR #72's AC-012-38; if another change claims them first, the later build renumbers.
- Decisions: Q14 (cloud-agnostic app, cloud-specific IaC), Q38 to Q40 (a stack per cloud), Q102 (one cloud-neutral telemetry backend, later), Q103 (SLOs and burn-rate alerts, later), Q104 (status from synthetic checks), Q105 (an on-call agent, later), Q242 (what chat logs), Q266 and Q270 (the Privacy Policy says only what the code does), Q305 and Q340 (the $15 LLM cap and the $8 chat envelope), Q353 (CloudWatch Logs, 14 days), Q354 (the budget, its SNS topic and the kill switch), Q366 (Keycloak's sign-in records), Q397 to Q405 (this change), and Q658 to Q660 (the cloud-neutral contract, 14 days on every stack, and where the AWS part lives). Research: `docs/research/aws-hosting.md` (CloudWatch free tier).

## Why
Q102 and Q103 left observability for later, and four decisions since parked their metrics and alerts on it (Q242, Q332, Q340, Q343). CHG-030 sends every container's output to CloudWatch Logs, but nothing reads those logs. On the live site, Jon would learn that it's down, throwing errors, or spending faster than planned only when a visitor told him, and there's no contact route yet (Q269).

The site is a solo, low-traffic portfolio piece with about $14 a month of headroom (Q305, Q345). So this change does the smallest useful thing with what's already free: it makes the app's logs good enough to count, says which signals every stack derives from them and which alarms it raises, and builds that on AWS with CloudWatch metric filters and five alarms that email Jon, inside CloudWatch's always-free tier (10 custom metrics, 10 alarm metrics, 5 GB of logs). Q102's cloud-neutral OpenTelemetry backend and Q103's SLOs stay later changes; nothing here gets in their way (Q398).

**Cloud-neutral first (Q658).** The project's principle is one app on every cloud, with only the infrastructure differing (Q14), and GCP and Azure stacks are planned beside AWS (Q38 to Q40). So SPEC-013 is a contract any stack can meet: the log lines the app writes (plain JSON to stdout), the signals and alarms derived from them, the saved investigations, the runbook, the cost rule and 14 days of log retention. It names no cloud service. SPEC-012 (AWS stack) says how AWS meets it (AC-012-39 to AC-012-44); a GCP or Azure stack's spec will do the same with its own services (for example Cloud Logging log-based metrics and Cloud Monitoring alerting policies, or Azure Monitor log alerts on a Log Analytics workspace) when that stack is built. Jon asked for this on 2026-12-07.

The app's logs today also have two gaps this change closes:
- **Requests aren't logged.** `TraceLayer::new_for_http()` creates its request spans and events at `DEBUG`, below the `info` filter, so a request leaves no line, and a `5xx` leaves only a bare "response failed" with no route or status.
- **Turning them on would log the full URI.** The only way to see requests today is raising the level (`RUST_LOG=tower_http=debug`), and then every line carries the span's `uri`, query string included: a `GET /api/auth/callback?code=…&state=…` would put an authorization code and its state into the logs for 14 days.

**Trust boundary.** Logs are a second copy of what visitors do, kept outside the database and outside export and deletion (CHG-033). This change decides what may never reach them and how long they're kept on any cloud, and on AWS gives `hhd-tofu` new permissions and lets CloudWatch publish to the alert topic.

## What changes and what doesn't
- **New (app):** a request-log middleware in `apps/api/src/observe.rs` that gives every request an ID, returns it as `x-request-id`, and writes one line per request; a test log capture in `apps/api/src/observe/tests.rs`.
- **Changed (app):** `main.rs` swaps `TraceLayer` for the new middleware; the checker (`apps/checker/src/main.rs`) writes one structured line per probe, and its levels become upper case like the API's; any existing log line that turns out to carry an account's name, email or subject loses it (AC-013-4). The Privacy Policy's `retention` section.
- **New (AWS, `stack` layer, SPEC-012):** `infra/aws/stack/observability.tf`: four metric filters, five alarms, two saved Logs Insights queries. **Changed:** the bootstrap's `hhd-tofu` policy and boundary (AC-012-8), the base layer's SNS topic policy (AC-012-35), `infra/aws/README.md` (a "When an alarm fires" section), and `infra/aws/infracost-usage.yml`.
- **Unchanged:** `/api/health` (Q403), every route and response body, the database, `compose.yaml`, the log groups and their 14-day retention (Q353, now also required by AC-013-14), the budget and kill switch (AC-012-35, AC-012-36), Keycloak's sign-in records (CHG-031, Q366), and every workflow. No GCP or Azure file: those stacks don't exist yet.

## Delta (ADDED: SPEC-013 Observability)
SPEC-013 names no cloud service. "The stack" is whichever cloud's stack serves the site; each stack's own spec says how it meets every AC from AC-013-6 on, and its tests prove it.

**Request logs and request IDs (Q399)**
- **AC-013-1**: When the API finishes a response to any request, it shall write exactly one `INFO` line whose message is `request`, with the fields `method`, `route`, `status` (a number), `latency_ms` (a whole number) and `request_id`. `route` is the matched route's template (for example `/api/tickets/{number}`, and `/api/{*rest}` for an unknown `/api` path), or the fixed string `spa` for anything the SPA's static files or `index.html` answered. The line is written for every outcome, including the `408` timeout (AC-001-34), the `413` body limit, the JSON `404` (AC-002-10), a `405`, and the `500` from a panicking handler (AC-002-19). `TraceLayer` is removed; nothing else logs per request.
- **AC-013-2**: The API shall give every request a new request ID, 32 lowercase hexadecimal characters from 128 random bits, and return it in an `x-request-id` header on every response, including the ones AC-013-1 lists and SPA files. An `x-request-id` header from the client shall be ignored and replaced, never logged or echoed. Every line written while the request is being handled, by any module, shall carry the ID as `request_id` in its span. Work spawned to run after the response (the moderation worker, a chat reply job) doesn't carry it.

**What never reaches the logs (Q400)**
- **AC-013-3**: No API log line shall contain a request's query string, any request or response header value (`Cookie`, `Set-Cookie`, `Authorization`, `x-request-id` from the client, `User-Agent`, `Referer`, `X-Forwarded-For`, `CF-Connecting-IP` and the rest), a request or response body, an OIDC authorization code, `state`, PKCE verifier, ID token or access token, a session ID or its hash, or a secret from the environment.
- **AC-013-4**: No API log line shall contain an account's subject, name or email address, a client IP address, or text a person wrote (a ticket, reply, KB revision, appeal reason or chat message). "Account ID" here and in the Privacy Policy means the account's subject, the ID the sign-in service gives the site (what-we-store's "account ID"), and the same rule covers any value that contains, hashes or encodes it. Lines may carry the generated row IDs of **items**: ticket numbers and reply, KB revision, appeal, chat conversation and message, account type change, and (after CHG-033) export and deletion request IDs. They identify the item, not the person. The database links many of them to an author or owner, so someone who can read both the logs and the database (only Jon) can join them, and the Privacy Policy says so (AC-013-12). No other per-account identifier exists in the schema; if a later change adds one, this AC forbids logging it. Any existing line that breaks this rule is changed in the build.

**The checker's probe line (Q403)**
- **AC-013-5**: For every probe, whether or not recording its result succeeds, the checker shall write one line `{"timestamp":…,"level":"INFO","target":"hhd_checker","fields":{"message":"probe","service":<key>,"ok":<bool>,"latency_ms":<n>}}`, with `level` `WARN` when `ok` is false. All its other lines shall use the same shape, with `level` in upper case (`INFO`, `WARN`, `ERROR`) and the text in `fields.message`, so one set of filters reads both programs.

**Signals (Q401, Q658)**
- **AC-013-6**: Each stack shall derive these five signals, under these names or the closest its cloud allows, from the stack's log lines (the first four from the service that runs the app and the checker, `web`; `LogBytes` from every service), using the cloud's own log-based metrics or log queries (no agent or SDK in the app):

  | Signal | What it measures | Lines it reads | Value |
  |---|---|---|---|
  | `Http5xx` | responses that failed on the server | `fields.message = "request"` and `fields.status >= 500` | 1 per line |
  | `ApiHealthUp` | the heartbeat: successful probes of `/api/health` | `target = "hhd_checker"`, `fields.message = "probe"`, `fields.service = "api-health"` and `fields.ok` true | 1 per line |
  | `ErrorLines` | failures the app or checker logged | `level = "ERROR"` | 1 per line |
  | `ChatSettledMicros` | chat spend | `fields.message = "chat reply"` and `fields.settled_micros > 0` | `fields.settled_micros` |
  | `LogBytes` | log volume | every log line of every service in the stack | the bytes the cloud records as ingested |

  No signal shall take a value from any field other than `settled_micros`, and none shall use a field as a dimension or label, so no signal can hold a person's data and the count of signals stays fixed.

**Alarms (Q402, Q658)**
- **AC-013-7**: Each stack shall raise exactly these five alarms, named as here, with thresholds and windows configurable and these defaults:

  | Alarm | Signal, summed over the window | Window | Fires when | With no data |
  |---|---|---|---|---|
  | `hhd-web-5xx` | `Http5xx` | 5 minutes | ≥ 3 | doesn't fire |
  | `hhd-site-down` | `ApiHealthUp` | 15 minutes (3 consecutive 5-minute windows) | < 1 | **fires** |
  | `hhd-error-lines` | `ErrorLines` | 15 minutes | ≥ 5 | doesn't fire |
  | `hhd-chat-spend` | `ChatSettledMicros` | 1 day | > 500000 ($0.50) | doesn't fire |
  | `hhd-log-volume` | `LogBytes` | 1 day | > 157286400 (150 MiB) | doesn't fire |

  Each alarm shall notify both when it fires and when it recovers, by email to the operator through the stack's alert channel: the same channel and address the stack's budget alerts use, so the operator confirms no new subscription. Each alarm's description shall say in one fixed sentence what it means and point to its runbook section (AC-013-11), and a notification shall carry only the alarm's name, description, signal, threshold and state, never a log line. A stopped stack sends no alarm: the alarms go away or are disabled with the stack's running part.
- **AC-013-8**: Each stack's observability (the signals, alarms, saved investigations and notifications) shall stay inside its cloud's always-free logging and monitoring allowances at the expected volume, or, where a cloud has none that fits, within a monthly amount its stack spec states and counts toward the cloud budget (Q305). No dashboard, anomaly detection, host monitoring agent or high-resolution alarm comes with this contract. The stack spec names the allowance it relies on, and a test checks the counts that allowance limits.

**Alert delivery (Q402, Q658)**
- **AC-013-9**: Only the stack's own alarms (`hhd-*`, in the stack's own account, project or subscription) and its budget may send to the alert channel. Where the channel is a resource other principals could publish to (an SNS or Pub/Sub topic), its policy shall allow exactly those two senders. A channel that only the cloud's own alerting service can use (a Cloud Monitoring email channel, an Azure Monitor action group) meets this as it is.

**Finding things (Q399, Q658)**
- **AC-013-10**: Each stack shall save two queries in its cloud's log query tool, over all the stack's services' logs: `hhd/request-by-id` (every line whose `fields.request_id` or `span.request_id` matches a placeholder ID, oldest first) and `hhd/recent-errors` (the last 100 `ERROR` and `WARN` lines, newest first, with `request_id` where there is one).
- **AC-013-11**: Each stack's README (`infra/<cloud>/README.md`) shall have a section "When an alarm fires" with one subsection per alarm in AC-013-7: what it means, the first three things to check (with the saved query to run), and how to tell a real problem from a known cause on that cloud (such as `hhd-site-down` during a slow `start`, or after the budget's kill switch stopped the stack). It also says how to find a request from the `x-request-id` a browser's developer tools show.

**Privacy Policy (Q404)**
- **AC-013-12**: The Privacy Policy's `retention` section shall say how long server logs are kept and what they hold and don't hold (the text under "Delta (MODIFIED: SPEC-011 Legal)"), and that text shall be true of AC-013-1 to AC-013-5, AC-013-13 and AC-013-14.

**Error lines (Q400)**
- **AC-013-13**: No line the API or the checker writes after startup shall contain the `Display` or `Debug` text of an error value (a `sqlx`, `reqwest`, `serde_json`, I/O or OIDC error) or a panic's payload, because those can carry row values, URLs or the text being processed. A failure line shall instead carry a fixed message and an `error_kind` from a closed set: `db_unique_violation`, `db_foreign_key_violation`, `db_check_violation`, `db_other`, `db_unavailable`, `db_pool_timeout`, `http_timeout`, `http_connect`, `http_status`, `decode`, `io`, `panic` and `other`, plus, where there is one, the SQLSTATE `code` or the HTTP `status` as a number. The existing `cause` fields of the moderation and chat lines (Q242, Q332) already follow this rule and stay. Startup lines (before "listening") may keep their current text: they describe configuration, never a request, and AC-013-3 still keeps secrets out of them. Because Rust's default panic hook prints the payload and location to stderr, which reaches the same log group, the API and the checker shall each install a panic hook at startup that replaces the default output. The hook writes nothing to stderr itself. In the API, a panic inside a request handler is left to `catch_panic`'s line (AC-002-19), so it is counted once in `ErrorLines`. Any other panic, in a spawned task such as the moderation worker or a chat reply job (AC-013-2), makes the hook write one `ERROR` line itself, with a fixed message, `error_kind = panic` and the task's name where it has one. The hook tells the two apart by whether the request span (AC-013-1) is current. In the checker, which has no `catch_panic`, it writes one `ERROR` line with a fixed message and `error_kind = panic`.

**Retention (Q659)**
- **AC-013-14**: Every stack shall keep the log lines of all its services (the app, the checker, the sign-in service, the tunnel and the database) for 14 days, after which the cloud deletes them, and shall not copy them anywhere they'd live longer (no export, archive or sink to storage). This keeps the Privacy Policy's "Server logs: 14 days" (AC-013-12) true on whichever cloud serves the site. A stack that can't meet it shall change the Privacy Policy in its own change, before it serves the site.

## Delta (ADDED: SPEC-012 AWS stack)
How the AWS stack meets SPEC-013. Each AC implements one of SPEC-013's, and its tests are the proof for AWS.

- **AC-012-39** (implements AC-013-6 on AWS): The `stack` layer shall create exactly four CloudWatch Logs metric filters, on the `web` service's log group (`/hhd/prod/web`), each publishing to namespace `HHD` with no dimensions:

  | Metric | Pattern | Value |
  |---|---|---|
  | `Http5xx` | `{ $.fields.message = "request" && $.fields.status >= 500 }` | 1 |
  | `ApiHealthUp` | `{ $.target = "hhd_checker" && $.fields.message = "probe" && $.fields.service = "api-health" && $.fields.ok IS TRUE }` | 1 |
  | `ErrorLines` | `{ $.level = "ERROR" }` | 1 |
  | `ChatSettledMicros` | `{ $.fields.message = "chat reply" && $.fields.settled_micros > 0 }` | `$.fields.settled_micros` |

  No filter shall extract a field other than `settled_micros` as a value, and none shall use a field as a dimension. `LogBytes` is AWS's own `AWS/Logs IncomingBytes`, summed over the stack's log groups with metric math, so it needs no filter.
- **AC-012-40** (implements AC-013-7 on AWS): The `stack` layer shall create exactly five CloudWatch alarms, standard resolution, each with the alert topic (AC-012-35) as its alarm action and its OK action, and thresholds from variables with these defaults:

  | Alarm | Metric and statistic | Period × periods | Fires when | Missing data |
  |---|---|---|---|---|
  | `hhd-web-5xx` | `HHD/Http5xx`, Sum | 5 min × 1 | ≥ 3 | not breaching |
  | `hhd-site-down` | `HHD/ApiHealthUp`, Sum | 5 min × 3 | < 1 | **breaching** |
  | `hhd-error-lines` | `HHD/ErrorLines`, Sum | 15 min × 1 | ≥ 5 | not breaching |
  | `hhd-chat-spend` | `HHD/ChatSettledMicros`, Sum | 1 day × 1 | > 500000 ($0.50) | not breaching |
  | `hhd-log-volume` | `AWS/Logs IncomingBytes`, Sum over the stack's log groups (metric math) | 1 day × 1 | > 157286400 (150 MiB) | not breaching |

  Each alarm's description is AC-013-7's fixed sentence, pointing to its section in `infra/aws/README.md` (AC-012-44). They live in `stack`, so they're destroyed by `stop` and recreated by `start`, and a stopped stack sends no alarm.
- **AC-012-41** (implements AC-013-8 on AWS): Across `base` and `stack`, the custom metrics in namespace `HHD` shall number at most 10 and the metrics referenced by all alarms at most 10, with no high-resolution alarm, no CloudWatch dashboard, no anomaly detector, no Contributor Insights rule, no CloudWatch agent, and Container Insights still off (AC-012-34). This keeps the AWS stack's observability inside CloudWatch's always-free tier.
- **AC-012-42** (implements AC-013-9 on AWS): The alert topic's policy shall allow `sns:Publish` from `cloudwatch.amazonaws.com` only when `aws:SourceAccount` is the stack's account and `aws:SourceArn` matches `arn:aws:cloudwatch:us-east-1:<account>:alarm:hhd-*`. The budget statement stays as AC-012-35 has it, and no other principal may publish. The topic's email subscription is the one AC-012-35 creates, so Jon confirms no new subscription.
- **AC-012-43** (implements AC-013-10 on AWS): The `stack` layer shall save AC-013-10's two queries as CloudWatch Logs Insights query definitions, `hhd/request-by-id` and `hhd/recent-errors`, over the stack's log groups.
- **AC-012-44** (implements AC-013-11 on AWS): `infra/aws/README.md` shall have the "When an alarm fires" section AC-013-11 describes, for the five alarms of AC-012-40, with the Logs Insights query to run in each, and these AWS known causes: `hhd-site-down` during a `start` that takes over 15 minutes, and after the budget action (AC-012-36) stopped the instance.

## Delta (MODIFIED: SPEC-012 AWS stack, CHG-030)
- **AC-012-8** (modified): `hhd-tofu`, and `hhd-tofu-boundary` with it, also get: `logs:PutMetricFilter`, `logs:DeleteMetricFilter` and `logs:DescribeMetricFilters` on the `/hhd/prod/*` log groups; `logs:PutQueryDefinition`, `logs:DeleteQueryDefinition` and `logs:DescribeQueryDefinitions` (these support no resource-level scoping); `cloudwatch:PutMetricAlarm`, `cloudwatch:DeleteAlarms`, `cloudwatch:TagResource`, `cloudwatch:UntagResource` and `cloudwatch:ListTagsForResource` on `arn:aws:cloudwatch:us-east-1:<account>:alarm:hhd-*`, and `cloudwatch:DescribeAlarms`; and `sns:SetTopicAttributes` and `sns:GetTopicAttributes` on the alert topic. The builder leaves out any action CHG-030's build already grants. No workload role and no workload-boundary permission changes: the containers already write their logs (AC-012-24).
- **AC-012-34** (modified): the log groups' 14-day retention implements AC-013-14 on AWS, and neither `base` nor `stack` creates a log subscription filter, a log export task or any other copy of the log groups.
- **AC-012-35** (modified): the budget's SNS topic is also the alert channel for AC-012-40 (AC-013-7), and its policy gains AC-012-42's statement. Its name and its one email subscription don't change.

## Delta (MODIFIED: SPEC-002 Accessibility and end-to-end quality)
- **AC-002-19** (modified): the panic line carries the request's `method`, its `route` template (AC-013-1), its `request_id` and `error_kind = panic`, and never the panic's message or the raw path. The `500` response doesn't change.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy says that the server keeps logs for 14 days and what they hold (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-031 and CHG-033 have changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

**Privacy Policy** (`privacy`), `retention`, new bullet after "Sessions: until they end, as described under Cookies.":

"Server logs: 14 days. For each request, they record when it happened, which page or part of the site it was for, whether it worked, and how long it took. The site’s own server logs don’t record your IP address, name, email address, or account ID, or anything you write. Some lines record the number or ID of the item involved, such as a ticket, a reply, a chat message, or a request to download your data. Those IDs name the item, not you, but our database links each item to the account that made it."

If CHG-031's bullet ("Sign-in records … and up to 14 days in our logs.") is already there, this bullet goes after it and both stay: the sign-in service's records are Keycloak's, which this change doesn't touch. In that case the bullet ends with one more sentence, so the two can't be read as contradicting each other: "This doesn’t cover sign-in records, which can include your IP address and are described above." If CHG-031's bullet isn't there yet, CHG-031's build adds that sentence when it adds its own bullet. The "own server logs" scope is deliberate: the app's lines (AC-013-4) hold no IP address; the sign-in service's records do, and are disclosed in their own bullet. cloudflared's error lines (see Accepted, under Security) can name an origin URL, the site's own internal address, which is the "which page or part of the site" the bullet already discloses, not a visitor's.

## Design

The contract (SPEC-013) and how each cloud meets it:

```mermaid
flowchart LR
  subgraph app[Same image on every cloud]
    api[app: one 'request' line per request, x-request-id]
    checker[checker: one 'probe' line per probe, through Cloudflare]
  end
  api -- JSON to stdout --> store[(the stack's log store, 14 days)]
  checker -- JSON to stdout --> store
  store -- 5 signals --> alarms[5 alarms]
  alarms -- "alarm and recovery" --> channel[alert channel shared with the budget]
  channel -- email --> jon[Jon]
```

| Contract (SPEC-013) | AWS (SPEC-012, this change) | GCP (later, its stack change) | Azure (later, its stack change) |
|---|---|---|---|
| Log store, 14 days (AC-013-14) | CloudWatch Logs groups, 14-day retention (AC-012-34) | a Cloud Logging bucket with 14-day retention | a Log Analytics workspace with 14-day table retention |
| Signals (AC-013-6) | metric filters, `AWS/Logs IncomingBytes` (AC-012-39) | log-based metrics | log search queries over the workspace |
| Alarms (AC-013-7) | CloudWatch alarms (AC-012-40) | Cloud Monitoring alerting policies (metric absence for `hhd-site-down`) | Azure Monitor log search alert rules |
| Alert channel (AC-013-9) | the budget's SNS topic (AC-012-42) | the budget's email notification channel | the budget's action group |
| Saved investigations (AC-013-10) | Logs Insights query definitions (AC-012-43) | saved Logs Explorer queries | saved queries in a query pack |
| Runbook (AC-013-11) | `infra/aws/README.md` (AC-012-44) | `infra/gcp/README.md` | `infra/azure/README.md` |

The GCP and Azure columns are a sketch of what their stack changes would use, not part of this change; their specs decide.

- **The request line.** One middleware, outermost, so the `408`, `413`, `404` and panic `500` responses pass through it (it replaces `TraceLayer` in `with_layers`). It reads `MatchedPath` from the request, which axum sets before `Router::layer` middleware runs (`spa` when there is none), creates a `request` span holding only `request_id`, runs the inner service inside it, then writes the line and sets `x-request-id`. Random bits come from `rand`, already a dependency, so no new crate is added. A sample line:

  ```json
  {"timestamp":"2026-12-05T10:00:00.000Z","level":"INFO","fields":{"message":"request","method":"GET","route":"/api/tickets/{number}","status":200,"latency_ms":12,"request_id":"4f1c…"},"target":"hhd_api::observe","span":{"request_id":"4f1c…","name":"request"},"spans":[…]}
  ```

- **Why the contract is the log lines.** Every cloud can count JSON lines on stdout without an agent or SDK, so the app stays identical everywhere (Q14) and a later OpenTelemetry collector (Q102) reads the same lines unchanged. The signals read fields, not text, so each cloud's pattern language can express them.
- **Why route templates, not paths.** A template has bounded cardinality, can't carry a query string, and can't carry text an attacker typed into the URL. A ticket number in a path isn't personal data, but a template still answers "which route is failing".
- **The heartbeat.** The checker probes `/api/health` every 60 seconds **through Cloudflare** (on AWS, `CHECK_BASE_URL=https://aws.humanhelpdesk.com`, AC-012-22; each stack probes its own hostname, Q40). `hhd-site-down` counts successful probes and treats missing data as firing, so it fires when the app, the tunnel, Cloudflare's route to it, the checker or the whole host (including after the budget's kill switch) stops working for 15 minutes. It doesn't fire for a database outage on its own, because `/api/health` doesn't touch the database; that shows up as `5xx` on the `kb-list` probe and as `ERROR` lines.
- **Thresholds.** At this traffic a ratio means little (a single visitor's failing request is 100%), so `hhd-web-5xx` is a count. `hhd-chat-spend` at $0.50 a day is about twice the pace of the $8 a month chat envelope (Q340); the ledger and the provider's key limit still do the capping. `hhd-log-volume` at 150 MiB a day is about 4.4 GiB a month, just under CloudWatch's 5 GB free allowance (Q353). All are configurable; a stack whose free allowance is different may change the default in its own spec.
- **Cost on AWS.** $0 inside the always-free tier: 4 custom metrics, 7 alarm metrics (`hhd-log-volume`'s math reads the 3 log groups), 2 saved queries (free), a few emails a month (1,000 free). Expected extra log volume: the request lines are about 300 bytes each, and the checker alone makes about 5,800 requests a day, so about 1.7 MB a day, or 52 MB a month. Infracost doesn't model the free tier, so its estimate rises by about $1.90 a month ($0.30 × 4 metrics + $0.10 × 7 alarm metrics), still under AC-012-10's $34. No cost on GCP or Azure until those stacks exist.

## Security
`trust-boundary: true`. STRIDE for the logs, the request ID, the alert path and, on AWS, the new permissions. Rows marked **(AWS)** are SPEC-012's; the rest are SPEC-013's and hold on every stack, with AWS's tests named where the proof is per cloud.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | An OIDC code, `state`, session cookie, bearer token or secret reaches the logs through a URI, header or error line | No URI, query string or header is ever logged; `route` is a template; `TraceLayer`'s `uri` span is gone (AC-013-1, AC-013-3) | `ac_013_3_no_secrets_in_logs` (drives the callback with a code and state, a cookie, an `Authorization` header and a failing route, captures every line, and asserts none of the values appears) |
| Information disclosure | A visitor's name, email, subject, IP address or written text sits in logs for 14 days, outside export and deletion | The app logs none of them (AC-013-4); IPs stay with Cloudflare and Keycloak's disclosed sign-in records (CHG-031); the Privacy Policy says what the logs hold (AC-013-12) | `ac_013_4_no_personal_data_in_logs`, `CHG-034 the Privacy Policy says how long server logs are kept` |
| Information disclosure | An error's text (a database constraint message with a row value, a vendor URL, a panic message built from input) carries personal data or written text into the logs | Failure lines carry a fixed message, an `error_kind` from a closed set and a numeric code, never an error's `Display` or `Debug` text or a panic payload. A startup panic hook replaces Rust's default stderr output in the API and the checker, and logs panics outside requests without their payload (AC-013-13, AC-002-19) | `ac_013_13_unique_violation_logs_only_its_kind`, `ac_013_13_panic_payload_is_not_logged`, `ac_013_13_spawned_task_panic_is_logged_once`, `ac_013_13_checker_panic_hook_hides_the_payload`, `ac_013_13_no_error_text_in_log_calls` |
| Information disclosure | Logs outlive what the Privacy Policy promises: a cloud keeps them longer by default, or a stack exports them | 14 days and no copies on every stack (AC-013-14); on AWS, 14-day retention and no subscription filter or export (AC-012-34) | `ac_012_34_log_groups` (extended: retention 14, no subscription filter or export task) |
| Spoofing | A client sends its own `x-request-id` to forge or collide with another request's lines, or to inject text into logs | The client's header is ignored and replaced; IDs are 128 random bits (AC-013-2) | `ac_013_2_client_request_id_is_replaced`, `ac_013_2_request_id_is_32_hex_characters` |
| Tampering | An attacker crafts a path to forge log lines or alarm counts | Paths never reach the line, only templates; the JSON formatter escapes every field; signals match on fields, not text (AC-013-1, AC-013-6) | `ac_013_1_unmatched_paths_log_a_template`, `ac_013_6_log_lines_carry_the_signal_fields` |
| Spoofing | Another account or service sends fake alarms to the alert channel, or uses it to send Jon mail | Only the stack's own `hhd-*` alarms and its budget may send (AC-013-9). **(AWS)** The CloudWatch statement requires this account and `hhd-*` alarm ARNs (AC-012-42) | `ac_012_42_alert_topic_policy` |
| Repudiation | A failure can't be traced from what a visitor saw to what the server did | `x-request-id` on every response, the same ID on every line inside the request, and a saved query to find it (AC-013-2, AC-013-10) | `ac_013_2_request_id_on_every_response`, `ac_013_2_lines_inside_a_request_carry_its_id`, `ac_012_43_saved_queries` |
| Denial of service | The site is down or failing and nobody knows | `hhd-site-down` with missing data firing, `hhd-web-5xx`, `hhd-error-lines`, with alarm and recovery emails (AC-013-7; on AWS AC-012-40) | `ac_012_40_alarms`, `ac_013_5_probe_line_written_when_record_fails` |
| Denial of service | Denial of wallet: a log loop or chat spend runs up the bill, or the monitoring itself costs money | `hhd-log-volume` and `hhd-chat-spend` warn early; observability stays in the free tier (AC-013-7, AC-013-8). **(AWS)** The free-tier bound is a test; the budget and its action still stop the instance (AC-012-41, AC-012-35, AC-012-36) | `ac_012_41_fits_the_free_tier`, `ac_012_40_alarms` |
| Elevation of privilege | **(AWS)** The new `hhd-tofu` permissions let it change alarms or topics outside HHD, or silence the budget | Alarm actions scoped to `hhd-*` ARNs, topic actions to the alert topic, metric filters to `/hhd/prod/*`; boundary and role change together; `hhd-deploy` gets nothing (AC-012-8) | `ac_012_8_tofu_role_boundary` (extended), `ac_012_7_deploy_role_is_narrow` |
| Information disclosure | Alarm emails leak data | Notifications carry the alarm's name, description, signal, threshold and state only, never a log line (AC-013-7) | `ac_012_40_alarms` (asserts each description is fixed text) |

**Accepted:** an alarm email goes to one address, so an outage while Jon is away waits for him (Q105's on-call agent is later). `hhd-site-down` can fire once during a `start` that takes over 15 minutes; its recovery email follows. cloudflared's own error lines may name a failing origin URL; they're kept 14 days like everything else and the app's callback answers only through the tunnel.

## Test plan
- **API** (`apps/api/src/observe/tests.rs`, in `docker build --target api-test`): the real router through `tower::ServiceExt::oneshot`, with a `tracing` subscriber that writes the production JSON format into a buffer, so tests assert on the exact lines every cloud's log store will see. Named `ac_013_<n>_…`.
- **Checker** (`apps/checker/src/main.rs` tests): the probe line's shape, and that it's written when the insert fails.
- **AWS** (`infra/aws/stack/tests/observability.tftest.hcl`, `stack/tests/services.tftest.hcl`, `base/tests/budget.tftest.hcl`, `bootstrap/tests/identity.tftest.hcl`): `tofu test`, plan only, mock providers, as CHG-030 runs them in `infra-checks`. Named `ac_012_<n>_…` after the SPEC-012 AC they prove; together they prove AC-013-6 to AC-013-11 and AC-013-14 on AWS. A GCP or Azure stack adds its own tests for the same ACs.
- **Policy** (`infra/policy/tests/`): the README sections, for every `infra/<cloud>/README.md` that exists, so a new stack can't skip its runbook.
- **Web** (`lib/legal-content.test.ts`): the new retention bullet, scoped to "The site’s own server logs"; and, when CHG-031's sign-in bullet is present, that it comes first and that the server-logs bullet ends with "This doesn’t cover sign-in records, which can include your IP address and are described above."

| AC | Tests |
|---|---|
| AC-013-1 | `ac_013_1_one_line_per_request` (fields and types), `ac_013_1_unmatched_paths_log_a_template` (`/api/nope?x=1` logs `/api/{*rest}`), `ac_013_1_spa_routes_log_spa`, `ac_013_1_timeout_413_405_and_panic_are_logged`, `ac_013_1_no_trace_layer` |
| AC-013-2 | `ac_013_2_request_id_on_every_response`, `ac_013_2_request_id_is_32_hex_characters`, `ac_013_2_client_request_id_is_replaced`, `ac_013_2_lines_inside_a_request_carry_its_id` |
| AC-013-3 | `ac_013_3_no_secrets_in_logs` |
| AC-013-4 | `ac_013_4_no_personal_data_in_logs` (signs in, chooses an account type, files a ticket, replies and chats with a known subject, name, email and text, then asserts that none of them appears in any line, nor the subject's SHA-256 or base64, and that every numeric or ID field on the captured lines is one of the allowed item IDs) |
| AC-013-5 | `ac_013_5_probe_line_shape`, `ac_013_5_probe_line_written_when_record_fails`, `ac_013_5_levels_are_upper_case` |
| AC-013-6 | API: `ac_013_6_log_lines_carry_the_signal_fields` (a `5xx` request line, a probe line, a chat reply line and an `ERROR` line have the fields and types the signals read: `fields.status` and `fields.settled_micros` are numbers, `fields.ok` is a boolean, `level` is `ERROR`); per stack: AWS AC-012-39 |
| AC-013-7 | per stack: AWS AC-012-40 |
| AC-013-8 | per stack: AWS AC-012-41 |
| AC-013-9 | per stack: AWS AC-012-42 |
| AC-013-10 | per stack: AWS AC-012-43 |
| AC-013-11 | `test_ac_013_11_runbook_alarm_sections` (for each `infra/<cloud>/README.md`, one heading per AC-013-7 alarm under "When an alarm fires"); AWS AC-012-44 |
| AC-013-12 | `lib/legal-content.test.ts`: `CHG-034 the Privacy Policy says how long server logs are kept` |
| AC-013-13 | `ac_013_13_unique_violation_logs_only_its_kind` (forces a unique violation whose conflicting value is a known string, and asserts the line has `error_kind = db_unique_violation` and `code = "23505"` and not the string), `ac_013_13_vendor_error_logs_only_its_kind` (a fake vendor that fails with a URL and body holding a known string), `ac_013_13_panic_payload_is_not_logged` (a test route panics with a known string; the test runs the API as a child process and captures its stdout and stderr, not only `tracing` output, and asserts the string appears in neither and that exactly one `error_kind = panic` line is written), `ac_013_13_spawned_task_panic_is_logged_once` (a spawned task panics with a known string: exactly one `ERROR` line with `error_kind = panic`, and the string on neither stream), `ac_013_13_no_error_text_in_log_calls` (scans `apps/api/src` and `apps/checker/src` and fails on any `tracing` call or checker `log` after startup that formats an error value with `%`, `?` or `{}`, outside an allowlist of startup lines); checker: `ac_013_13_record_failure_logs_only_its_kind`, `ac_013_13_checker_panic_hook_hides_the_payload` (a panic with a known string in a child process: one `error_kind = panic` line, and the string on neither stream) |
| AC-013-14 | per stack: AWS AC-012-34 (modified) |
| AC-012-39 | `observability.tftest.hcl`: `ac_012_39_metric_filters` (exactly four, patterns, namespace, no dimensions) |
| AC-012-40 | `observability.tftest.hcl`: `ac_012_40_alarms` (names, metrics, periods, thresholds, missing-data rules, alarm and OK actions, fixed descriptions) |
| AC-012-41 | `observability.tftest.hcl`: `ac_012_41_fits_the_free_tier` (counts `HHD` metrics and alarm metrics across both layers; no dashboard, anomaly detector or Contributor Insights resource) |
| AC-012-42 | `base/tests/budget.tftest.hcl`: `ac_012_42_alert_topic_policy` |
| AC-012-43 | `observability.tftest.hcl`: `ac_012_43_saved_queries` |
| AC-012-44 | `test_ac_013_11_runbook_alarm_sections` (on `infra/aws/README.md`), `test_ac_012_44_aws_known_causes` (the `hhd-site-down` subsection names a slow `start` and the budget action) |
| AC-012-34 | `stack/tests/services.tftest.hcl`: `ac_012_34_log_groups` (extended: retention 14 on every log group; no `aws_cloudwatch_log_subscription_filter` in `base` or `stack`) |
| AC-002-19 | `ac_002_19_panic_logs_route_and_request_id` (replaces the method-and-path assertion), `ac_013_13_panic_payload_is_not_logged` |
| AC-011-5 | `lib/legal-content.test.ts`: `CHG-034 the Privacy Policy says how long server logs are kept` |
| AC-012-8, AC-012-35 | `bootstrap/tests/identity.tftest.hcl`: `ac_012_8_tofu_role_boundary` (extended with the new actions and their scopes), `ac_012_8_boundary_covers_workload_roles` (unchanged, still passes); `base/tests/budget.tftest.hcl`: `ac_012_35_budget_and_alerts` (extended: the topic policy keeps the budget statement) |

## Delta notes
- **New living spec `specs/SPEC-013-observability.md`** from `specs/_template.md`, with `touches: [api, infra]`, `trust-boundary: true`, `decisions: [Q14, Q102, Q103, Q104, Q242, Q353, Q354, Q397, …, Q405, Q658, Q659]`, AC-013-1 to AC-013-14, the Security rows not marked (AWS), and the AC-013 part of the test map. It says at the top that it names no cloud service and that each stack's spec realizes it.
- **`specs/SPEC-012-aws-stack.md`:** AC-012-39 to AC-012-44 in a new "Observability (SPEC-013)" part, the modified AC-012-8, AC-012-34 and AC-012-35, the (AWS) Security rows, `Q658` to `Q660` in `decisions`, and their test map rows.
- **New:** `apps/api/src/observe.rs` and `observe/tests.rs`, `infra/aws/stack/observability.tf`, `infra/aws/stack/tests/observability.tftest.hcl`. **Changed:** `apps/api/src/main.rs` (`with_layers`), `apps/checker/src/main.rs`, any log call that fails AC-013-4 or AC-013-13 (every `error = %e` after startup becomes an `error_kind`, through one small `observe::error_kind` mapping for `sqlx` and `reqwest` errors), `catch_panic` in `main.rs` (AC-002-19), `specs/SPEC-002-quality.md` (AC-002-19's wording), `apps/api/Cargo.toml` (drop the `trace` feature of `tower-http` if nothing else uses it), `lib/legal-content.ts`, the bootstrap's role and boundary, the base topic policy, `infra/aws/README.md`, `infra/aws/infracost-usage.yml`, `stack/tests/services.tftest.hcl`.
- **Gated:** `infra/aws/` (Q77). The build PR gets `needs-human`; Jon merges it and then re-applies the bootstrap by hand ("Needs Jon").
- **`docs/architecture.md`:** a short "Logs and alarms" part of "Running in AWS", and one line under the cloud-agnostic principle that observability is a contract each stack meets (SPEC-013). **`docs/features.md`:** CHG-034 moves to Shipped. **`docs/build-journal.md`:** the milestone. **Decision log:** Q102's Research Backlog row says CHG-034 shipped the cloud-neutral contract and its AWS realization.

## What this leaves out (Q405)
The GCP and Azure realizations of SPEC-013: each comes with its stack's change, which adds its own ACs to its stack spec and its own tests, as SPEC-012's AC-012-39 to AC-012-44 do here. Also left out: Q102's cloud-neutral OpenTelemetry backend and a collector; traces and spans exported anywhere; Q103's SLOs, error budgets and burn-rate alerts; Q105's on-call agent; dashboards; host metrics such as memory and disk (on AWS they need the CloudWatch agent and paid custom metrics); Keycloak's metrics endpoint; a Route 53 or other external health check (Q403); browser error reporting; ledger reconciliation against OpenRouter (Q340); an alarm on moderation spend (`hhd-chat-spend` counts only the `chat reply` lines' settled cost, so it isn't total LLM spend; moderation's $1 envelope, Q329, is capped by its ledger, and the budget covers the rest); paging by SMS, Slack or phone; and log export or retention longer than 14 days (AC-013-14 rules both out until the Privacy Policy changes). Each is its own change.

## Needs Jon
Building and testing need nothing from Jon except approving this spec (Q73: it touches IaC) and later merging the build PR (gated, Q77). **Running it** needs one step:

1. **Approve this spec** (merge this PR) and later the build PR.
2. **Re-apply the bootstrap** once, after the build PR merges and before the next `apply-base` or `start`, because `hhd-tofu`'s policy and boundary change (AC-012-8): as `hhd-prod` admin, `cd infra/aws/bootstrap && tofu init && tofu plan`, check that the plan changes only `hhd-tofu`'s policy and `hhd-tofu-boundary`, then `tofu apply`. About 2 minutes, no cost. The README repeats this.

Nothing else: the alarms email the address Jon already confirmed for the budget (AC-012-35). Q397 to Q405 and Q658 to Q660 are logged 🟡 for you to override, in particular Q398 (CloudWatch now on AWS, the OpenTelemetry backend later), Q402 (five alarms, email only), Q658 (the cloud-neutral contract) and Q659 (14 days on every stack).
