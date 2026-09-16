# API Reference

Source of truth: `docs.getblock.io` (`/crypto-aml/*` and `/crypto-address-audit/*`).
Re-fetch the live page if a field here looks stale.

Base URL for both products: `https://services.getblock.io`

---

## Two products, one keys

This is the first thing to get right.

| | **Crypto AML** | **Crypto Address Audit** |
| --- | --- | --- |
| Endpoints | `/v1/aml/wallet-check`, `/v1/aml/tx-check` | `/v1/wallet-audit/check`, `/v1/wallet-audit/audit`, `/v1/rug-pull/check` |
| Key source | Dashboard → Settings → API Keys | Dashboard → Settings → API Keys |
| Network casing in requests | lowercase (`eth`, `trx`) — case-insensitive | uppercase (`ETH`, `BNB`) |
| Address field | `address` | `address`, except Rug Pull which uses `contract_address` |
| Billing | prepaid balance / bulk packages | 5 free requests per day, then $0.20 per request from prepaid balance |

Both use the same header shape:

```http
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```


> Note: both services uses thesame API KEY obtain from their dashboard

---

## 1. Crypto AML — wallet check

`POST /v1/aml/wallet-check`

Screens a wallet's overall exposure across every asset available on the selected network.
Use for counterparty screening, onboarding, and periodic review. Median processing under
two seconds.

**Networks** (case-insensitive): `eth`, `trx`, `btc`, `ltc`, `bch`.
An unsupported value returns HTTP 400 with `{"data": null, "error": "Supported networks: bch, btc, eth, ltc, trx"}`.

This endpoint takes **no** `asset` parameter.

### Request

```json
{ "address": "0x8589427373D6D84E98730D7795D8f6f8731FDA16", "network": "eth" }
```

### Response (abridged, full shape in the live docs)

```json
{
  "data": {
    "schemaVersion": "1.0",
    "overallRiskScore": 100,
    "breakdown": {
      "exposure": {
        "score": 82.4,
        "activityExposure":     [{ "category": "hacking", "share": 12.3 }],
        "complianceExposure":   [{ "category": "sanctionsExposure", "share": 11.5,
                                   "authorities": [{ "authority": "UN", "share": 1.5 }],
                                   "authorityNotProvidedShare": 4 }],
        "counterpartyExposure": [{ "category": "centralizedExchange", "share": 7.2 }]
      },
      "externalReports": { "score": 75, "activityExposure": [...] },
      "fatf":            { "score": 100, "flags": [{ "flow": "in", "category": "sanctionsExposure", "count": 5, "authorities": ["UN"] }] },
      "tokenFlags":      { "score": 100, "flags": [{ "category": "assetRestriction", "count": 1, "asset": "usdt" }] }
    },
    "attribution": {
      "owners": ["Known service operator"],
      "cluster": { "names": ["Exploit-related cluster"], "score": 100, "activityExposure": [...] },
      "assetRestrictions": [{ "asset": "usdt" }]
    },
    "reportId": "fa78dfdc-e69d-4bf6-a092-f824bbb24721"
  }
}
```

### Field notes

- **`overallRiskScore`** — 0–100, higher is riskier. The headline. Interpret with the
  breakdown, not alone.
- **`breakdown.exposure`** — where the money came from and went. Contains `score`,
  `activityExposure` (illicit activity), `complianceExposure` (sanctions and
  jurisdictional), `counterpartyExposure` (entity/service types), and
  `unclassifiedExposure` (exposure with no named public category).
- **`share` is not a risk score.** It is that category's share of the exposure
  composition. It is not the number of points that category added to
  `overallRiskScore`, and averaging shares does not reproduce the headline score.
  Presenting `share` as a risk contribution is a real and common misread.
- **`breakdown.fatf`** — direct compliance-relevant flags on wallet interactions. `flow`
  is `in` or `out`. `authorities` appears when sanctions bodies are identified.
- **`breakdown.tokenFlags`** — asset-specific restrictions (e.g. a USDT issuer freeze).
  Not a per-token risk breakdown.
- **`attribution.cluster`** — a wallet with thin personal history can still score high
  because of its cluster. Check `cluster.score` before telling a user "this address has
  no activity".
- **`reportId`** — store it against the decision. It is the audit trail.

