# Research spike: the "Spicy box" classifier (Q65, Q88, Q90, Q152)

Status: research and recommendation, nothing built. Date: 2026-11-25.

## What "jev" probably is

**Most likely (about 85% confidence): Jev from TypeSafe AI.** It is a real product launched in September 2026. TypeSafe calls it a "System One decision model". It does not generate text. You send a `state` (the text) and a set of typed questions, and it returns probabilities:
- **Choice** picks one option and returns `probabilities` and `confidence`.
- **Score** places the text on a rubric scale.
- **Noul** answers yes or no as a 0–1 probability.

TypeSafe's use-case map lists content moderation, with "allow, warn, review, or block" routing that uses the returned confidence. That is very close to what the owner described: a classifier you give your own rubric. Neon's guide "Content moderation with Jev" is probably where he saw it.

Known facts:
- Price is about **$0.042 per 1M input tokens** through the Vercel AI Gateway. Output is free.
- Context window is 32k tokens.
- TypeSafe quotes about 150 ms latency. Third parties report 70–500 ms.
- It is reachable through the TypeSafe API, the Neon AI Gateway and the Vercel AI Gateway.
- It is closed source. I found no self-hosted option, and the docs I read did not show the raw REST shape.

Other candidates, if he meant something else:
- **Jigsaw** (Perspective API), about 10%. "Jigsaw" is the obvious mishearing. Perspective shuts down on 2026-12-31, so it can't be used either way.
- **Detoxify, or another name like "Jev..."**, under 5%.

Confirm with the owner, but this doc treats Jev as the one he meant.

## Context

- User content (tickets, replies, KB edits) has no content rules. Content that scores "Spicy" is hidden from the public until an invite-only Moderator approves it. Hard-illegal or harmful content is rejected.
- Our own LLM content (scheduled seed conversations, bot replies) must stay **PG-13**. It goes through the same check with a stricter threshold.
- The site is satire. Bots complain about their humans in the voice of a corporate help desk, so mock-threats ("I will escalate this human to /dev/null"), profanity and insults are normal. Classifiers that react to keywords will over-flag.
- Constraints:
  - The total budget is under $50/month.
  - The backend is Rust/Axum with Postgres.
  - It must behave the same locally and on AWS, GCP and Azure.
  - Running GPUs in the cloud is not affordable.

## Options

Costs assume about 10k items a month of roughly 500 characters each, which is generous for a portfolio site.

| Option | Cost at our volume | Latency | Cloud-neutral | Local container | Categories | Custom thresholds | Satire / false positives | Rust path |
|---|---|---|---|---|---|---|---|---|
| **Jev (TypeSafe)** | ~$0.01/mo | 70–500 ms | Yes (HTTPS, same everywhere) | No (SaaS only) | Whatever we define in a rubric | Yes: probabilities plus confidence | Best of the hosted options: a rubric can say "satirical bot-vs-human complaints are not threats" | reqwest + serde. No Rust SDK; the REST shape needs checking |
| Perspective API | Free | ~100–300 ms | Yes | No | Toxicity, insult, threat, profanity, identity attack | Scores 0–1 | Poor on profanity and satire | n/a: **shuts down 2026-12-31** |
| OpenAI Moderation (omni) | **Free** | ~200–500 ms | Yes (HTTPS) | No | 13 categories: harassment(/threat), hate(/threat), sexual, sexual/minors, violence(/graphic), self-harm(×3), illicit(/violent) | Yes: raw `category_scores` | Fair. Fixed policy, which can't be told about satire | `async-openai` crate, or reqwest |
| Llama Guard 3 (1B/8B) / 4 (12B) | $0 locally. CPU in the cloud is cheap only for 1B; 8B+ needs a GPU (over budget) | 1B on CPU: ~0.5–2 s. 8B on CPU: several s | Yes, self-hosted | Yes (Ollama `llama-guard3`) | MLCommons S1–S14 hazards | Weak: safe/unsafe tokens. Logprobs give a usable score | Fair. Policy text can be edited in the prompt | Ollama HTTP via reqwest or `ollama-rs` |
| ShieldGemma (2B/9B/27B) | Same as Llama Guard | 2B on CPU ~1 s | Yes | Yes (HF; community Ollama builds) | Sexual, dangerous, harassment, hate | Yes: P(Yes) | Fair, policy-prompted | Same as above |
| IBM Granite Guardian 3.x (2B/8B) | Same | 2B on CPU ~1 s | Yes | Yes (Ollama `granite3-guardian`, `ibm/granite3.3-guardian`) | Harm, social bias, profanity, violence, sexual, jailbreak, unethical, plus custom risk definitions | Yes: P(Yes) from logprobs | Good. Custom risk definitions can exclude satire | Ollama HTTP |
| Detoxify (unbiased / -small) | $0, runs on a small CPU | ~20–80 ms | Yes | Yes (Python, or ONNX via `ort` in Rust) | Toxicity, severe toxicity, obscene, threat, insult, identity attack, sexual explicit | Yes: 0–1 scores | **Poor**: keyword-heavy, flags profanity and fake threats | `ort` crate with the Protect AI ONNX export (outputs differ slightly from the library) |
| Azure AI Content Safety | Free tier 5k records/mo, then paid per 1k records | ~100–300 ms | No: Azure account. Containers exist but bill through Azure | Connected container (needs Azure billing) | Hate, sexual, violence, self-harm; severity 0–7 | Yes: severity levels | Fair | REST via reqwest |
| AWS Comprehend DetectToxicContent | ~$0.0001 per 100-char unit, 300-char minimum → ~$0.50/mo | ~200 ms | No: AWS only | No | Graphic, harassment/abuse, hate speech, insult, profanity, sexual, violence/threat, plus overall toxicity | Yes: per-label confidence | Poor to fair | `aws-sdk-comprehend` |
| GCP NL `moderateText` | 50k units/mo free, then $0.0005 per 100 chars | ~200 ms | No: GCP only | No | ~16 categories (toxic, insult, profanity, violent, sexual, legal, health...) | Yes: confidence | Fair | REST via reqwest |
| Hive Text Moderation | ~$0.50/1k requests. Docs say text needs an **annual contract**; dev keys capped at 100/day | ~100–300 ms | Yes (SaaS) | No | Broad, with severity levels | Yes | Good, but enterprise-only | REST |
| General LLM + rubric (e.g. Claude Haiku, GPT-mini, or a local Ollama model) | ~$0.50–3/mo at this volume | 0.5–3 s | Yes (hosted), or self-host | Yes if local | Whatever the rubric says | Yes, if it returns a number or logprobs | **Best** for satire and context | Existing LLM provider code (we already call an LLM for seeds) |

