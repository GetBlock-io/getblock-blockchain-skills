---
name: getblock-skill
description: "Build on GetBlock blockchain infrastructure across 130+ chains. Scaffolds runnable Web3 projects wired to a GetBlock RPC endpoint (viem, ethers, Hardhat, Foundry, web3.py, Solana), provisions endpoints through the Admin API, adds wallet and contract risk screening to a transaction flow (Crypto AML, Wallet Risk, Wallet Audit, Rug Pull Checker), streams Solana market data, delegates TRON Energy, estimates Compute Unit cost, and diagnoses endpoint errors. Use whenever the user wants to start or wire up a blockchain project, get an RPC endpoint, screen an address for AML/sanctions/fraud/rug-pull risk, work with services.getblock.io or shared.*.getblock.io, or debug a GetBlock 401/403/429 or CU billing problem."
---

# GetBlock

**This skill does the work. Run the scripts; do not paraphrase them.**

Every workflow below ends in something that runs. When a user asks for setup, scaffold it
and verify it — do not hand back instructions for them to follow manually.

## Pick the workflow

| The user wants to… | Go to |
| --- | --- |
| Start a new project on a chain | [1. Scaffold a project](#1-scaffold-a-project) |
| Add GetBlock to an existing project | [2. Wire up an existing project](#2-wire-up-an-existing-project) |
| Get an endpoint / has no token | [3. Provision an endpoint](#3-provision-an-endpoint) |
| Block risky wallets before a transaction | [4. Add risk screening](#4-add-risk-screening) |
| Screen one address or contract right now | [5. Screen something now](#5-screen-something-now) |
| Know what it will cost | [6. Estimate cost](#6-estimate-cost) |
| Stream Solana market data or shreds | [7. Stream Solana data](#7-stream-solana-data) |
| Delegate TRON Energy | [8. Delegate TRON Energy](#8-delegate-tron-energy) |
| Fix a broken endpoint | [9. Diagnose a failure](#9-diagnose-a-failure) |
| Know what an add-on or extra service does | [Add-ons and extra services](#add-ons-and-extra-services) |

## Always true

- **Two unrelated credentials.** Node access puts the token **in the URL path**
  (`https://shared.<region>.getblock.io/<TOKEN>/`) and cannot use a header. The on-demand
  products use a **bearer header** on `services.getblock.io`.
- **Default to a testnet** when the user does not name a network.
- **Never ask for a private key or seed phrase.** Never write a live token into anything
  committed; tokens go in `.env`, and `.env` goes in `.gitignore`.
- **Confirm before spending.** Creating tokens, delegating TRON Energy, and bulk screening
  all cost money or consume quota. Confirm specifics first.
- **Verify before declaring done.** Run `scripts/verify_setup.mjs`. A scaffold that was
  never connected is not a finished task.

---

## 1. Scaffold a project

```bash
scripts/setup_project.py --framework viem --chain base --dir my-app
```

`--framework` — `viem`, `ethers`, `hardhat`, `foundry`, `web3py`, `solana`
`--chain` — `ethereum`, `sepolia`, `base`, `base-sepolia`, `polygon`, `arbitrum`,
`optimism`, `bnb`, `avalanche`, `linea`, `solana` (`--list` to confirm)
`--with-screening` — adds a working pre-transaction screening gate (§4)

This writes a runnable project: dependencies, config, `.env.example`, `.gitignore`, a
client that reads `GETBLOCK_RPC_URL`, and one script that makes a real call.

**Then, in order:**

```bash
cd my-app
cp .env.example .env          # needs an endpoint URL — §3 if they don't have one
npm install
npm run verify                # MUST pass before writing application code
npm start
```

Do not skip `verify`. It catches the placeholder token, the wrong region, and a dead
endpoint in one step, before any of it looks like an application bug.

## 2. Wire up an existing project

Do not scaffold over their repo. Change three things:

1. Add to `.env` (and confirm `.env` is git-ignored):
   ```
   GETBLOCK_RPC_URL=https://shared.<region>.getblock.io/<ACCESS_TOKEN>/
   ```
2. Point the existing provider at it — `http(process.env.GETBLOCK_RPC_URL)` for viem,
   `new JsonRpcProvider(...)` for ethers, `networks.<name>.url` in `hardhat.config.ts`,
   `[rpc_endpoints]` in `foundry.toml`, `Web3.HTTPProvider(...)` for web3.py.
3. Copy in `scripts/verify_setup.mjs` and run it.

If their code passes an API key as a header or a separate config option, that is the thing
to remove. GetBlock has nothing to configure beyond the URL.

## 3. Provision an endpoint

When the user has no token, do not stop and tell them to open a browser. Use the Admin API
if it is available in this session.

**Step 1 — check what the chain actually supports. Never guess this.**

```
get_protocol("base")
→ networks: [{ id: "mainnet", modes: ["archive","full"],
               apis: ["json-rpc","ws"], addons: ["mevprotected"] },
             { id: "sepolia", modes: ["full"], apis: ["graphql","json-rpc","ws"] }]
```

Modes, APIs and add-ons vary **per network**, not per protocol. Base mainnet has archive
and the MEV add-on; Base Sepolia has neither.

**Step 2 — confirm with the user before writing.** State protocol, network, API, mode, and
region, and wait for a yes. "Set me up on Base" specifies none of those, and archive mode
is a permanent 2× cost decision.

Region defaults to `eu-central-1`. If the user is not in Europe, ask — accepting that
default silently is a latency decision you made for them.

**Step 3 — create it, then use it.**

```
create_token(protocol="base", network="mainnet", api="json-rpc", region="eu-central-1")
→ endpoint URL
```

Write the returned URL into `.env`, run `verify`, and tell the user a token was created on
their account.

Check the plan's token cap first (`list_subscriptions`) — the Free plan allows 2, and
hitting the cap mid-task is worse than checking.

If the Admin API is unavailable: Dashboard → choose protocol/network/API → the endpoint
URL appears with the token embedded.

## 4. Add risk screening

Screening is an **off-chain HTTP call**. Solidity cannot make one. Any design where a
contract "checks AML at execution time" is wrong — the real on-chain pattern is a denylist
a keeper writes to off-chain.

**For a new project:**

```bash
scripts/setup_project.py --framework viem --chain ethereum --with-screening --dir my-app
```

**For an existing one:** scaffold to a temp directory, copy `src/screening.ts` in, and set
`GETBLOCK_ADDRESS_AUDIT_API_KEY`.

The generated gate already handles the four things that break hand-written integrations —
keep them:

1. `probabilityFraud` is a **string** (`"0.9329851866"`). Comparing it to a number
   compares strings.
2. Any one of the 18 `forensic_details` flags being `"1"` forces it to exactly `1.0`
   **without running the model**. That is a categorical finding, not model certainty —
   name the flag in the UI.
3. `status: "New Address"` is neither pass nor fail. It routes to review, never allow.
4. Screening failure follows an explicit `ON_SCREENING_ERROR` policy, not whatever a bare
   try/catch happens to do.

**Where to screen:** the recipient before signing (payments, payouts); the deployer before
deploying (the Hardhat scaffold's `predeploy-gate.ts`); the token contract before an
`approve` or a swap (§5, rug-pull). Prefer warning to blocking on contract interactions —
users may legitimately interact with risky contracts using their own funds.

Address Audit covers `ethereum`, `base`, `polygon`, `bnb` here. Pricing is 5 free requests
per day, then $0.20 each. Deeper patterns:
[references/risk-integration-patterns.md](references/risk-integration-patterns.md).

## 5. Screen something now

For a one-off check, call the API directly. Pick the endpoint by **what is being screened**:

| Screening | Endpoint | Body field | Networks |
| --- | --- | --- | --- |
| A wallet, fast go/no-go | `/v1/wallet-audit/check` | `address` | ETH, BNB, POLY, TRON, BASE |
| A wallet, full profile | `/v1/wallet-audit/audit` | `address` | ETH, BNB, BASE |
| A **contract**, token or LP | `/v1/rug-pull/check` | `contract_address` | ETH, BNB, POLY, TRON, BASE |
| A wallet, auditable compliance record | `/v1/aml/wallet-check` | `address` | eth, trx, btc, ltc, bch |
| One transfer inside a transaction | `/v1/aml/tx-check` | `tx`, `asset` | eth, trx, btc, ltc, bch |

```bash
curl -s -X POST https://services.getblock.io/v1/wallet-audit/check \
  -H "Authorization: Bearer $GETBLOCK_ADDRESS_AUDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"network":"ETH","address":"0x..."}'
```

Address Audit networks are **UPPERCASE**; Crypto AML networks are **lowercase**. Rug Pull
uses `contract_address`, everything else uses `address`. Wallet Risk and Wallet Audit do
**not** support contracts.

On `tx-check`, **always pass `asset` explicitly on eth and trx** — omitting it screens the
native transfer, so a USDT payment check silently answers about the ETH leg.

Interpreting results: [references/risk-scoring-reference.md](references/risk-scoring-reference.md).
Full shapes: [references/risk-compliance-reference.md](references/risk-compliance-reference.md).

## 6. Estimate cost

Run it. Do not do this arithmetic by hand — the archive modifier gets forgotten.

```bash
scripts/cu_estimate.py --chain ethereum --method eth_blockNumber --poll-interval 1s --compare-plans
scripts/cu_estimate.py --chain base --method debug_traceTransaction --calls 1000000 --archive
scripts/cu_estimate.py --list-chains
```

`Total CU = chain multiplier × method multiplier × archive modifier`

**A CU is not a request.** The cheapest Ethereum call costs 20 CU, so 50,000 CU/day is
2,500 calls — and 166 on Moonbeam, where the multiplier is 300. Always convert for the
user's actual chain before quoting anything.

The script flags methods whose multiplier GetBlock has not published rather than assuming
1. If it flags one, say so and point to `https://getblock.io/pricing/compute-units/`
instead of estimating.

When a bill is unexpectedly high, check polling first — it almost always is. A 1-second
Ethereum poll is 1.73M CU/day on its own.
[references/compute-units-reference.md](references/compute-units-reference.md).

## 7. Stream Solana data

| Need | Product | Requires |
| --- | --- | --- |
| Normalised trades, OHLCV, VWAP, volume | Solana Market Data | Product subscription + key |
| Confirmed real-time accounts/transactions | Yellowstone gRPC | **Dedicated node** |
| Earliest possible signal, pre-confirmation | Shreds Streaming | Dedicated node, or standalone credits |

**Market Data** streams via `getblock_subscribe` with `"source": "market"` and a `topic`.
For OHLCV: `base` and `quote` mints, plus `window` (`1s`…`24h`), optional `hydrate` (1–100)
and `throttle`. Omitting `base`/`quote` subscribes to every market — a firehose.

**The candle rule:** the active candle is revised in place. It arrives in `inserts`, then is
re-sent in `updates` under the **same id**. Redraw on each update; do not append. Appending
produces duplicate bars and looks like a data problem rather than a client bug.

**Yellowstone and Shreds are dedicated-node only.** If the user is on a shared plan, say so
plainly rather than looking for a workaround that does not exist.

Shreds is **pre-confirmation UDP data** — intent, not outcome, with no delivery or ordering
guarantee. It is ~100–500ms ahead, and anything built on it must reconcile against a
confirmed source. Do not present the latency without that caveat.
[references/streaming-reference.md](references/streaming-reference.md),
[references/solana-market-data-reference.md](references/solana-market-data-reference.md).

## 8. Delegate TRON Energy

Spends credits and moves value on-chain. **Confirm with the user before calling delegate.**

```bash
# 1. quote first — price moves with TRX/USD and live network demand
curl -s -X POST https://services.getblock.io/v1/tron-energy/price-estimate \
  -H "Authorization: Bearer $GETBLOCK_API_KEY" -H 'Content-Type: application/json' \
  -d '{"target_address":"T...","volume":65000,"duration":"1d"}'

# 2. delegate — ALWAYS with an Idempotency-Key
curl -s -X POST https://services.getblock.io/v1/tron-energy/delegate-energy \
  -H "Authorization: Bearer $GETBLOCK_API_KEY" -H 'Content-Type: application/json' \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{"target_address":"T...","volume":65000,"duration":"1d"}'
```

**The Idempotency-Key is not optional in practice.** A retry without one can delegate twice
and charge twice. Generate one UUID per logical delegation and reuse it across retries.

Volume 30,000–5,000,000 Energy; duration 5 minutes to 7 days. Charged only after the
delegation confirms. Store the returned `order_id` and `txid`.

Prices swing substantially — calm windows can be around half of peak. There is **no fixed
cheap hour**; demand shifts between regions, so quote, then decide.
[references/tron-energy-reference.md](references/tron-energy-reference.md).

## 9. Diagnose a failure

Run the diagnostic before theorising:

```bash
node scripts/verify_setup.mjs "https://shared.eu-central-1.getblock.io/<TOKEN>/"
```

| Symptom | Cause | Retry? |
| --- | --- | --- |
| `401 Missing token-id` | Token segment empty, whitespace, or a placeholder | no |
| `401 Unknown token` | **Wrong region first**, then rolled/deleted, typo, never issued | no |
| `403` | `eth_getLogs` over 1,500 blocks, or product not enabled | no |
| `429` | Over the plan's RPS ceiling | yes, backoff |
| `402` | Prepaid balance exhausted (on-demand products) | no — alert a human |
| `-32600` | Request was a GET. Opening the URL in a browser does this | no |
| `-32601` | Method not offered on this chain or API type | no |
| `-32602` | Bad params — block numbers must be hex, not decimal | no |

**`401 Unknown token` is the expensive one.** Four causes share that message, and the most
common is a region-bound token called against the wrong host — the message blames the token
while the host is at fault. Check the region **before** rolling anything.

`eth_getLogs` caps at **1,500 blocks per call**, and breaching it returns **HTTP 403 with a
plain JSON body, not a JSON-RPC `-32005`**. Clients parsing only JSON-RPC errors misreport
it as a transport failure. Chunk ranges up front.

Never retry a 401. It is configuration, and the retry loop buries the cause.
[references/errors-reference.md](references/errors-reference.md),
[references/gotchas.md](references/gotchas.md).

---

## Add-ons and extra services

Two catalogues, and they are not interchangeable. **Add-ons** are blockchain-specific and
extend the node's API surface. **Extra services** are chain-agnostic, dedicated-node only,
and extend the node's operation — analytics, routing, security, delivery.

| The user asks for | It is | Needs |
| --- | --- | --- |
| Consensus-layer / validator data on Ethereum | Beacon API add-on | Dedicated node |
| Address or xpub balances on a UTXO chain | Blockbook add-on | Shared (`blockbook`) or dedicated |
| UserOperations, paymaster, smart accounts | ERC-4337 add-on | Dedicated node |
| Logs a contract never emitted | Overlay Methods add-on | Dedicated node (**replaces** it) |
| Transactions hidden from MEV bots | MEV Protection add-on | Shared (`mevprotected`) or dedicated |
| Real-time Solana streams | Yellowstone gRPC add-on | Dedicated Solana node |
| Pre-confirmation Solana data | Shreds extra service | Dedicated node, or standalone credits |
| Usage, latency, error visibility | Advanced Analytics | Dedicated node |
| Staying up when the node degrades | Automatic RPC Failover | Dedicated node |
| Their own domain on the endpoint | Custom Endpoint URL | Dedicated node |
| An isolated gateway, not just an isolated node | Dedicated Ingress Proxy | Dedicated node |
| Locking the endpoint to known IPs | IP Allowlist | Dedicated node |
| `debug`/`trace`/`txpool`, a fork, a custom tracer | Nonstandard Client Support | Dedicated node |
| One URL across every chain | Unified Multichain Endpoint | Dedicated node |
| The lowest possible latency | Zero-Hop Node Access | Dedicated node |

**Only three add-ons can be passed to `create_token`** — `blockbook`, `mevprotected`,
`mevprotectedrelay`. Everything else is provisioned in the dedicated-node configurator at
**Select API and Add-ons**, or from a running node's **Add-ons** tab. Confirm availability
with `get_protocol` first: it varies **per network**, not per protocol.

**Zero-Hop and Automatic RPC Failover are mutually exclusive by design** — one removes the
routing layer the other depends on. Make the user choose rather than enabling both.

Extra services are **$199/mo each** ($500 for Nonstandard Client Support, Shreds on
request), stacking on top of the node subscription — and GetBlock marks those prices
preliminary. Full catalogue in [references/addons.md](references/addons.md).

---

## Accuracy rules

- **Never invent a CU method multiplier.** Only eight are published; `cu_estimate.py` flags
  the rest. Point to `https://getblock.io/pricing/compute-units/`.
- **Never invent a chain multiplier** for a chain absent from the table.
- **Never offer a dedicated-only add-on or extra service to a shared-plan user.** Only
  `blockbook`, `mevprotected`, and `mevprotectedrelay` reach a shared node; Yellowstone,
  Shreds, Beacon API, ERC-4337, Overlay Methods, BSC tooling, and all nine extra services
  need a dedicated node.
- **Never quote an extra-service price as final.** GetBlock publishes them as preliminary.
- **Never state that risk screening satisfies a regulatory AML obligation.** GetBlock's own
  docs call the results informational — not compliance verification, not legal advice.
- **Trust the Admin API over the docs** when they disagree about what a chain supports.
- Verify plan prices against `https://getblock.io/pricing/` before quoting them to a
  customer. The tables in `references/` are a dated snapshot.

## Reference index

Load on demand; the workflows above are self-contained.

| File | For |
| --- | --- |
| [endpoints-auth-reference.md](references/endpoints-auth-reference.md) | Token scope, regions, rolling, archive mode |
| [compute-units-reference.md](references/compute-units-reference.md) | Multiplier tables, cost reduction |
| [plans-reference.md](references/plans-reference.md) | Shared vs Limitless vs Dedicated, sizing, billing |
| [errors-reference.md](references/errors-reference.md) | Full error taxonomy and diagnosis order |
| [risk-compliance-reference.md](references/risk-compliance-reference.md) | All five risk endpoints, full shapes |
| [risk-scoring-reference.md](references/risk-scoring-reference.md) | Score polarity, bands, hard override |
| [risk-product-selection.md](references/risk-product-selection.md) | Which risk endpoint to call |
| [risk-integration-patterns.md](references/risk-integration-patterns.md) | Where in a flow to screen |
| [solana-market-data-reference.md](references/solana-market-data-reference.md) | Methods, transports, candle behaviour |
| [streaming-reference.md](references/streaming-reference.md) | Shreds, Yellowstone, BSC tooling |
| [tron-energy-reference.md](references/tron-energy-reference.md) | Fee model, pricing, integration |
| [addons.md](references/addons.md) | Both catalogues — 6 add-ons, 9 extra services |
| [admin-api-reference.md](references/admin-api-reference.md) | Provisioning rules and tool list |
| [gotchas.md](references/gotchas.md) | Everything that has bitten someone |
