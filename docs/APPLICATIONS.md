# Connect an application

[All guides](README.md) · [First evaluation](../Sample-Test-Project.md) · [CI setup](GITHUB-CI.md)

Choose the source of the answers before approving a baseline.

| Source | Who generates the text? | What can EvalOps measure? |
| --- | --- | --- |
| Uploaded JSON | Your program, anywhere | Answer quality and any judge usage. Generation time and provider spend are unknown |
| Direct API | A service reachable from the worker | Answer quality, observed request latency and judge usage |
| Configured model | The worker calls Qubrid | Quality, generation latency, reported token usage and cost estimates with configured rates |

The first two share application mode. Model mode needs its own baseline. Keep separate datasets if you need both active at once.

## Option A · generate a response file

After [creating the two-case dataset](../Sample-Test-Project.md), run this in the repository root. The script writes `responses.json` in the current directory and replaces any existing file with that name.

```powershell
node examples/support/run.cjs
Get-Content responses.json
```

[The runner](../examples/support/run.cjs) calls [the support function](../examples/support/support.cjs) once per input. Copy the JSON array into **Settings & CI → Application → Test application responses**, or pass its file path as `responses-file` to the [Action](../github-action/action.yml).

To adapt it, replace the function with your own application call and keep one row per unique input. Return plain text in `output`. Order is irrelevant. Input spelling, spaces and punctuation must match the dataset exactly. Extra rows, duplicates, empty answers and missing inputs are rejected. The API accepts at most 5,000 submitted answers and a 2 MB JSON body.

## Option B · call a chatbot from the worker

Start the [Windows development stack](LOCAL-REVIEW.md#windows-with-existing-sql-server). In another terminal run `npm.cmd run demo:chatbot`. The [server](../examples/support/server.cjs) listens on the worker machine at port 4317.

Under **Settings & CI → Application → Test an application API**, select the same dataset and set these fields.

| Field | Value |
| --- | --- |
| POST endpoint | `http://127.0.0.1:4317/chat` |
| Request field | `message` |
| Response path | `data.answer` |

Click **Run API evaluation**. For the first question the worker sends `{"message":"Return period?"}` and extracts `30 days` from `{"data":{"answer":"30 days"}}`. With the approved application baseline the result should be 100%. Change the path to `/changed` and repeat for 50%. Restore `/chat` to recover.

The development loopback endpoints work only when the worker shares the chatbot's host network. The hosted service and production-mode review containers cannot call your laptop's loopback address.

## Register your own endpoint

An operator must allow the exact URL for the project on **both API and worker**. Supply this JSON as the value of `EVALOPS_TARGETS` and restart both processes.

```json
{"PROJECT_ID":["https://support.example.com/chat"]}
```

Use a trusted HTTPS endpoint without credentials, query string or fragment. The worker sends a single named input field and expects a non-empty string at a dot-separated object path. Use a small adapter for streaming, authentication headers, array paths or nested request bodies. Keep external service credentials inside your own service.

- The worker rejects redirects, malformed responses, missing text, responses above 256 KiB and requests exceeding the 10-second timeout.
- A 429 or 503 can trigger two retries. Honor the supplied `Idempotency-Key` so retries do not repeat side effects. Use a read-only test environment.
- A timeout or invalid response is an execution error. A valid but incorrect answer is scored.
- Evaluations store inputs and answers. Use synthetic cases and redact sensitive data before submission.

See [target validation](../packages/shared/src/target.ts) and the [worker](../workers/evaluation-worker/src/index.ts) for the exact contract.
