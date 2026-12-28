# Hub conversation evaluation set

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
