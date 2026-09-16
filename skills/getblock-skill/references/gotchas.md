# Gotchas

Every entry costs real debugging time. Grouped by product area.

## Node access, endpoints, cost

### Endpoints and auth

1. **Tokens cannot go in headers.** URL path only. Library defaults that expect an API-key
   header need the token baked into the RPC URL.
2. **Tokens are region-bound.** A valid token on the wrong regional host returns `401
   Unknown token`, identical to a typo. Check the host before rolling the token.
3. **The trailing slash is part of the issued URL.** Copy it exactly.
4. **One token per protocol × network × API × mode × region.** Mainnet JSON-RPC, mainnet
   WebSocket, and a testnet are three tokens, and the Free plan allows two.
5. **Opening the endpoint in a browser returns `-32600`.** It is a `GET`; JSON-RPC needs
   `POST`. The endpoint is fine.
6. **Compliance products use a different auth model entirely** — `services.getblock.io`,
   bearer header, separate keys. Do not carry node habits across.

### Cost

7. **A CU is not a request.** Cheapest Ethereum call is 20 CU. Free's 50,000 CU/day is
   2,500 `eth_blockNumber` calls, not 50,000 requests.
8. **The archive modifier applies to every request on an archive endpoint**, including
   ones needing no history. Pointing all traffic at archive silently doubles the bill.
9. **Chain multipliers span 30×** — Bitcoin 10, Moonbeam and Sei 300. The same code costs
   wildly different amounts per chain.
10. **Plan CUs do not carry over**; top-up CUs do, while the subscription stays active.
    Free CUs reset daily and Free cannot top up at all.
11. **CU is pooled across every shared endpoint on the account.** One runaway script
    starves everything else. Separate endpoints per environment at least give you
    attribution.
12. **Polling is almost always the reason a bill is high.** A 1-second Ethereum poll is
    1.73M CU/day on its own. Use WebSocket subscriptions.
13. **Pro and Premium have the same 800 RPS.** Upgrading between them for throughput buys
    nothing — that is the Limitless/Dedicated decision point.
14. **Credits are non-refundable and non-transferable**, and cannot move between accounts.
15. **Underfunded crypto gas fails the payment and does not activate the plan.** Overfund.

### Requests

16. **`eth_getLogs` has a 1,500-block range limit per call, and exceeding it returns HTTP
    403 with a plain JSON body — not a JSON-RPC `-32005`.** Clients that only parse
    JSON-RPC error objects mis-report this as a transport failure. Parse both shapes and
    chunk the range.
17. **Block-number params are hex**, not decimal. `-32602` usually means this.
18. **Never retry a 401.** It is configuration, and the retry loop hides the real cause.
19. **Batch requests are still billed per call.** Batching saves round trips and helps with
    RPS, not CU.

### Availability

20. **Archive is not offered on every network.** Check `get_protocol` or the dashboard;
    testnets frequently have full only.
21. **Add-on availability is per-network, not per-protocol.** Ethereum mainnet has the MEV
    add-ons; Sepolia and Hoodi have none.
22. **The docs list six add-ons; the Admin API exposes three.** `list_addons` returns only
    Blockbook, MEV Protected, and MEV Protected Relay — the shared-node catalogue, and the
    only values `create_token` accepts. Beacon API, ERC-4337, Overlay Methods, and
    Yellowstone are configurator-only on a dedicated node. Do not promise them to a
    shared-plan user.
23. **Add-ons and extra services are different catalogues.** The nine extra services
    (Analytics, Failover, Custom URL, Ingress Proxy, IP Allowlist, Nonstandard Client,
    Shreds, Unified Multichain, Zero-Hop) are chain-agnostic and dedicated-node only.
    Shreds is an extra service, not an add-on, despite being Solana-specific.
24. **Zero-Hop and Automatic RPC Failover cancel each other out.** One removes the routing
    layer the other depends on. Never enable both.
25. **Blockbook REST and Blockbook WS are separate endpoints.** Provisioning one does not
    give you the other, so a "missing" subscription is usually a missing WS endpoint.
26. **Overlay Methods replaces the dedicated node.** It is a custom Oregon `reth` build,
    not a toggle added alongside an existing node.
27. **Not every chain offers both performance tiers** on dedicated nodes.

### Agent behaviour

28. **`create_token` and `delete_token` are real account writes.** Confirm specifics
    first; "set me up for Ethereum" does not specify network, mode, or region — and
    archive mode is a permanent 2× decision.
29. **Region defaults to `eu-central-1`.** Silently accepting that default for a user in
    Lagos, São Paulo, or Singapore is a latency bug you introduced.
30. **Never invent a method multiplier.** Only a sample is published. Unknown methods go to
    `https://getblock.io/pricing/compute-units/`.

## Risk & Compliance

### Keys and routing

1. **Two products, two keys.** Crypto AML keys come from Dashboard → Settings → API Keys.
   Address Audit keys come from Products → Address Audit → API Key tab. They are not
   interchangeable. A 401 on a request you are sure is correct is almost always this.
