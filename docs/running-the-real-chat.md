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