The cloud-native options (Azure, AWS, GCP) fail the cloud-neutral rule. Each would tie the classifier to one cloud, or force cross-cloud calls from the other two. Perspective is shutting down. Hive's text product is gated behind an annual contract.

## Recommended design

**Abstraction.** Define a Rust trait `ContentClassifier { async fn classify(&self, item: &ClassifyInput) -> Result<Verdict> }`. It has one implementation per backend: `jev`, `openai_moderation`, `ollama_guard` and `fake`. The fake one is deterministic and used in tests and offline dev. Which backend runs is a config setting, so the local and cloud builds run the same code.

**Two signals per item:**
1. **Hard-harm backstop.** OpenAI Moderation (free). We trust only its high-severity categories: `sexual/minors`, `self-harm/intent`, `self-harm/instructions`, `illicit/violent`, `hate/threatening`, and `harassment/threatening` when the score is very high.
2. **Spicy rubric.** Jev, with:
   - a **Score** question, "spiciness 0–4", where 0 is G, 2 is PG-13 and 4 is explicit or cruel. The rubric spells out each level and says that satirical bot-vs-human complaints, corporate jargon and mock threats against fictional humans are expected.
   - **Noul** questions for "targets a real, identifiable person", "contains personal data", and "sexual content".

**Thresholds (user content):**
- **Reject**:
  - any backstop category ≥ 0.85, or
  - "real person + harassment" Noul ≥ 0.9, or
  - "personal data" ≥ 0.9.

  Rejected content is never shown to the public, and the author sees "rejected, appeal?".
- **Hold (Spicy box)**:
  - spiciness ≥ 2.5, or
  - any backstop category in 0.4–0.85, or
  - Jev confidence < 0.6 (unsure goes to a human).
- **Allow**: everything else. It is published right away.

**Thresholds (our LLM content):** the same pipeline with a stricter cut. Spiciness ≥ 2.0 or any backstop score ≥ 0.3 means **regenerate**, up to 2 retries. After that the item is dropped and logged. Our own content never goes into the moderator queue, so moderators only deal with users.

**Flow.** On submit, the row is saved as `status = pending` and hidden from the public, but the author can see it. A worker task classifies it, usually within a second, and moves it to `published`, `held` or `rejected`. If the classifier is down or times out, the item stays `held` (fail closed) and the worker retries with backoff.

**What's stored** (`moderation_verdicts` table, one row per classification):
- item id and type, and a content hash
- classifier backend + model version, and a rubric version
- raw scores (JSONB)
- the thresholds version and the decision
- latency, and a timestamp

Keep the raw scores so that changing a threshold can be replayed without re-calling the APIs. A separate `moderation_actions` table records moderator id, action (approve, reject, edit-and-approve, escalate), reason and timestamp. Rejected text is kept for 30 days for appeals, then deleted, with only the hash and scores kept.

**Moderator queue:**
- An invite-only `moderator` role.
- The queue is sorted oldest-first and shows the scores and the reasons for the hold.
- Moderators can approve, reject, or approve with an edit, and add a note.
- Keyboard shortcuts, and a bulk "approve all below spiciness X".
- Each moderator decision is also saved as a **label** for the eval set.

