# Running the real classifier (`jev`)

CHG-028's `jev` backend sends ticket, reply and KB text to OpenAI's Moderation API and TypeSafe's Jev. Compose and CI run `fake`; nothing below is needed to build or test.

## Locally

Export both keys in your shell (or put them in a Git-ignored `.env`), never on the command line:

```bash
export TYPESAFE_API_KEY=…            # from https://console.typesafe.ai/keys
export OPENAI_MODERATION_API_KEY=…   # an OpenAI project key with no payment method (Q328)
MODERATION_BACKEND=jev docker compose up --build
```

Startup fails, naming the missing variable, if either key is empty. A clean verdict publishes a ticket or reply and makes it public at once.

## The live smoke test and eval (AC-009-69, AC-009-70)

Both skip unless `HHD_LIVE_CLASSIFIER=1` and both keys are set. Pass the keys by name so their values stay out of your shell history:

```bash
docker build --target api-test -t hhd-api-test .
docker run --rm --network host -e DATABASE_URL=postgres://hhd:hhd-local-only@127.0.0.1:5433/hhd \
  -e HHD_LIVE_CLASSIFIER=1 -e TYPESAFE_API_KEY -e OPENAI_MODERATION_API_KEY \
  hhd-api-test cargo test ac_009_69 -- --nocapture
# and the eval: replace ac_009_69 with ac_009_70_live_eval
```

Paste the eval's output into `docs/research/spicy-classifier-eval.md` with the date and both models. The eval asserts nothing; thresholds change only in a later change.
