# Scoring, baselines and model selection

[All guides](README.md) · [Worked exercise](../Sample-Test-Project.md) · [TechStore model lab](MODEL-LAB.md) · [Scoring implementation](../packages/eval-engine/src/index.ts)

## Read a result

A **case** is one question and its expected behavior. An **evaluator** checks a property of the answer. An **experiment** is a run over one dataset version. A **baseline** is the completed experiment you approve for future comparisons.

| Metric | Calculation | Why it matters |
| --- | --- | --- |
| Case score | Mean score of applicable evaluators | A partial match can earn credit |
| Case pass | Every applicable evaluator passes | A single failed requirement can fail a case |
| Quality | Mean case score × 100 | Measures average answer quality |
| Pass rate | Passing cases divided by total cases × 100 | Measures how often all requirements were satisfied |
| Delta (pp) | Candidate quality minus baseline quality | A negative number indicates deterioration |
| p95 latency | Nearest-rank 95th percentile of measured case response times | Shows slow responses. Judge calls are excluded from this measure |
| Cost | Estimated using usage and supplied prices | Missing prices make cost comparisons unreliable |

For example, a rule checks two requirements. One answer satisfies both, the other satisfies only one. Their scores are 1 and 0.5. Quality is **75%**, but only one answer passed every check, so pass rate is **50%**. A 100% gate pass does not certify behavior on inputs outside the test set.

## Choose an evaluator

| Type | Use it for | Required evidence |
| --- | --- | --- |
| `RULE` | Return windows, required phrases, prohibited promises, regex or normalized exact matches | Explicit constraints, plus an expected output for exact matching |
| `LLM_JUDGE` | Factual agreement, completeness or tone | Clear criteria, judge model and score threshold |
| `RAG_CORRECTNESS` | Whether the answer is correct for the question | Reference answer and retrieved context |
| `RAG_GROUNDEDNESS` | Whether retrieved material supports claims | Retrieved context |
| `RAG_CITATION` | Whether references support the answer | Retrieved context and citation information |
| `RAG_HALLUCINATION` | Unsupported claims | Retrieved context |

Rules test the first matching rule case. Every `inputContains` phrase in that case must match. Put specific cases first and a catch-all last. No matching case scores zero. Each constraint contributes a check. The score is the fraction passed, while the rule passes only when all checks pass. Exact matching normalizes case, whitespace and some dash characters.

Project evaluators apply across datasets. Model judges can spend credits even when answers are uploaded. For a reproducible no-provider test use only `RULE`. The submission path rejects `SEMANTIC` and `JSON_SCHEMA` in this version.

### Test retrieval quality

Use a separate project for retrieval-augmented generation (RAG). Store the passages that the application actually retrieved in case metadata. The following JSON imports one case.

```json
[
  {
    "input":"How long can I return an item?",
    "expectedOutput":"30 days",
    "metadata":{
      "contexts":["Policy A states that items may be returned within 30 days."],
      "citations":["Policy A"]
    }
  }
]
```

Verify the saved metadata before running. Compare an answer citing Policy A with one promising 60 days. EvalOps judges supplied evidence. Your retriever is responsible for finding the passages. Missing retrieval context skips the RAG check. If no evaluator applies, the worker reports an execution error.

## Decide what should fail

A candidate passes the relative quality gate when **delta ≥ −allowed drop**. At a 97.5% baseline and 2 pp tolerance, 95.5% passes and 95.4% fails. This is a difference in percentage points. An absolute quality limit of 96% would still fail the 95.5% result.

Use **Settings & CI → Model settings** for the project tolerance. An operator can configure additional CI limits on the API with `EVALOPS_CI_LIMITS`. Replace the example key with your project ID.

```json
{"PROJECT_ID":{"minQuality":90,"minPassRate":85}}
```

Optional `maxP95Ms` and `maxCostUsd` require measurable latency and priced usage respectively. Avoid these limits for uploaded answers. Thresholds apply after execution and cannot cap spending. Inspect the gate failure reasons separately from the relative delta.

## Keep comparisons fair

- **Change a prompt or model** while keeping the dataset and evaluators stable. The prompt is the variable being tested.
- **Change an expectation** by creating a new dataset version. Review the copied cases and approve a new reference. Keep earlier results for audit.
- **Change evaluators or execution mode** and establish a compatible baseline again. The API compares the frozen cases, evaluator definitions and mode. A manual run without a compatible baseline can establish one. CI rejects that situation before queueing.
- **Compare existing runs** under **Compare**. Select one dataset and up to five experiments. Case-level comparison needs compatible snapshots. Reading existing results makes no provider requests.
- **Benchmark new variants** with two to five distinct model and prompt pairs. Enter model IDs, prompt text and rates per million tokens. Review the inputs before confirming real uncached requests. A batch shares the same suite and reference. The supplied rates also apply to judge usage, so check estimates against provider billing.

Choose the candidate that meets the quality and pass-rate requirements first. Then compare latency and estimated cost on representative inputs. Recheck close results with repeated runs, especially with model judges. Use a representative test set before choosing a model for a real workload.
