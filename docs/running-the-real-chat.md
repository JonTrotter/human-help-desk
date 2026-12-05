# Running the real chat backend (CHG-029)

CI and `docker compose up` use `LLM_BACKEND=fake`. To run the real backend you need two keys in your shell or a Git-ignored `.env`, never on the command line: `OPENROUTER_API_KEY` and `OPENAI_MODERATION_API_KEY` (CHG-028's).

```bash
export OPENROUTER_API_KEY=...            # typed or pasted into your shell, never committed
export OPENAI_MODERATION_API_KEY=...
LLM_BACKEND=openrouter docker compose up --build
```

Startup stops with an error naming any missing variable.

## Live smoke test and eval (AC-010-41, AC-010-42)

Both are skipped unless `HHD_LIVE_LLM=1` and both keys are set. Keys are passed by name, so their values stay out of your shell history:

```bash
docker build --target api-test -t hhd-api-test .
docker run --rm --network host -e DATABASE_URL=postgres://hhd:...@localhost:5433/hhd -e HHD_LIVE_LLM=1 \
  -e OPENROUTER_API_KEY -e OPENAI_MODERATION_API_KEY hhd-api-test cargo test ac_010_41 -- --nocapture
docker run --rm --network host -e DATABASE_URL=postgres://hhd:...@localhost:5433/hhd -e HHD_LIVE_LLM=1 \
  -e OPENROUTER_API_KEY -e OPENAI_MODERATION_API_KEY hhd-api-test cargo test ac_010_42_live_eval -- --nocapture
```

The eval costs about 2 cents a run. Paste its output into `docs/research/chat-eval.md` with the date, model and hosts.

## OpenRouter account settings (Jon)

1. Settings → Privacy: turn on ZDR enforcement for all models, and leave input and output logging and "Use data to improve the product" off.
2. Credits: buy $10 (charged $10.80 with the fee). Leave auto top-up off.
3. Keys: create `hhd-chat` with an $8 credit limit that resets monthly. In the cloud, paste it into the stack's secret-store slot.

## Seed generator (CHG-035)

`SEED_GENERATOR=on` starts the scheduled seed generator. It needs `LLM_BACKEND` (it uses the chat model entry) and refuses to start without it. It runs at most once per 6-hour UTC slot, spends from the `seed` envelope ($1 a month, `config/llm.json`), and pauses while 3 or more generated items are pending or held. Generated tickets are public only after a real classifier's `publish` or a Moderator's approval; with `MODERATION_BACKEND=fake` they stay staff-only.

- Locally: `SEED_GENERATOR=on docker compose up --build` uses the `fake` backend's fixed conversations. The first check is 30 seconds after startup; look for the `seed run` log line.
- Before turning it on in a deployed stack, run the live check with your key: `HHD_LIVE_LLM=1 OPENROUTER_API_KEY=… cargo test ac_006_69_live_smoke -- --nocapture`. It prints each run's outcome and never fails.


## Suggested fixes (CHG-036)

Suggested fixes on Submit a Ticket use the same `LLM_BACKEND` and the same two keys as chat; there's nothing new to set. They send only the ticket type and the trimmed summary, screened by OpenAI first, and spend from the `suggest` envelope in `config/llm.json` ($2 a month, a thirtieth of it a day), the global daily budget and the cap. Each account gets one request every 3 seconds and 40 a UTC day.

Before turning `openrouter` on in a deployed stack, run the opt-in live check from `apps/api` with your keys. It sends 4 fixed summaries, one of them a prompt injection, and prints each status, cause and rule. It never fails CI:

```bash
HHD_LIVE_LLM=1 OPENROUTER_API_KEY=… OPENAI_MODERATION_API_KEY=… cargo test ac_006_84_live_smoke -- --nocapture
```

Each request writes one `ticket suggestions` log line with its status, cause, rule, usage id, tokens and cost, and no text.