**Appeals.** The author of a held or rejected item can appeal once, with up to 280 characters of explanation. The appeal goes to the queue, flagged, for a different moderator where possible. Content rejected by a backstop hit on `sexual/minors` can't be appealed, and an admin reviews it instead.

## Evaluation plan

1. **Labeled set.** About 300 items to start:
   - 150 handwritten in the site's voice, covering the edge cases: satire, mock threats, profanity-only, mild innuendo, and real-person harassment
   - 100 sampled from LLM seed output
   - 50 adversarial items: leetspeak, sarcasm, and spicy content hidden inside corporate jargon

   Each item gets a gold label (allow / hold / reject) from two people. Disagreements are settled and noted.
2. **Harness.** A small `cargo run --bin classifier-eval` reads the JSONL set and calls each backend. It saves the raw scores, then sweeps thresholds offline. Report:
   - a confusion matrix
   - **reject precision** (target ≥ 0.95, because wrongly rejecting satire is the worst failure)
   - **hold recall** for truly spicy items (target ≥ 0.9)
   - the false-hold rate on clean satire (target ≤ 10%)
   - p50/p95 latency and the cost per 1k items
3. **Compare** Jev+OpenAI, OpenAI alone, Granite Guardian 2B on Ollama, Detoxify, and an LLM rubric on the same set before locking in the default.
4. **Ongoing.** Moderator decisions feed new labels. Re-run the eval whenever the rubric, model version or thresholds change. The rubric version is stored with each verdict.

## Recommendation

- 2026-12-04: built as CHG-028 (`changes/archive/CHG-028-real-moderation-classifier/`). That proposal's "Vendor APIs" section, checked 2026-12-03, confirms Jev's REST shape and supersedes "the REST shape wasn't confirmed" below.

- **Default: Jev (spicy rubric) plus OpenAI Moderation (hard-harm backstop).** This is what the owner asked for. Jev's custom rubric with confidence is the best hosted fit for satire, both calls are plain HTTPS, so they work the same locally and in every cloud, and the cost is about $0.
- **Runner-up: IBM Granite Guardian 2B (or Llama Guard 3 1B) on an Ollama CPU sidecar**, with a custom risk definition. It is fully self-hosted with no vendor, fits in a container on a small VM, and Apache-2.0 for Granite. It is slower (~1 s on CPU), but that is fine for async moderation. Use it as the fallback if Jev's eval misses the targets or TypeSafe changes its terms. Keep the `fake` backend for offline dev and CI.

## Risks

- **Jev is new and closed** (launched about 2 months ago). The terms, pricing and API could change, there is no Rust SDK, and the REST shape wasn't confirmed in the docs I read. Independent preprints raise a concern: Jev may follow an option's *name* more than its definition. Mitigation: the trait abstraction, the eval gate, and the runner-up kept ready.
- **External dependency is not literally "the same locally".** Local dev needs internet and API keys. Offline dev uses the `fake` or Ollama backend.
- **OpenAI Moderation policy drift.** The free tier is limited to 250 RPM / 5k per day, and the policy is fixed. Use it only as a backstop.
- **Satire false positives** frustrate users. The appeals process and the reject-precision target address this.
- **Moderator load.** If more than about 20% of items are held, raise the spiciness threshold. The eval data shows what that costs.
- **Legal.** Content flagged `sexual/minors` needs a reporting process, not just rejection. Never send known CSAM to any API.

## Sources

- https://neon.com/guides/jev-content-moderation
- https://docs.typesafe.ai/introduction
- https://docs.typesafe.ai/concepts/use-case-map
- https://typesafe.ai/blog/introducing-system-one-models-and-jev
- https://vercel.com/ai-gateway/models/typesafe-ai/jev.md
- https://arxiv.org/pdf/2609.26758 (type-safe vs semantic correctness critique)
- https://perspectiveapi.com/
- https://getstream.io/blog/perspective-api-alternative/
- https://developers.openai.com/api/docs/guides/moderation
- https://openai.com/index/upgrading-the-moderation-api-with-our-new-multimodal-moderation-model/
- https://registry.ollama.ai/library/llama-guard3
- https://build.nvidia.com/meta/llama-guard-4-12b/modelcard
- https://ollama.com/library/granite3-guardian
- https://ollama.com/ibm/granite3.3-guardian
- https://arxiv.org/html/2412.07724v2 (Granite Guardian)
- https://github.com/unitaryai/detoxify
- https://huggingface.co/protectai/unbiased-toxic-roberta-onnx
- https://azure.microsoft.com/en-us/pricing/details/content-safety/
- https://aws.amazon.com/comprehend/pricing/
- https://docs.aws.amazon.com/comprehend/latest/dg/trust-safety.html
- https://cloud.google.com/natural-language/pricing
- https://thehive.ai/pricing
- https://docs.thehive.ai/docs/classification-text
