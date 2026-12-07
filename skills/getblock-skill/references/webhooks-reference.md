# Webhooks

GetBlock sends an HTTPS request to the user's server when something happens on-chain. Docs:
`https://docs.getblock.io/webhooks/overview`.

**Network:** Ethereum mainnet (`chain: "eth"`, `network: "mainnet"`). Check the docs for others.

**API:** `https://public-api.getblock.io/api/v1`, with `Authorization: Bearer <account API key>`.
The MCP server has no webhook tools, so use the API or the dashboard.

| Request | Does |
| --- | --- |
| `GET /webhooks/limits` | Plan limits and usage |
| `POST /webhooks` | Creates one. The answer holds `secret`, **shown once** |
| `PATCH /webhooks/{id}` | Changes the URL, filters, phases, or depth |
| `POST /webhooks/{id}/test` | Sends a free test event |
| `POST /webhooks/{id}/resume` | Restarts a paused webhook |
| `DELETE /webhooks/{id}` | Deletes it |
| `POST /address-lists` | Creates a list: `{name, addresses}` |
| `PUT /address-lists/{id}/entries` | Replaces every address in it |
| `DELETE /address-lists/{id}` | Works only after no webhook uses the list |

## Create one

USDC and USDT arriving at the addresses in a list:

```json
{
  "name": "deposits",
  "chain": "eth",
  "network": "mainnet",
  "trigger_type": "address_activity",
  "phases": ["unconfirmed", "confirmed"],
  "confirm_depth": 96,
  "target_url": "https://pay.example.com/webhooks/getblock",
  "filters": { "all": [
    { "type": "contract", "in": ["0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0xdac17f958d2ee523a2206206994597c13d831ec7"] },
    { "type": "topic", "position": 0, "in": ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"] },
    { "type": "address", "dir": "in", "list_refs": ["al_..."] }
  ] }
}
```

| `trigger_type` | Fires on | The filter must include |
| --- | --- | --- |
| `address_activity` | Any ETH or token activity of an address | An `address` leaf |
| `log_event` | A contract event | A `contract` or `topic` leaf |
| `tx_confirmation` | A matching transaction reaching `confirm_depth` | Any leaf |

**To watch addresses, use `address_activity`, also for token transfers.** Add the token contracts
to the filter, or it also fires for spam tokens, and every delivery is billed.

To also get ETH transfers without spam tokens, accept either a listed token or anything that is not
a token event. Working filter: `templates/wallet-monitor/scripts/webhook.ts`. An ETH transfer arrives
with the transaction in `raw`, not a log. Failed and zero-value transactions are delivered too, so
check the receipt and the amount.

**Use `address` leaves with `address_activity`, not with `log_event`.** With `log_event`, match an
address as a topic instead: `position: 2` is the receiver of a `Transfer`, padded to 32 bytes.

`confirm_depth` is 2 to 96. **After creating a webhook, allow about 2 minutes for it to
start, then confirm that a real event arrives.** A test
event skips the filter, so it does not prove the filter works.

## Receive it

Each request carries one event: `eventId`, `type`, `confirmed`, `removed`, `block`, `raw`, and
`decoded` for ERC-20 transfers. Numbers are hex.

- **Verify `X-GetBlock-Signature: t=<unix>,v1=<hex>`.** `v1` is
  `HMAC-SHA256(secret, "<t>." + raw body)`. Use the raw bytes, compare in constant time, reject
  a `t` more than 300 seconds off, and accept any matching `v1`: there are two while a secret is
  rotated. Working code: `templates/crypto-payment-backend/src/signature.ts`.
- **Save the event, answer 2xx within 15 seconds, then process it.**
- **Expect repeats, in any order.** Deduplicate on `eventId` plus the phase.
- **`removed: true` means a reorg undid the event.** It is sent only with the `unconfirmed` phase.
- **Test events** have `:test:` in `eventId`. Never treat one as real.

## When delivery fails

GetBlock tries 8 times over about 52 minutes. After 30 minutes of failures it pauses the webhook,
and someone must resume it. **Events missed while paused are never sent.** If missing one matters,
also read the chain on a schedule with `eth_getLogs`, up to 1,500 blocks per call.

## Cost and limits

Each delivery attempt is 25 CU, so both phases cost 50 CU per event. Test events are free.

| Plan | Webhooks | Addresses | Events per second |
| --- | --- | --- | --- |
| Free | 1 | 10 | 1 |
| Starter | 10 | 100,000 | 5 |

For other plans, call `GET /webhooks/limits`.
