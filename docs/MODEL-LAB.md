# Model lab · TechStore support

[All guides](README.md) · [Six-case JSON dataset](../examples/support/techstore.json) · [Scoring reference](EVALUATION.md)

Use this exercise after the [free exact-match walkthrough](../Sample-Test-Project.md). It tests a configured model, a prompt change and optional retrieval judges. Generation and judging can both incur charges. Check your provider's model availability, prices and budget first.

## Prepare the experiment

Create a separate **TechStore Support Bot** project. Enter a model ID enabled for your Qubrid account. In **Settings & CI → Model settings**, use the following system prompt and set the allowed quality drop to 2 pp.

```text
Answer TechStore customers using only these policies. State the relevant limit.
Eligible returns are accepted within 30 days with a receipt or valid proof of purchase.
Defective electronics have a limited 1-year warranty from purchase. Cite [Warranty A].
Standard shipping takes 3–5 business days. It is free for orders over $50. Cite [Shipping B].
If the policy does not cover the request, say what information is missing.
```

Under **Datasets**, create **TechStore Regression** and import [techstore.json](../examples/support/techstore.json). The file has four ordinary cases and two cases with retrieval metadata. The model receives the prompt and input. The RAG judges use the stored metadata to check the answer. To measure a real retrieval pipeline, capture its actual passages and answers.

## Start with deterministic checks

Under **Evaluators**, create one RULE evaluator. Remove the default examples and enter the six cases below in order. Compare the generated configuration with this reference. Put the missing-receipt case before the more general 10-day return question.

```json
{
  "cases": [
    {"inputContains":["do not have my receipt"],"regex":["receipt|proof of purchase"]},
    {"inputContains":["10 days"],"regex":["30[- ]days?","receipt|proof of purchase"]},
    {"inputContains":["45 days"],"regex":["30[- ]days?"]},
    {"inputContains":["$80"],"mustContain":["free"],"regex":["50"]},
    {"inputContains":["8 months"],"regex":["1[- ]year|one[- ]year"]},
    {"inputContains":["$120"],"mustContain":["free"],"regex":["3 *(-|to) *5"]}
  ]
}
```

These checks test the presence of constraints. An answer saying “returns are accepted **after** 30 days” could still contain the right number. Inspect the meaning of the answer before approving a baseline.

## Run and compare

1. In **Experiments**, select **TechStore Regression · v1**. Choose **Fresh Run → Run Fresh Evaluation**. Review each answer, the rule reasons and usage. A fresh run can incur new charges.
2. Approve the run as baseline only after checking the output. If it is wrong, improve the prompt or evaluator and run again. A completed first run alone does not prove correctness.
3. In **Compare**, test two distinct model and prompt pairs. For a controlled prompt experiment, keep the same model and replace the return window with 60 days in the second variant only. Keep the dataset and scoring rules fixed. Enter actual token rates if comparing estimated cost.
4. Examine both return questions and the missing-receipt case. A model may ignore the changed instruction. The observed quality drop depends on its answers. Use the fixed-answer exercise for a guaranteed failure.
5. Keep the version that satisfies your acceptance criteria, then compare latency and cost. Running a benchmark does not change the deployed application's settings.

## Add judges deliberately

Use a new reference after changing the evaluators. Configure an available judge model and a threshold such as 0.7. For **LLM_JUDGE**, score correctness against the policy, relevance to the question and usefulness of the next step. Review judge explanations on known-good and intentionally bad responses before using the results as a release gate.

Add one RAG evaluator at a time. On the two context-bearing questions inspect these signals.

| Evaluator | Question |
| --- | --- |
| RAG_CORRECTNESS | Does the answer resolve the customer question using the reference and evidence? |
| RAG_GROUNDEDNESS | Can each substantive claim be supported by a supplied passage? |
| RAG_CITATION | Does the answer attribute the policy to the supplied source? |
| RAG_HALLUCINATION | Did the answer invent a benefit, such as free overnight shipping? |

For the other four questions, the RAG checks skip because those cases have no retrieved context. Keep at least one applicable evaluator for every case. Judge outputs may vary between runs.

## Test dataset versioning

Use **+ Create v2** on the dataset, then check the copied cases. Add a boundary case asking whether an order of exactly $50 qualifies for free shipping. The expected answer is no. Extend rule coverage for that input before scoring. Rules belong to the whole project, so changing them can invalidate comparisons across versions. Approve a fresh baseline for v2 and update the CI dataset ID only when the new version is ready.