2. **Network casing differs by product.** AML takes lowercase (`eth`, `trx`) and is
   case-insensitive. Address Audit examples use uppercase (`ETH`, `BNB`, `POLY`, `TRON`,
   `BASE`). Normalise per product; do not share one constant.
3. **`POLY`, not `POLYGON` or `MATIC`.** And Polygon exists on Wallet Risk and Rug Pull
   only — routing it to Wallet Audit returns 400.
4. **Wallet Audit covers 3 networks, Wallet Risk covers 5.** Same key, same body shape,
   different coverage. Check before you route.

### Request bodies

5. **Rug Pull uses `contract_address`.** Everything else uses `address`. snake_case in a
   payload that is otherwise camelCase.
6. **AML tx-check needs an explicit `asset` on ETH and TRON.** Omit it and you screen the
   native transfer, not the USDT payment you care about. The check will succeed and the
   answer will be about the wrong thing — the worst kind of bug.
7. **The AML wallet endpoint rejects an `asset` parameter.** It screens all assets.

### Response parsing

8. **`probabilityFraud` is a string.** `"0.9329851866"`. `probabilityFraud > 0.5` compares
   strings and is wrong in ways that look right for some values. Always `parseFloat`.
9. **Rug Pull's `forensic_details` are numbers; Wallet Risk's are strings.** `0` vs `"0"`.
   A shared helper across both will misbehave. Normalise at the boundary.
10. **`segmentInfo` is a JSON string inside JSON.** `JSON.parse` it. The commonest Wallet
    Audit parse failure.
11. **`data_source` lives inside `forensic_details` but is not a flag.** It is free text
    and often `""`. Iterating the object looking for `"1"` must skip it.
12. **`isSanctioned: false` with null fields means checked and clear**, not unchecked.
    Do not render it as "no sanctions data available".
13. **`owner_address: null` in Rug Pull means ownership was renounced** — a positive
    signal, not missing data.
14. **Rug Pull `status` has five possible values**, not three: `Fraud`, `Not Fraud`,
    `Investable`, `Not Investable`, `Safe`. A three-case switch silently falls through.
15. **AML responses omit optional fields entirely.** Missing `owners`, `flags`, `cluster`,
    or `reportId` means no public data for that field — not a failed check, and not a
    reason to null out the score.
16. **AML tx-check does not echo `tx`, `network`, or `asset`.** Store the request or the
    audit record is meaningless.
17. **Headline field names differ between the two AML endpoints.** Wallet returns
    `overallRiskScore`; transaction returns `riskScore`.

### Scoring

18. **Polarity.** `probabilityFraud`, `overallRiskScore`, and `riskScore` are all *risk* —
    higher is worse. Predicted Trust is the inverse and is **not in any response**; you
    compute it. See `risk-scoring.md`.
19. **`probabilityFraud === 1.0` is usually a hard override, not model certainty.** Any
    single forensic flag forces it to 1.0 without invoking the model. Name the flag in the
    UI.
20. **Exposure `share` is not a risk contribution.** It is a share of the exposure
    composition. Never render it as "this category added N points".
21. **Never average shares to reconstruct the headline score.** The engine combines 30+
    weighted signals with rule-based checks and ML. It is not a mean.
22. **GetBlock publishes no bands for AML `overallRiskScore`.** Trust-score bands
    (80/50/0) are documented; AML thresholds are yours to choose and label as policy.

### Coverage and limits

23. **Wallet Risk and Wallet Audit do not support contract addresses.** EOAs only. Pass a
    contract and the answer is noise. Use Rug Pull for contracts.
24. **Wallet Risk needs 10–15 transactions** for a reliable predictive score. Fresh wallets
    return `status: "New Address"` — that is not a pass and not a fail. Route it to your
    medium/review band, never to allow.
25. **Bitcoin, Litecoin, and Bitcoin Cash are Crypto AML only.** No Address Audit coverage.
26. **Address Audit: 5 free requests per day, then $0.20 each** from the prepaid balance.
    A naive retry loop on a 502 is real money. Cap retries.
27. **402 means the prepaid balance is empty.** Not retryable. Alert an operator. Decide
    fail-open vs fail-closed explicitly.
28. **Rate limits are unpublished.** Assume they exist. Low concurrency, exponential
    backoff, and ask support before a backfill.

### Docs

29. **The live AML page currently contradicts itself on the tx-check response.** It shows
    both a camelCase schema (`riskScore`, `counterparties`, `activityExposure`) and a
    duplicated snake_case one (`risk_score`, `addresses_in`, `addresses_out`, `risk_tags`),
    and a "Reading the score" note citing `overall_risk_score` and `calculation_uid` that
    match neither. **Verify against a live response before building a parser.** The SDK
    normalises both.
30. **The cURL examples on the Address Audit reference pages do not run as written**
    (`-- header` with a space, a stray comma after the Authorization value). The Rust tabs
    do not compile (`.header("Authorization: "Bearer KEY")`). Use the SDK or the
    corrected examples in `api-reference.md`.
31. **The Wallet Risk page's own metadata describes it as `/wallet-audit/check`** and the
    API Reference quickstart labels that same path "auditing a wallet address". The path is
    correct; the label is misleading. `check` = fast risk, `audit` = full profile.
