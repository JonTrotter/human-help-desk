# Research spike: LLM provider, switching layer and spend cap

Decisions: Q48 (LLM access), Q49 (LLM spending cap), Q151 (scheduled seed generation). Researched 2026-11-25. Prices change often, so check them again before go-live.

## Context

The LLM is used in four places. All of them require sign-in (Q50).

| Use | Shape | Latency need |
|---|---|---|
| (a) Help desk replies and the chat bubble | SSE streaming, multi-turn | Low (first token in under 1 s) |
| (b) Suggested fixes while typing | Short and debounced, JSON out | Low |
| (c) Scheduled seed-conversation generator | Batch-like, JSON out, then style and Spicy checks | None |
| (d) Moderation help for the Spicy box | Classify, JSON out | Medium |

Requirements:
- Models must be easy to swap.
- Cheap open models are preferred.
- The provider must allow PG-13 satire.
- There must be a hard monthly LLM cap of $10 to $20, inside a total budget of $50 a month.
- The backend is Rust/Axum, and local dev must work fully offline.

## Options compared

Prices are USD per 1M tokens, input / output.

| Option | Example low-cost model | OpenAI-compatible | Streaming / structured output | Provider-side hard cap | Data and training | Rust |
|---|---|---|---|---|---|---|
| **OpenRouter** | gpt-oss-120b from $0.03/$0.15 (cheapest host); Claude, GPT and others also available | Yes | Yes / `response_format` (varies by host) | **Yes.** Prepaid credits, plus a per-key credit limit that resets monthly, plus guardrail budgets | No prompt logging by default; a ZDR-only routing option | Any OpenAI-compatible client |
| Together AI | gpt-oss-120b $0.15/$0.60; gpt-oss-20b $0.05/$0.20 | Yes | Yes / JSON mode | Prepaid; access stops at a $0 balance (no separate cap setting found) | No training without opt-in; ZDR toggle | OpenAI-compatible |
| Groq | gpt-oss-120b $0.15/$0.60; gpt-oss-20b $0.075/$0.30 | Yes | Yes / JSON schema; very fast | **Yes.** Org monthly spend limit (tracking lags 10 to 15 min) | ZDR available; no training per the services agreement | OpenAI-compatible |
| Fireworks | gpt-oss-120b $0.15/$0.60 (batch 50% off) | Yes | Yes / JSON schema | **Yes.** Monthly spending limit pauses the API; email at 80% | ZDR by default for open models | OpenAI-compatible |
| Anthropic API (direct) | Claude Haiku 5.5 $0.10/$0.50; Sonnet 5.5 $2/$10 | OpenAI SDK compatibility layer; native Messages API recommended | Yes / tools and JSON | Console org and workspace spend limits | API data deleted within 30 days; ZDR workspaces | No official SDK; community crates or raw `reqwest` |
| OpenAI API (direct) | GPT-5 nano $0.05/$0.40; GPT-5 mini $0.25/$2.00 | Native | Yes / strict JSON schema | Hard project limit (429). The docs say it exists; 2026 forum posts report alert-only behaviour, so verify it | No training on API data by default | `async-openai` |
| Ollama (local only) | gpt-oss:20b, qwen3, llama3.2 (free; uses your own hardware) | Yes (`/v1`) | Yes / JSON schema `format` | n/a | Local | OpenAI-compatible |

**Content policy.** None of these providers bans non-sexual, non-hateful satire in its usage policy. OpenRouter passes through the policy of whichever host serves the request. Some hosts, such as OpenAI-hosted models, add their own moderation. Pinning the host avoids surprise refusals.

### Switching layer

| Approach | Pros | Cons | Verdict |
|---|---|---|---|
| OpenAI-compatible client alone (`async-openai` with a custom `api_base`) | Little code; covers OpenRouter, Groq, Together, Fireworks and Ollama | Vendor types leak into domain code; hard to mock cleanly | Use inside the adapter only |
| LiteLLM proxy container | Many providers; virtual keys; budgets | Extra Python service to patch and secure. Its budgets need Postgres. The docs suggest about 4 GiB per worker. Adds cloud cost on a $50 budget, and largely duplicates OpenRouter | Reject |
| **Custom thin trait in Rust** | Domain-owned interface; mock is trivial; budgets enforced in one place | About 300 to 500 lines of code | **Adopt** |

