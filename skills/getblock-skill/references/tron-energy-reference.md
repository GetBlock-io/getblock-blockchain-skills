# TRON Energy

Programmatic Energy and Bandwidth delegation to any TRON address. Automates fee
optimisation for exchanges, payment services, and dApps.

## Why it exists — the TRON fee model

- **Energy** is the computational resource for executing smart contracts on the TVM.
  Consumed only when calling a contract. 1 Energy ≈ 1 microsecond of TVM computation.
- **There is no free daily Energy allowance.**
- If Energy is insufficient, **TRX is burned** instead, at 1 Energy = 100 SUN
  (0.0001 TRX).

So the trade is: rent Energy, or burn TRX. For anything doing repeated contract calls —
USDT transfers above all — renting is materially cheaper than burning, and that is the
whole pitch. Quantify it against the burn rate rather than asserting savings.

## API

Base URL: `https://services.getblock.io/v1/tron-energy/`

Auth: `Authorization: Bearer YOUR_API_KEY`

Keys are created under **Settings → API**. Copy the key immediately and treat it as a
secret — **anyone holding it can spend the credits on your account.** Never commit it,
never share it in plain text.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/price-estimate` | POST | Real-time price quote |
| `/delegate-energy` | POST | Delegate Energy, 30K–5M, for 5 minutes to 7 days |
| `/delegate-bandwidth` | POST | Purchase and delegate Bandwidth |

### Request

```bash
curl -X POST https://services.getblock.io/v1/tron-energy/delegate-energy \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 6f9c2a1e-3b7d-4c08-9f21-2e5a7c0b1d44" \
  -d '{"target_address": "TUo8...", "volume": 65000, "duration": "1d"}'
```

### Response

```json
{
  "data": {
    "status": "success",
    "target_address": "TUo8...",
    "resource_type": "energy",
    "volume": 65000,
    "duration": "1d",
    "price_usd": "0.79",
    "trx_spent": 3,
    "order_id": "1H76d06176b8",
    "txid": "db47c131876a504ceee32f023a46cf3aa23629362e28c8c272c10ced8f1f27a8",
    "message": "Delegation completed successfully."
  }
}
```

Store `order_id` and `txid` against your own record. `txid` is the on-chain proof of
delegation; `order_id` is what support will ask for.

## Always send an Idempotency-Key

This endpoint spends credits and moves value on-chain. A retried request without an
idempotency key can delegate twice and charge twice. Generate a UUID per logical
delegation — not per HTTP attempt — and reuse it across retries.

This is the single most important rule on this API. A generic HTTP retry wrapper applied
to it without an idempotency key is a money bug.

## Pricing

Paid in **Credits**, calculated live from two inputs:

1. the current TRX/USD exchange rate, and
2. real-time Energy demand on the network.

**You are charged only after the delegation confirms.** A failed order deducts nothing.

Prices fluctuate substantially. Demand follows on-chain activity across Asia, Europe, and
the US, so the price rises and falls as time zones wake and quiet. The swing is large —
calm windows can be around **half** the price of peak hours.

There is **no fixed cheap hour**, because activity shifts between regions. Any advice
along the lines of "delegate at 03:00 UTC" is wrong. The correct pattern:

```
poll /price-estimate  →  compare against your budget threshold  →  delegate when it fits
```

For non-urgent delegation, a price-watching loop with a ceiling is worth building. For
urgent delegation, call `/price-estimate` anyway so the cost is recorded against the order.

## Integration notes

- **Volume bounds:** 30,000 to 5,000,000 Energy. Requests outside that range are rejected.
- **Duration:** 5 minutes to 7 days. Short durations suit burst workloads; a day or more
  suits steady contract traffic.
- Size the delegation from actual Energy consumption per call × expected calls, not from a
  round number. Over-delegating wastes credits; under-delegating falls back to burning TRX
  and silently costs more than the delegation would have.
- `/price-estimate` before `/delegate-energy` should be the default code path, so the quote
  is captured alongside the order for reconciliation.
