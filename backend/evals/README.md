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
