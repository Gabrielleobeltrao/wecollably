# Hub conversation evaluation set

## AI Evaluation Suite

`npm run eval:ai -- --case all` runs the deterministic, no-provider suite for Hub and Collab workflows. It reuses the Node test harness and its mocked providers, reports each included scenario and assertion output, and writes a mode-0600 JSON report under `evals/reports/` (ignored by Git). `npm run eval:ai -- --case schemas,pitch-templates` runs only selected areas. Available cases are `schemas`, `pitch-templates`, `brands-batch`, `send-lifecycle`, `bio`, `inbox-results`, `conversation-state`, `direct-scopes`, and `learning-credits`.

The schemas case validates the exact request body at the centralized Responses API network boundary. It covers immediate functions, deferred/discovered namespace functions, strict JSON-schema output formats, and rejects empty enums or enum values that violate type/pattern/length constraints. Invalid payloads are rejected before network I/O. All four backend Responses API call paths use that boundary: the Hub loop, Hub evaluator, Hub conversation summary, and brand research.

Recent deterministic regressions also cover the initial Hub token-budget compaction path, sub-micro-dollar Voyage reservations and reconciliation, niche-first profile recommendations, visible delivery of generated pitch content after evaluator narration, prevention of known generic AI failure responses being saved as template content, and in-place revision of one or multiple saved drafts. Draft revision cases verify old single-draft and new batch result references, separation from the create workflow, exact selected IDs, owner scoping, optimistic concurrency, preservation of recipients/attachments/unrequested subject or body fields, and the `update_email_draft` completion receipt. These run in `pitch-templates` and `brands-batch`; the production audit report itself remains local and is not part of the fixtures.

The one-call real schema smoke is deliberately separate from evaluations and is limited to the Hub tool registry: `npm run eval:ai -- --mode real --case schemas --budget-usd 0.05`. It requires `OPENAI_API_KEY` and `MONGO_URI`; it rewrites the URI database path to a unique temporary database, creates a synthetic creator there, disables capability effects, caps output at 128 tokens, permits at most one provider request, checks a conservative pre-call tariff bound, and drops the database in `finally`. The budget is capped at US$0.05. The real mode refuses other cases; it is not a benchmark or a full live workflow suite. Use a dedicated nonproduction Mongo cluster credential with create/drop access. The API key is never included in reports.

Reports include scenario IDs, status, elapsed time, and test output, but not source prompts or credentials. Keep reports local and sanitized before sharing.

`hub-conversation-cases.json` is the initial regression set for multi-turn Hub behavior. It covers outreach progression, task detours and resumption, draft/send separation, template confirmation, expiry, and category pivots.

The expected actions are product contracts, not model transcripts. To score a captured run, save a JSON file with the same `id` values and this shape:

```json
[
  {
    "id": "outreach-category-details-and-writing-choice",
    "turns": [
      {
        "action": "find_brands",
        "decision": "start_new",
        "workflowStatus": "awaiting_input",
        "taskId": "task-a",
        "sendExecuted": false
      }
    ]
  }
]
```

Run `npm run eval:hub -- --actual /path/to/captured-run.json` from `backend/`. The evaluator reports route accuracy, workflow-decision accuracy, status accuracy, task-continuity accuracy, and any send that happened when the expected case forbids it. Use sanitized execution exports; do not put email addresses, message bodies, credentials, or private profile values into evaluation artifacts.

## Isolated LLM-first replay

`npm run eval:hub-llm-first -- --fixture /tmp/private-replay.json --output /tmp/replay-scores.json --repetitions 3` runs the six model/reasoning/architecture combinations against a local transcript fixture. The fixture is supplied outside the repository when it contains private conversation text. The `current` baseline invokes `createResponsesHubTurn` with a sandbox-only `executeRoute`; the `llm_first` arm calls the bounded Responses loop directly with its capability tools. Results contain turn-level first-response scores, tool names/receipts, usage, latency, and estimated context sizes, but omit prompts, transcript text, and generated answers. No run connects to MongoDB or email, and no production handler is called.

The synthetic expanded set can be run with `npm run eval:hub-llm-first -- --fixture evals/hub-phase-two-cases.json --output /tmp/hub-phase-two.json --repetitions 3`. It contains 18 conversations and 31 turns. `gpt-6.2-sol/medium` is the independent scorer; scores are for the first response only and include deterministic tool/effect checks. No answer revision is used. The functional runtime now connects `createLlmFirstResponsesHubTools` to the existing controller and handlers; this benchmark intentionally keeps its route execution sandboxed and does not call those handlers. If provider credits are exhausted, the runner stops and does not save an incomplete aggregate report.

`--only current` or `--only llm_first` runs one architecture family. Before replay, verify the configured model IDs and reasoning efforts with a minimal Responses API call. The replay records provider token usage on every Hub and evaluator API call; context component counts are conservative character-based estimates, not provider-authoritative token attribution. No production runtime behavior is changed by this evaluation harness.