Design:
- Define a `trait LlmProvider { async fn complete(&self, req) -> Result<Completion>; fn stream(&self, req) -> BoxStream<Result<Delta>>; }`.
- Build two implementations:
  - `OpenAiCompatProvider`, using `reqwest` plus SSE parsing, or `async-openai`.
  - `MockProvider`.
- A `ModelRegistry` loaded from config maps each use case (`chat`, `suggest`, `seedgen`, `moderate`) to `{provider, model, price_in, price_out, max_tokens}`.
- Switching models means changing config, and the eval suite (Q109) has to pass first.

## Cost estimates

All estimates assume the default model, gpt-oss-120b on OpenRouter, budgeted conservatively at **$0.10/$0.50**. Haiku 5.5 is the same price.

| Call | Tokens in / out | Cost per call |
|---|---|---|
| (a) Chat or ticket reply | 2,500 / 300 | $0.0004 |
| (b) Suggested fix | 800 / 150 | $0.00016 |
| (d) Moderation check | 600 / 50 | $0.00009 |
| (c) One seed conversation (generate 1,500/1,200 + style and Spicy pass 1,500/100) | 3,000 / 1,300 | **$0.001** |

**Scheduled generator.** Each run produces 5 conversations, which costs about $0.005. At 4 runs a day:

| Model | Monthly cost |
|---|---|
| Default ($0.10/$0.50) | ~$0.60 |
| Sonnet 5.5 ($2/$10) | ~$11.40 |

The generator is cheap on the default model, but a premium model would use up most of the cap.

**Live traffic.** At 100 replies and 200 suggestions a day, live use costs about $2.20 a month.

**Realistic total.** The total is **$3 to $5 a month**, so a $15 cap leaves about 3x headroom for traffic spikes or abuse.

## Spend-cap design

The cap is enforced in four layers, from the outside in.

**1. Provider hard stop (backstop).**
- Load **$15 in OpenRouter prepaid credits** and turn **auto top-up off**. The credit balance is the absolute ceiling. Note the 5.5% fee (minimum $0.80) on each credit purchase.
- Give each use case its own API key, each with a credit limit and `limit_reset: monthly`:

| Key | Monthly limit |
|---|---|
| chat | $8 |
| suggest | $3 |
| seedgen | $2 |
| moderate | $2 |

- A runaway generator then can't starve chat.
- If Groq is used as the fallback, set its org monthly spend limit as well.

**2. App-side ledger (primary control).**
- Keep a Postgres `llm_usage` table with: user, use case, model, tokens in and out, cost in micro-dollars, and timestamp.
- Record actual cost from the response `usage` field. OpenRouter can return the cost directly.
- Before each call, **reserve** the worst-case cost (`input_tokens × price_in + max_tokens × price_out`) atomically against three budgets:
  - the global daily budget (monthly cap ÷ 30, about $0.50 a day);
  - the use-case monthly envelope;
  - the per-user daily budget ($0.03, about 75 replies).
- After the call, settle the actual cost.
- When a budget is exhausted, return a **canned, on-brand degraded reply** ("Your ticket has been escalated to the Budget Committee. Estimated response: next fiscal year."). The site keeps working, and no error page appears.

**3. Rate limits** (`tower-governor` or a Postgres or Redis token bucket):

| Surface | Limit |
|---|---|
| Chat | 6 requests a minute per user; 1 concurrent SSE stream per user |
| Suggestions | 800 ms debounce in the client; 10 a minute on the server |
| Seed generator | Runs once per scheduled slot, behind a single-flight lock |

- Every call also carries a hard `max_tokens` and a timeout.

**4. Observability.**
- Emit metrics `llm_cost_usd_total{use_case,model}`.
- Alert at 50%, 80% and 100% of the daily and monthly budgets.
- Add a burn-rate SLO alert (Q103).
- Poll `GET /api/v1/key` each day and reconcile against the ledger.

## Local dev story

- **The default is `LLM_PROVIDER=mock`** in Docker Compose and CI. It needs no network and no key.
  - `MockProvider` streams deterministic canned satire with realistic chunk delays.
  - It can simulate 429s, timeouts, malformed JSON and budget exhaustion, so the degraded paths get tested.
