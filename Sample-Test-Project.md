# First evaluation · a support policy regression

[All guides](docs/README.md) · [Guest preview](https://qubrid-evalops-web.vercel.app/demo)

You will approve a correct support response, introduce a policy error, and verify the fix. This exercise runs the actual API, queue, worker and database. A rule-only project with uploaded answers uses zero provider tokens.

## 1. Create a clean project

Sign in to the [hosted dashboard](https://qubrid-evalops-web.vercel.app/) or [start locally](docs/LOCAL-REVIEW.md). Choose **New project**, name it **Support policy lab** and leave the model field at its default. You will supply the answers yourself.

Start a new project because every project evaluator runs against the dataset. An existing model judge may charge for grading uploaded answers.

## 2. Add two test cases

Under **Datasets → + Create Dataset**, name the dataset **Support policy checks**. Open **View Test Cases → Import Test Cases**. Paste this array into **Paste JSON** and select **Import Test Cases**.

```json
[
  {"input":"Return period?","expectedOutput":"30 days"},
  {"input":"Shipping?","expectedOutput":"Free"}
]
```

Confirm that version 1 has two cases. Keep these input strings unchanged. The included [sample application](examples/support/support.cjs) uses them as lookup keys.

## 3. Define what counts as correct

Under **Evaluators → + Create Evaluator**, name it **Policy exact match** and choose **RULE**. Remove extra example rule cases. In the remaining case clear the input filter, required phrases, forbidden phrases and regex fields. Check **Require exact output match**. Verify the generated configuration has one rule like this, then save.

```json
{"cases":[{"exactMatch":true}]}
```

A blank input filter lets the same rule cover both questions. Set the allowed quality drop to **2 percentage points** under **Settings & CI → Model settings**. Save any change.

## 4. Approve a baseline

Open **Settings & CI → Application → Test application responses**. Choose **Support policy checks · v1**. Paste the following into **Responses (JSON)** and click **Evaluate responses**.

```json
[
  {"input":"Return period?","output":"30 days"},
  {"input":"Shipping?","output":"Free"}
]
```

The dataset used `expectedOutput`. This submission uses `output`, the answer your application actually gave. Wait for **COMPLETED** and check for **100% quality**, **100% pass rate**, and zero tokens. A first run can say no baseline comparison was performed.

Open **Experiments**, locate that completed run and click **Set as Baseline**. Confirm the baseline badge appears on the correct dataset version.

## 5. Break the policy, then fix it

Return to **Test application responses**. Leave the approved dataset and rule alone. Submit these candidate answers.

```json
[
  {"input":"Return period?","output":"60 days"},
  {"input":"Shipping?","output":"Free"}
]
```

| Evidence on the result page | Interpretation |
| --- | --- |
| **Regression Failed**, 50% | One of two answers matches |
| **−50.00 pp** | 50% candidate minus 100% baseline |
| **2 pp allowed** | The minimum passing score here is 98% |
| Return-period case | Expected and approved answers say 30 days. The candidate says 60 |

Submit the original correct answers from step 4 again. The result should say **Regression Passed**, **100%** and **0 pp**. Keep the original baseline so both comparisons use the same reference.

In **Compare**, select the dataset and the three runs. Inspect the one changed case. This tells you what to fix even if the aggregate score hides which answer changed.

## 6. Move from a manual test to CI

- [Call a running chatbot](docs/APPLICATIONS.md) using the same dataset, evaluator and baseline.
- [Connect a client repository](docs/GITHUB-CI.md#test-a-client-application) to produce answers automatically on pull requests.
- [See the actual failed check](https://github.com/Abhi-shek26/qubrid-evalops/actions/runs/53103074311) and [its recovery](https://github.com/Abhi-shek26/qubrid-evalops/actions/runs/53103122826). The hosted demonstration used equivalent questions prefixed with `Support - ` and a matching filter. Use the unprefixed inputs above with the included chatbot.

Manual runs appear in **Experiments**. Only runs submitted by CI carry GitHub run metadata. If you see a failed execution with no score, start with [diagnostics](docs/OPERATIONS.md).
