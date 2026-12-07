# GetBlock Skill Product Catalog

Maintenance source of truth for `getblock-skill`. Product names and URLs should match
GetBlock's current public product and documentation pages.

`coverage` values: `full` (SKILL.md section + dedicated reference), `partial` (section
plus quick setup, reference is summary-level), `stub` (named in SKILL.md, no reference —
usually because agents do not provision it directly).

```yaml
last_verified: 2026-09-22
docs_root: https://docs.getblock.io

products:
  - name: Shared Node
    slug: shared-node
    category: Node Access
    docs_url: https://docs.getblock.io/getting-started/plans-and-limits/choosing-your-plan
    skill_section: Node Access (RPC)
    skill_reference: references/endpoints-auth-reference.md
    coverage: full
    notes: "CU-metered, RPS capped. Default entry point for new developers."

  - name: Limitless Node
    slug: limitless-node
    category: Node Access
    docs_url: https://docs.getblock.io/getting-started/plans-and-limits/limitless-node
    skill_section: Compute Units and Plans
    skill_reference: references/plans-reference.md
    coverage: full
    notes: "No CU metering; flat fee by RPS tier. Sold on forecastability, not capacity."

  - name: Dedicated Node
    slug: dedicated-node
    category: Node Access
    docs_url: https://docs.getblock.io/getting-started/endpoint-setup/configuring-dedicated-nodes
    skill_section: Compute Units and Plans
    skill_reference: references/plans-reference.md
    coverage: partial
    notes: "Agents do not provision these directly. Prerequisite for Yellowstone and Shreds."

  - name: Compute Units
    slug: compute-units
    category: Platform
    docs_url: https://docs.getblock.io/getting-started/plans-and-limits/what-counts-as-a-cu
    marketing_url: https://getblock.io/pricing/compute-units/
    skill_section: Compute Units and Plans
    skill_reference: references/compute-units-reference.md
    coverage: full
    notes: "Chain multipliers fully published. Only 8 method multipliers published — never invent others."

  - name: Access Tokens
    slug: access-tokens
    category: Platform
    docs_url: https://docs.getblock.io/getting-started/authentication-with-access-tokens
    skill_section: Node Access (RPC)
    skill_reference: references/endpoints-auth-reference.md
    coverage: full
    notes: "Token in URL path, never a header. Region-bound — the top support-ticket cause."

  - name: Crypto AML
    slug: crypto-aml
    category: Risk & Compliance
    docs_url: https://docs.getblock.io/crypto-aml/overview
    skill_section: Crypto AML
    skill_reference: references/risk-compliance-reference.md
    coverage: full
    notes: "tx-check: accept a score only when the payer is in counterparties.in. See the reference."

  - name: Wallet Risk
    slug: wallet-risk
    category: Risk & Compliance
    docs_url: https://docs.getblock.io/crypto-address-audit/wallet-risk
    skill_section: Address Audit
    skill_reference: references/risk-compliance-reference.md
    coverage: full
    notes: "EOAs only. <100ms. 5 networks."

  - name: Wallet Audit
    slug: wallet-audit
    category: Risk & Compliance
    docs_url: https://docs.getblock.io/crypto-address-audit/wallet-audit
    skill_section: Address Audit
    skill_reference: references/risk-compliance-reference.md
    coverage: full
    notes: "3 networks only (ETH, BNB, BASE). segmentInfo is JSON-in-a-string."

  - name: Rug Pull Checker
    slug: rug-pull
    category: Risk & Compliance
    docs_url: https://docs.getblock.io/crypto-address-audit/rug-pull-checker
    skill_section: Address Audit
    skill_reference: references/risk-compliance-reference.md
    coverage: full
    notes: "Contracts only. Body field is contract_address. status has 5 values."

  - name: Webhooks
    slug: webhooks
    category: Real-Time Data
    docs_url: https://docs.getblock.io/webhooks/overview
    skill_section: Build a solution
    skill_reference: references/webhooks-reference.md
    coverage: full
    notes: "Managed with the account API key. Missed events are not replayed."

  - name: Solana Market Data
    slug: solana-market-data
    category: Real-Time Data
    docs_url: https://docs.getblock.io/solana-market-data/overview
    skill_section: Solana Market Data
    skill_reference: references/solana-market-data-reference.md
    coverage: full
    notes: "HTTP, WebSocket, gRPC. OHLCV candles revise in place — redraw, do not append."

  - name: Solana Shreds Streaming
    slug: shreds-streaming
    category: Real-Time Data
    docs_url: https://docs.getblock.io/extra-services-for-dedicated-nodes/solana-shreds-streaming
    skill_section: Solana Shreds Streaming
    skill_reference: references/streaming-reference.md
    coverage: full
    notes: "Pre-confirmation UDP data. Must be described as intent, not outcome."

  - name: StreamFirst
    slug: streamfirst
    category: Real-Time Data
    docs_url: https://docs.getblock.io/solana-advanced-data-tools/streamfirst
    skill_section: Solana Shreds Streaming
    skill_reference: references/streaming-reference.md
    coverage: partial
    notes: "Same shred mechanism under the Solana advanced data tools section."

  - name: Yellowstone gRPC
    slug: yellowstone-grpc
    category: Real-Time Data
    docs_url: https://docs.getblock.io/add-ons/yellowstone-grpc-api
    skill_section: Yellowstone gRPC
    skill_reference: references/streaming-reference.md
    coverage: full
    notes: "Dedicated node only. Never offer to a shared-plan user."

  - name: BSC Advanced Tooling
    slug: bsc-advanced-tooling
    category: Real-Time Data
    docs_url: https://docs.getblock.io/bsc-advanced-tooling
    skill_section: Yellowstone gRPC
    skill_reference: references/streaming-reference.md
    coverage: partial
    notes: "Accelerated node, private mempool, Multicall3, streams. Stream tiers documented."

  - name: TRON Energy
    slug: tron-energy
    category: Other
    docs_url: https://docs.getblock.io/tron-energy/api-reference
    skill_section: TRON Energy
    skill_reference: references/tron-energy-reference.md
    coverage: full
    notes: "Spends credits. Idempotency-Key is mandatory in practice. Price is volatile."

  - name: Add-ons
    slug: addons
    category: Platform
    docs_url: https://docs.getblock.io/add-ons
    skill_section: Add-ons (shared nodes)
    skill_reference: references/addons.md
    coverage: full
    notes: "Shared catalogue is 3 items, verified against the Admin API. Per-network availability."

  - name: Admin API (GetBlock MCP server)
    slug: admin-api
    category: Platform
    docs_url: https://docs.getblock.io/getting-started
    skill_section: The GetBlock MCP server
    skill_reference: references/admin-api-reference.md
    coverage: full
    notes: "Exposed as the GetBlock MCP server at https://mcp.getblock.io/v1. create/rotate/delete_token are account writes — confirmation required."

  - name: Automatic RPC Failover
    slug: rpc-failover
    category: Node Access
    docs_url: https://docs.getblock.io/extra-services-for-dedicated-nodes/automatic-rpc-failover
    skill_section: null
    skill_reference: null
    coverage: stub
    notes: "Dedicated-node insurance, not headroom. Not yet covered; add if agents need it."

  - name: GetBlock Credits
    slug: credits
    category: Platform
    docs_url: https://docs.getblock.io/getting-started/plans-and-limits/payment-methods
    skill_section: Compute Units and Plans
    skill_reference: references/plans-reference.md
    coverage: partial
    notes: "Non-refundable, non-transferable. Crypto via NOWPayments; underfunded gas fails activation."
```

