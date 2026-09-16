# Choosing a Product

Five endpoints, and the wrong choice is usually a latency or input-type mismatch rather
than a missing feature.

## Decision tree

```
What are you screening?

├─ A CONTRACT address (token, LP, pool)
│  └─ Rug Pull Checker            /v1/rug-pull/check
│     Wallet Risk and Wallet Audit do NOT support contracts.
│
├─ A TRANSACTION that already happened
│  └─ Crypto AML — tx check       /v1/aml/tx-check
│     Pass `asset` explicitly on ETH and TRON.
│
└─ A WALLET (EOA)
   ├─ Latency matters (payment, wallet-connect, point of sale, mint)
   │  └─ Wallet Risk              /v1/wallet-audit/check     < 100 ms
   │
   ├─ You need FATF-aligned exposure, sanctions authorities, clustering,
   │  and an auditable reportId (onboarding, OTC desk, periodic review)
   │  └─ Crypto AML — wallet      /v1/aml/wallet-check       ~ 2 s
   │
   └─ You need to know WHO this wallet is — behaviour, protocols,
      experience, predicted intentions (underwriting, airdrop quality,
      counterparty profiling)
      └─ Wallet Audit             /v1/wallet-audit/audit     several seconds
```

## Wallet Risk vs Wallet Audit

Same product family, same key, same request body. The difference:

| | Wallet Risk | Wallet Audit |
| --- | --- | --- |
| Response time | < 100 ms | several seconds |
| Trust score | yes | yes |
| 18 AML categories | yes | yes |
| Sanctions check | yes | yes |
| Intentions (14 categories) | — | yes |
| Experience / risk profile | — | yes |
| Protocols / categories | — | yes |
| Wallet overview / rank | — | yes |
| Networks | ETH, BNB, Base, Polygon, TRON | ETH, BNB, Base |
| Question it answers | "allow or reject?" | "who is this wallet?" |

Wallet Audit covers fewer networks. Polygon and TRON addresses can only go to Wallet Risk.

## Wallet Risk vs Crypto AML — the one people get wrong

Both screen a wallet. They are not interchangeable.

**Wallet Risk** is a fraud model. It answers "does this wallet behave like a fraudster?"
from on-chain behaviour, with an 18-category AML overlay as a hard override. Fast, binary,
no exposure breakdown, no report ID.

**Crypto AML** is a compliance screen. It answers "where did this money come from and
where did it go?" — exposure composition, sanctions authorities by jurisdiction, FATF
flags, cluster attribution, and a `reportId` you can attach to a decision. Slower, richer,
auditable.

If someone needs to defend a decision to a reviewer later, they need Crypto AML. If they
need to not block a checkout for two seconds, they need Wallet Risk.

Network coverage barely overlaps, which often decides it for you:

| Network | Crypto AML | Wallet Risk | Wallet Audit | Rug Pull |
| --- | :---: | :---: | :---: | :---: |
| Ethereum | ✓ | ✓ | ✓ | ✓ |
| BNB Smart Chain | — | ✓ | ✓ | ✓ |
| Base | — | ✓ | ✓ | ✓ |
| Polygon | — | ✓ | — | ✓ |
| TRON | ✓ | ✓ | — | ✓ |
| Bitcoin | ✓ | — | — | — |
| Litecoin | ✓ | — | — | — |
| Bitcoin Cash | ✓ | — | — | — |

Bitcoin-family screening is Crypto AML only. BNB/Base/Polygon screening is Address Audit
only. Only Ethereum and TRON are covered by both, and TRON only for the fast check.

## Combining them

Layering is normal and usually the right answer.

- **Tiered screening** — Wallet Risk on every address (fast, cheap). Escalate to Crypto
  AML only when the fast check is inconclusive (medium band, or `status: "New Address"`).
  Keeps p99 latency low and cost proportional to actual risk.
- **Swap or approval flow** — Rug Pull on the token contract *and* Wallet Risk on the
  counterparty EOA. They answer different questions about the same trade.
- **Onboarding** — Crypto AML for the auditable record, Wallet Audit for the behavioural
  profile. Run them in parallel; they use different keys and different backends.