- **Optional real model.** Run `docker compose --profile ollama up`, then set `LLM_PROVIDER=openai_compat` and `LLM_BASE_URL=http://ollama:11434/v1`.
  - Model: `gpt-oss:20b` (about 16 GB RAM) or `llama3.2:3b` for smaller laptops.
  - It uses the same adapter code path as production.
- **Keys.** Real provider keys are never needed locally. Ledger and rate-limit logic runs against the mock with fake prices.

## Recommendation

- 2026-12-04: built as CHG-029 (`changes/archive/CHG-029-real-chat-llm-backend/`). Its "Vendor APIs" section supersedes the prices and OpenRouter details here: usage is now always included in a stream, and reasoning tokens count as output and against `max_tokens`.

**Default: OpenRouter, behind a custom Rust `LlmProvider` trait.**
- Initial models: `openai/gpt-oss-120b` for chat, suggestions and moderation, and `anthropic/claude-haiku-5.5` as an alternate for seed generation.
- Swap both by config after the eval suite passes.
- For predictable structured output, pin hosts with `provider.order`, set `require_parameters: true`, and enable ZDR-only routing.
- Cap: $15 a month in prepaid credits with no auto top-up, per-key monthly limits, and the app ledger.

Why OpenRouter: it has the widest model choice behind one OpenAI-compatible key, open and frontier models in one place, the best native spend controls (prepaid plus per-key monthly limits), and no prompt logging by default.

**Runner-up: Groq direct**, using the same adapter with a different base URL and key.
- It is the fastest for streamed chat, has a true org-wide monthly spend limit, and offers ZDR.
- The model catalogue is smaller.
- Keep it as a ready, configured fallback provider.

Rejected:
- **LiteLLM**: operational cost with no gain over OpenRouter.
- **OpenAI or Anthropic direct as the primary**: locks the app to one model family.

## Risks

| Risk | Mitigation |
|---|---|
| Price and model churn; model IDs get deprecated | Prices and models live in the config registry; the eval gate runs on every swap; a monthly check of the pricing pages |
| Quality and structured-output support vary between OpenRouter hosts | Pin hosts; `require_parameters`; validate JSON with serde and retry once; fall back to a canned reply |
| OpenRouter outage or single point of failure | Groq fallback via the same trait; circuit breaker |
| Provider spend tracking lags (Groq 10 to 15 min) | The app ledger reserves before each call, so provider caps are only the backstop |
| OpenAI hard-limit behaviour is reported inconsistently | Not chosen as the primary |
| Credit fees (5.5%) and no refunds after 24 h | Buy small top-ups |
| User text sent to third parties | ZDR-only routing; privacy notice; no PII in prompts |
| Prompt injection or jailbreaks producing off-brand content | OWASP LLM Top 10 controls; output passes the Spicy and style checks before it is published (Q151) |
| Estimates assume about 3k tokens per call; newer tokenizers can count about 30% more tokens | 3x headroom inside the cap |

## Sources

- https://openrouter.ai/docs/faq
- https://openrouter.ai/pricing
- https://openrouter.ai/docs/api/reference/limits
- https://openrouter.ai/docs/client-sdks/python/operations/updatekeyslimitreset
- https://openrouter.ai/openai/gpt-oss-120b
- https://www.together.ai/pricing-capacity
- https://docs.together.ai/docs/privacy-and-security
- https://docs.together.ai/docs/zero-data-retention
- https://groq.com/pricing
- https://console.groq.com/docs/spend-limits
- https://console.groq.com/docs/your-data
- https://www.morphllm.com/groq-pricing
- https://fireworks.ai/pricing
- https://docs.fireworks.ai/guides/quotas_usage/account-quotas
- https://docs.fireworks.ai/guides/security_compliance/data_handling
- https://platform.claude.com/docs/en/about-claude/pricing
- https://platform.claude.com/docs/en/manage-claude/workspaces.md
- https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-personal-data
- https://openai.com/api/pricing/
- https://developers.openai.com/api/docs/guides/spend-limits
- https://community.openai.com/t/i-want-to-prevent-openai-from-charging-more-than-a-fixed-amount/1360597
- https://docs.rs/crate/async-openai/latest
- https://docs.litellm.ai/docs/proxy/users
- https://docs.litellm.ai/docs/proxy/prod
