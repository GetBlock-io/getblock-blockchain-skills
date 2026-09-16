# Reading the Scores

Read this before writing a single threshold. Inverted polarity is the most common bug in
compliance integrations, and it fails in the worst direction: it allows the bad addresses
and blocks the good ones.

## Polarity

**Every headline field in this suite is a RISK number. Higher means worse.**

| Field | Endpoint | Range | Higher means |
| --- | --- | --- | --- |
| `overallRiskScore` | AML wallet | 0–100 | riskier |
| `riskScore` | AML tx | 0–100 | riskier |
| `probabilityFraud` | Wallet Risk, Wallet Audit, Rug Pull | 0–1 | riskier |

**Predicted Trust Score is a UI concept and is NOT in any API response.**

```
predictedTrust = (1 - parseFloat(probabilityFraud)) * 100   // higher = safer
```

If a design doc, a stakeholder, or a Figma mock says "trust score", they mean this derived
value. Compute it at the presentation layer. Never store both and never let the two
polarities meet in the same variable name. `score` is a forbidden variable name in this
codebase — use `riskScore` or `trustPct`.

## Wallet Risk / Wallet Audit bands

Documented by GetBlock, on the **trust** scale:

| Predicted trust | Level | Meaning |
| --- | --- | --- |
| 80–100% | Low risk | Clean history |
| 50–79% | Medium risk | Risk factors present — a full Wallet Audit is recommended |
| 0–49% | High risk | Likely associated with fraudulent activity |
| exactly 0% | AML flag | At least one forensic flag fired — see hard override below |

In `probabilityFraud` terms: ≤ 0.20 low, 0.21–0.50 medium, > 0.50 high, 1.0 AML override.

## The hard override

Wallet Risk and Wallet Audit run two steps:

1. **AML check.** If **any** field in `forensic_details` is `"1"`, `probabilityFraud` is
   set to exactly `1.0` and the ML model is never invoked. Predicted trust = 0%.
2. **ML model.** Only if every flag is `"0"`. Returns a continuous `probabilityFraud`
   from on-chain behaviour.

Consequence: `probabilityFraud === 1.0` does not mean "the model is certain this is
fraud". It means "a categorical flag fired". These are different claims and your UI should
say different things. A sanctions hit and a phishing-history hit both land on exactly 1.0
and deserve different copy.

Always surface *which* flag fired. `"probabilityFraud": "1.0"` with no explanation is
useless to a support agent handling an appeal.

## AML score is not an average of shares

From the AML docs, and worth repeating because the mistake looks so reasonable:

- A category's `share` is its **share of the exposure composition**. It is not a risk score
  and not the number of points it added to `overallRiskScore`.
- Do **not** compute the headline score by averaging or summing shares.
- A single direct, high-confidence finding can move the score differently from a large
  indirect exposure in the same category.
- The engine evaluates 30+ criteria combining weighted signals, rule-based checks, and
  supervised ML. Weights are not exposed. The breakdown is evidence, not a formula.

So: render `share` as "12.3% of this wallet's exposure is hacking-related", never as
"hacking contributed 12.3 risk points".

## AML has no published bands

GetBlock publishes bands for the trust score but **not** for `overallRiskScore`. Anyone
quoting "70+ is high risk" for AML is inventing it.

Pick your own bands, write down why, and version them. A defensible starting point, to be
calibrated against your own population before it means anything:

```ts
// POLICY — not vendor-defined. Calibrate on your own traffic.
export const AML_BANDS = { allow: 25, review: 75 };  // <25 allow, 25-75 review, >75 block
```

Document these as a policy decision in whatever you ship. Presenting a self-chosen
threshold as a vendor standard is the kind of thing that gets caught in an audit.

## Scores move

Stated plainly in GetBlock's own docs, and it has design consequences:

- Risk scoring is probabilistic. The same address scores differently over time as it
  transacts, as counterparties change, and as attribution and sanctions data update.
- A score is a weighted judgement, not a fixed property of the address.

Therefore:

1. **Store the score you acted on**, with a timestamp and `reportId` where available. "The
   address is risky today" cannot justify a block you applied last month.
2. **Cache with a TTL, not forever.** Minutes for a payment flow, hours for onboarding.
   `checked_times` and `lastChecked` in Address Audit responses tell you how fresh the
   underlying record is.
3. **Re-screen on material events**, not on a fixed calendar alone.

## What these scores are not

The product docs are explicit, and generated code and copy must not contradict them:

- Results are **informational**. They are not AML compliance verification, not legal
  advice, and not regulatory screening.
- Accuracy and completeness are not guaranteed.
- The decision to interact with an address is the integrator's.

The useful framing is triage: **"does this case need enhanced due diligence, or can it
proceed?"** — not "is this wallet good or bad?".

## A worked example

```
Wallet Risk on 0xabc…  →  status: "Not Fraud", probabilityFraud: "0.042",
                          all forensic_details "0", isSanctioned false

parseFloat("0.042")           = 0.042
predictedTrust                = 95.8%
band                          = Low risk
decision                      = allow
store                         = { addr, 0.042, "wallet-risk", lastChecked, now }
```

```
Wallet Risk on 0xdef…  →  status: "Fraud", probabilityFraud: "1.0",
                          forensic_details.mixer = "1"

parseFloat("1.0")             = 1.0
predictedTrust                = 0%
band                          = AML flag (hard override — NOT an ML verdict)
decision                      = block
user-facing reason            = "flagged for mixer interaction"   ← name the flag
store                         = { addr, 1.0, "mixer", lastChecked, now }
```