**Optional fields are genuinely optional.** Every exposure array, `unclassifiedExposure`,
`flags`, `owners`, `cluster.names`, `assetRestrictions`, `authorities`, `details`, and
`reportId` may be absent. A missing field means no public data for that field — it does not
mean the check failed and it does not change the headline score. Parse defensively.

---

## 2. Crypto AML — transaction check

`POST /v1/aml/tx-check`

Screens **one asset transfer inside one transaction**, with its senders and receivers.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `tx` | string | yes | 64 hex chars, `0x` prefix optional |
| `network` | string | yes | `eth`, `trx`, `btc`, `ltc`, `bch` |
| `asset` | string | no | Defaults to the network's native asset |

Assets per network: ETH → `eth`, `usdt`, `usdc`; TRON → `trx`, `usdt`; BTC/LTC/BCH →
native only.

**Always pass `asset` explicitly on Ethereum and TRON.** A single transaction can carry
both a native transfer and a token transfer, with different counterparties and different
risk. Screening a USDT payment without `"asset": "usdt"` screens the ETH leg and tells you
nothing about the payment.

### Request

```json
{ "tx": "0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060",
  "network": "eth", "asset": "usdt" }
```

### Response

```json
{
  "data": {
    "schemaVersion": "1.0",
    "riskScore": 100,
    "counterparties": {
      "in":  { "0xac4cc4b68ea24bbfaac8fd127b67ed445accce22": 100 },
      "out": { "0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43": 10 }
    },
    "activityExposure":     [{ "category": "hacking", "share": 20 }],
    "complianceExposure":   [{ "category": "sanctionsExposure", "share": 45, "authorities": [...] }],
    "counterpartyExposure": [{ "category": "decentralizedExchange", "share": 10 }]
  }
}
```

- Headline field is **`riskScore`**, not `overallRiskScore`. Different from the wallet
  endpoint.
- `counterparties.in` / `.out` map each address to its own risk score.
- **The response does not echo `tx`, `network`, or `asset`.** Store the request alongside
  the response or your audit record is unreadable later.

> ⚠️ **Known documentation conflict.** As of this writing, the live page
> `/crypto-aml/run-check-via-api` contains a second, duplicated "Screening a transaction"
> section showing a snake_case schema (`risk_score`, `addresses_in`, `addresses_out`,
> `risk_tags`) and a "Reading the score" note referring to `overall_risk_score` and
> `calculation_uid`. Those names contradict the camelCase schema documented above.
> **Verify against a live response before building a parser**, and write the parser to
> accept both shapes until the docs settle.

---

## 3. Wallet Risk — fast fraud screening

`POST /v1/wallet-audit/check`

Sub-100ms go/no-go. The lightweight sibling of Wallet Audit.

**Networks:** `ETH`, `BNB`, `POLY`, `TRON`, `BASE`.

| Field | Type | Required |
| --- | --- | --- |
| `network` | string | yes |
| `address` | string | yes |

### Hard limitations — check these before calling

- **EOAs only. Contract addresses are not supported.** Pass a contract and the result is
  meaningless. Use Rug Pull Checker for contracts.
- **Needs 10–15 transactions minimum** for a reliable predictive score. Below that the
  model lacks history; expect `status: "New Address"`.

### Response

```json
{
  "data": {
    "message": "Success",
    "walletAddress": "0xa45f...a675",
    "status": "Fraud",
    "probabilityFraud": "0.9329851866",
    "token": null,
    "chain": "ETH",
    "lastChecked": "2026-03-19T07:02:56.000Z",
    "forensic_details": {
      "cybercrime": "0", "money_laundering": "0",
      "number_of_malicious_contracts_created": "0", "gas_abuse": "0",
      "financial_crime": "0", "darkweb_transactions": "0", "reinit": "0",
      "phishing_activities": "0", "fake_kyc": "0", "blacklist_doubt": "0",
      "fake_standard_interface": "0", "data_source": "", "stealing_attack": "0",
      "blackmail_activities": "0", "sanctioned": "0",
      "malicious_mining_activities": "0", "mixer": "0", "fake_token": "0",
      "honeypot_related_address": "0"
    },
    "checked_times": 7,
    "createdAt": "2026-03-19T06:52:28.000Z",
    "updatedAt": "2026-05-18T11:11:19.000Z",
    "sanctionData": [
      { "id": 212143, "trustscore_id": 18360032, "category": null, "name": null,
        "description": null, "url": null, "isSanctioned": false,
        "createdAt": "...", "updatedAt": "..." }
    ]
  }
}
```