## Solution blueprints

Blueprints live in `solutions/` and are used by SKILL.md §0. They combine the products
above; they are not products themselves.

| Blueprint | Products | Status |
| --- | --- | --- |
| `solana-trading-backend.md` | Solana Market Data and Shared Node (JSON-RPC). Fallback: Shared Node (WebSocket). Advanced: Dedicated Node with Yellowstone gRPC | Starter in `templates/solana-trading-backend/`. Both `market-data` and `rpc` pass `npm run check` on Solana mainnet, 2026-12-07. Yellowstone is guidance only |
| `crypto-payment-backend.md` | Webhooks, Shared Node (JSON-RPC), and Crypto AML (optional) | Starter in `templates/crypto-payment-backend/`. Passes `npm run check`, live screening, and a live webhook-to-`paid` run on Ethereum mainnet, 2026-12-07. Before a release, repeat all three; `npm run check -- --screen` is billed |
| `wallet-monitor.md` | Webhooks, Shared Node (JSON-RPC), and Wallet Risk (optional) | Starter in `templates/wallet-monitor/`. Passes `npm run check` and a live webhook-to-alert run with risk checks on Ethereum mainnet, 2026-12-07. Before a release, repeat both |

To add one: write the file, add it to the blueprint table in SKILL.md §0 and to the table
above, and give it a done checklist. If the best option needs a paid product, include a
fallback that a user on a shared plan can finish.

A starter's source lives in `templates/<name>/`. `setup_project.py --solution <name>` copies
it and adds `package.json`, `.env.example`, and `.gitignore`. Dependency versions come from
the same `V` table as the other scaffolds. Before a release, generate it, fill in `.env`,
and run `npm install && npm run check` (for the Solana starter, with each `DATA_SOURCE`).

Recheck when the Platform API changes. Dedicated nodes cannot currently be ordered through
it, so blueprints send the user to the dashboard for that step.

## Scaffold dependency versions

`scripts/setup_project.py` pins versions in a single `V` table at the top of the file.
**Verified against npm and PyPI on 2026-09-14** — hardhat 3.16.0, viem 2.56.5,
ethers 6.17.0, @nomicfoundation/hardhat-toolbox-viem 5.0.7, @solana/kit 8.3.0,
tsx 4.23.13, dotenv 17.4.2, web3.py 8.0.0. TypeScript is pinned to ^5.9 deliberately;
7.0.2 is current but is the conservative choice for generated scaffolds.

Stale pins are the most likely way this scaffolder starts emitting broken projects, and
it fails quietly — the scaffold still writes, it just does not run. Before a release:

```bash
npm view hardhat version && npm view viem version && npm view @solana/kit version
pip index versions web3
```

Framework major versions change shape, not just numbers. Hardhat 3 replaced
`HardhatUserConfig` with `defineConfig`, side-effect plugin imports with a `plugins`
array, `process.env` with `configVariable()`, and global `hre` with
`network.connect()`. A version bump alone would have produced a config that does not
load. Re-read the framework's migration guide on any major bump, and re-run the
install-and-typecheck check below.

### Verifying a scaffold actually runs

```bash
python3 scripts/setup_project.py --framework viem --chain base --dir /tmp/t
cd /tmp/t && npm install && npx tsc --noEmit
```

Do this for viem, ethers, solana, and hardhat. "It generated files" is not the test.

## Maintenance

When a product changes:

1. Update the `references/` file first — it is where depth lives.
2. Update the SKILL.md section only if the quick-setup snippet or a headline fact changed.
3. Update `last_verified` above.
4. Re-check anything marked `coverage: partial` or `stub` before a release.
