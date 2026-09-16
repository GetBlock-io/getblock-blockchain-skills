# Integration Patterns

Where you screen matters more than how you screen. Pick a pattern here rather than
inventing one.

## Pattern 0 — the constraint everything else follows from

**Solidity cannot call an HTTP API.** All five endpoints are off-chain calls. There is no
version of this where a contract screens an address at execution time without an oracle.

Anything claiming "on-chain AML" is either using a pre-populated on-chain list (Pattern 4)
or is wrong. Say which one you are doing.

---

## Pattern 1 — Pre-transaction gate

The default. Screen the counterparty before signing, in the client or a thin backend.

```
user clicks Send
   ↓
walletRisk(recipient)          ~100 ms
   ↓
allow  → sign & broadcast
review → confirm dialog naming the flag
block  → refuse, explain, offer appeal path
```

Good for: payments, payouts, withdrawals, wallet-connect, point of sale.

Rules:
- **Never screen from the browser with a raw API key.** Proxy through your own endpoint.
  The key is billable and any user can read a client bundle.
- Budget for failure. Decide now whether an API outage fails open or closed, and make it a
  named config value (`ON_SCREENING_ERROR: "allow" | "block"`), not an accident of a
  try/catch.
- Screen the address you are actually paying, after ENS resolution — not the ENS name.

## Pattern 2 — Contract-interaction gate

Before an `approve`, a swap, or an LP deposit, screen the **contract**, not the user.

```
user selects token
   ↓
rugPull(tokenAddress)
   ↓
forensic_details.privilege_withdraw == 1  → loud warning
forensic_details.is_open_source   == 0    → loud warning
owner_type == "eoa" && blacklist  == 1    → loud warning
   ↓
show findings, let the user proceed with informed consent
```

Prefer warning to blocking here. Users have a legitimate right to interact with risky
contracts with their own funds; a wallet that silently blocks loses trust fast. Show the
specific findings and let them decide.

`is_proxy: 1` is not inherently bad — most serious protocols use proxies. It means the
logic can change. Word it that way.

## Pattern 3 — Pre-deploy gate (CI)

Screen before a deployment writes anything to a chain.

```
forge script / hardhat deploy
   ↓  (pre-hook)
walletRisk(deployerAddress)
walletRisk(each address in constructor args)
rugPull(each external contract dependency)
   ↓
any block → exit 1, deployment never runs
```

Catches the case where a treasury, multisig signer, or fee recipient address has been
flagged since the last deploy. Runs in CI, costs a handful of requests, and is the cheapest
screening you will ever add.

Both the `hardhat` and `foundry` templates ship this.

## Pattern 4 — On-chain denylist, populated off-chain

When enforcement genuinely has to happen in a contract.

```
keeper (cron)                          contract
  screen address batch        →        ComplianceGate.setBlocked(addr, true)
                                          ↓
                              YourContract.transfer()
                                → require(!gate.isBlocked(to))
```

Honest trade-offs, and put them in the contract header, not just the README:

- The list is **public**. Every blocked address is visible forever. That is a real
  disclosure with real consequences for the people on it.
- It is **centralised**. Whoever holds the keeper key can block anyone. Use a timelock and
  a multisig, or do not ship it.
- It is **stale by design**. Freshness equals your keeper interval, and scores move.
- It costs gas per update. Batch writes, and only write on transition, not on every run.

Include an appeal path. A denylist with no way off it is a liability.

## Pattern 5 — Batch screening / backfill

Screening an existing user base or transaction history.

- Rate limits are unpublished for these endpoints. Start at low concurrency (2–4), watch
  for 429 and 502, back off exponentially. Ask support for your ceiling before a large run.
- Address Audit gives 5 free requests per day, then $0.20 each. A 50,000-address backfill
  is roughly $10,000. **Compute and show the cost estimate before the run starts.** Do not
  let a script quietly drain a prepaid balance.
- Deduplicate first. `checked_times` in the response shows the address has been screened
  before — often it already exists in your own store.
- Checkpoint to disk. A backfill that dies at 80% and restarts from zero pays twice.
- 402 means the balance ran out mid-run. Halt, alert, resume — do not treat it as a per-row
  failure and burn through retries.

## Pattern 6 — Tiered escalation

Latency and cost control together.

```
walletRisk(addr)                          ~100 ms, every address
  ├─ trust ≥ 80  and no flags  → allow, done
  ├─ any forensic flag         → block, done
  └─ trust 50-79 or "New Address"
        ↓
     amlWalletCheck(addr)                 ~2 s, only the ambiguous slice
        ↓ full exposure breakdown + reportId
     human review queue
```

Most traffic resolves at the fast, cheap tier. The expensive, auditable check runs only
where it changes the outcome. This is also the pattern that produces a defensible record
exactly where you need one.

---

## Cross-cutting

**Caching.** Key on `(product, network, address)`. TTL by flow: 60 s for a payment, 1 h
for onboarding, 24 h for analytics. Cache the full response, not just the verdict — you
will need the flags to explain a decision. Never cache 402 or 502.

**The audit record.** Store, for every decision:

```ts
{
  address, network, product,            // what was screened
  rawScore, verdict, reasons,           // what came back and what you did
  reportId,                             // AML only — the vendor's record id
  requestPayload,                       // AML tx-check does NOT echo tx/network/asset
  policyVersion,                        // which thresholds were in force
  screenedAt, decidedAt
}
```

`policyVersion` is the field people forget and then desperately want. When you change
thresholds, old decisions must still be explainable under the rules that applied then.

**Failure modes.** 400 and 401 are bugs — fix, never retry. 402 is operational — alert a
human. 502 is transient — retry with jitter. Timeouts on Wallet Audit are expected; it
takes seconds by design. Do not set a 1 s timeout and then blame the API.

**Privacy.** You are sending user addresses to a third party and storing risk verdicts
about identifiable people. Put that in your privacy policy, set a retention period, and
make sure whoever owns compliance at your company knows the integration exists.