### Field notes

- **`status`** — `"Not Fraud"` | `"Fraud"` | `"New Address"`. Usable as a hard gate.
- **`probabilityFraud`** — **a string, not a number.** `"0.9329851866"`. Parse it. Every
  numeric comparison against it must go through `parseFloat` or it silently
  string-compares.
- **`forensic_details`** — 18 AML flags, each the **string** `"0"` or `"1"`. Note
  `data_source` sits in the same object and is a free-text string, not a flag. Filter it
  out when iterating.
- **`sanctionData`** — an array. `isSanctioned: false` with null fields means *checked and
  cleared*, not *unchecked*. When `true`, `category`, `name`, `description`, and `url`
  carry the match evidence.

The 18 flags: `cybercrime`, `money_laundering`,
`number_of_malicious_contracts_created`, `gas_abuse`, `financial_crime`,
`darkweb_transactions`, `reinit`, `phishing_activities`, `fake_kyc`, `blacklist_doubt`,
`fake_standard_interface`, `stealing_attack`, `blackmail_activities`, `sanctioned`,
`malicious_mining_activities`, `mixer`, `fake_token`, `honeypot_related_address`.

---

## 4. Wallet Audit — full behavioural profile

`POST /v1/wallet-audit/audit`

Everything Wallet Risk returns, plus behaviour, protocol history, and predicted
intentions. Takes several seconds. Proxied to ChainAware.

**Networks:** `ETH`, `BNB`, `BASE` — three, not five. Polygon and TRON are Wallet Risk
only. Routing a POLY address here returns 400.

Body: same as Wallet Risk (`network`, `address`).

### Additional response fields

| Field | Type | Meaning |
| --- | --- | --- |
| `categories` | array | Transaction count by category — `Decentralized Exchanges`, `Bridge`, `NFT`, `Layer 1`, `Layer 2`, `Lending & Borrowing` |
| `riskProfile` | array | Balance distribution across buckets (`Stable Coin`, `1to10` … `300+`, `Meme Token`) plus a `Risk_Profile` entry — that entry is the **Risk Willingness** score shown in the UI |
| `segmentInfo` | **string of JSON** | Protocol interaction flags. Must be `JSON.parse`d. Keys: `Maker`, `Aave_borrow`, `Aave_lend`, `Lido`, `Uniswap`, `Compound_lend`, `Compound_borrow` |
| `experience` | object | `{ "Type": "Experience", "Value": 0-10 }` |
| `intention` | object | `{ "Type": "Intentions", "Value": { 14 keys } }`, each `"Low"`/`"Medium"`/`"High"` |
| `protocols` | array | Protocols interacted with, plus usage counts |
| `userDetails` | object | `wallet_age_days`, `total_balance_usd`, `transaction_count`, `wallet_rank` |
| `riskCapability` | number | 1–10 |
| `recommendation` | object | `{ "Type": "Recommendation", "Value": [strings] }` |

The 14 intention keys: `Prob_Borrow`, `Prob_Gamble`, `Prob_Game`, `Prob_Lend`,
`Prob_Leverage_Long`, `Prob_Leverage_Long_ETH`, `Prob_Leveraged_Lend`,
`Prob_Leveraged_Stake`, `Prob_Leveraged_Stake_ETH`, `Prob_NFT`, `Prob_Stake`,
`Prob_Stake_ETH`, `Prob_Trade`, `Prob_Yield_Farm`.

`segmentInfo` being a JSON-encoded string inside JSON is the single most common parse
failure on this endpoint.

---

## 5. Rug Pull Checker

`POST /v1/rug-pull/check`

For **contract** addresses — tokens and liquidity pools. Analyses the creator's on-chain
behaviour and the LPs, tracing through intermediate contracts to the source wallet. Model
trained on 336K contracts. Proxied to ChainAware.

**Networks:** `ETH`, `BNB`, `POLY`, `TRON`, `BASE`.

| Field | Type | Required | Note |
| --- | --- | --- | --- |
| `network` | string | yes | |
| `contract_address` | string | yes | **snake_case — not `address`** |

### Response

```json
{
  "data": {
    "message": "Success",
    "contractAddress": "0xdac17f958d2ee523a2206206994597c13d831ec7",
    "pairAddress": null,
    "contractCreatorAddress": "0x36928500bc1dcd7af6a2b4008875cc336b927d57",
    "risk_score": 0,
    "risk_status": null,
    "risk_indicators": {},
    "status": "Not Fraud",
    "probabilityFraud": "0.0028322712",
    "chain": "ETH",
    "lastChecked": "2026-05-14T14:23:18.000Z",
    "contractCreationTime": "2017-11-28T00:41:21.000Z",
    "forensic_details": {
      "owner": { "owner_address": "0xc6cd...", "owner_name": "owner", "owner_type": "contract" },
      "privilege_withdraw": 0, "withdraw_missing": 0, "is_open_source": 1,
      "blacklist": 1, "contract_name": "TetherToken", "selfdestruct": 0,
      "is_proxy": 0, "approval_abuse": 0
    },
    "checked_times": 1,
    "createdAt": "2025-09-04T04:55:17.000Z",
    "updatedAt": "2026-05-14T14:23:20.000Z"
  }
}
```

### Field notes

- **`status`** has a wider value set than Wallet Risk: `"Fraud"`, `"Not Fraud"`,
  `"Investable"`, `"Not Investable"`, `"Safe"`. A switch written for Wallet Risk's three
  values will fall through. Handle the default branch.
- **`forensic_details` here are numbers (`0`/`1`), not strings** — the opposite of Wallet
  Risk, whose flags are `"0"`/`"1"` strings. Do not share a parsing helper between the two
  without normalising.
- `forensic_details.owner.owner_address` is `null` when ownership has been renounced —
  which is a *good* signal, not missing data.
- `owner_type` is `"contract"` (multisig/DAO/other) or `"eoa"` (a single key). An EOA
  owner with `privilege_withdraw: 1` is the classic rug setup.
- The docs type `probabilityFraud` as `number`, but the example returns a **string**.
  Treat it as `string | number` and coerce. The SDK does.
- `risk_score`, `risk_status`, and `risk_indicators` appear in the payload but are
  undocumented and often empty (`0`, `null`, `{}`). Do not build on them; use
  `probabilityFraud` and `forensic_details`.

### Documented rug-pull risk signals

Creator address is new (no history), creator has a low trust score, new addresses adding
liquidity, LPs with low trust scores, and obfuscated deployment chains (contract deploys
contract).

---

## Errors

Address Audit endpoints document these:

| Status | Meaning | Correct handling |
| --- | --- | --- |
| 400 | Invalid network or missing fields | Do not retry. Fix the request. Check network casing and, for Rug Pull, `contract_address`. |
| 401 | Missing or invalid auth | Do not retry. Almost always the wrong key for the product. |
| 402 | Insufficient balance | Do not retry. Alert an operator. Fail **closed** or **open** by explicit policy — never by accident. |
| 403 | Forbidden (undocumented, but returned) | Not retryable. Key is valid but not permitted for this endpoint — check the product is enabled on the account. |
| 502 | Provider error | Retry with backoff. The upstream (ChainAware) is transient. |

AML endpoints return 400 with an `error` string in the envelope:
`{"data": null, "error": "Supported networks: bch, btc, eth, ltc, trx"}`.

Rate limits are not published for these endpoints. Treat 429 as retryable with backoff and
ask GetBlock support for your account's ceiling before running a large backfill. Higher
limits, dedicated infrastructure, SLAs, and volume pricing are available on request.

---

## Canonical fixtures

Use these in examples and tests rather than inventing addresses.

| Purpose | Value | Source |
| --- | --- | --- |
| AML wallet, high risk | `0x8589427373D6D84E98730D7795D8f6f8731FDA16` | AML docs example (`overallRiskScore: 100`) |
| AML tx, ETH/USDT | `0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060` | AML docs example |
| Rug Pull, known-good contract | `0xdac17f958d2ee523a2206206994597c13d831ec7` (USDT) | Rug Pull docs example |
| Wallet Risk, low risk EOA | `vitalik.eth` → resolve to address | Wallet Risk docs (`probabilityFraud 0.042`) |

The docs redact the Wallet Risk / Wallet Audit example address as `0xa45f...a675`. There is
no full value to copy — do not reconstruct one. Use a resolved `vitalik.eth` or an address
from your own account's history.
