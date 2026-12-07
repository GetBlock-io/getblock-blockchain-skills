# Blueprint: Crypto Payment Backend

A backend that accepts USDC and USDT on Ethereum. It gives each invoice its own address,
watches for the payment, screens it, and marks the invoice as paid. **Receive only: it holds no
private key and cannot send, refund, or move funds.**

Call the result a *starter*, not "production-ready". Follow the steps in
[SKILL.md §0](../SKILL.md#0-build-a-solution). This file supplies the payment-specific decisions.

## Products

| Need | Product | Required |
| --- | --- | --- |
| Know when a payment arrives | Webhooks ([reference](../references/webhooks-reference.md)) | Yes |
| Check it on-chain and find missed ones | Shared node, `json-rpc`, Ethereum mainnet | Yes |
| Screen the payment | Crypto AML | On by default. `SCREENING=off` skips it |

Any plan works. The Free plan allows 1 webhook and 10 addresses, so 10 invoices in total: enough
to try it. Starter allows 100,000 addresses.

## Defaults

| Decision | Default |
| --- | --- |
| Network | Ethereum mainnet. The starter supports no other network |
| Tokens | USDC and USDT |
| Confirmations | 96 blocks, about 20 minutes. Lower is faster and less safe |
| Screening | On. A score of 50 or more waits for a person |

If the user needs another network or a native coin, say the starter does not cover it. Check
what Webhooks supports before designing a change.

## GetBlock setup

1. **Token.** Reuse a match from `list_tokens(protocol="eth", network="mainnet")`, or call
   `create_token` after approval. Set `GETBLOCK_RPC_URL`.
2. **Account API key.** The user pastes it into `.env` as `GETBLOCK_API_KEY`. Never ask for it in
   the chat, and never print it or the file.
3. **Receiving addresses.** The user puts public addresses from their own wallet in
   `addresses.txt`. **Never generate addresses or ask for a private key or seed phrase.**
4. **Public URL.** Webhooks need a public `https` domain. For a local test the user can run a
   tunnel. Opening one exposes the app to the internet, so get approval first.

List these in the plan: the token, one webhook, one address list, and what the user must do.

## Running cost

| Item | Cost |
| --- | --- |
| Each payment | 50 CU for two deliveries, plus a few hundred CU at most to verify it |
| The safety scan | About 6,000 CU a day with the default settings |
| Each screening | Billed from credits. $0.40 measured on 2026-12-07; confirm the current price in the dashboard |

## Build it

**Use the starter. Do not write this from scratch.**

```bash
scripts/setup_project.py --solution crypto-payment-backend --dir payments
cd payments
cp .env.example .env    # add the endpoint URL and the account API key
npm install
npm run check           # needs no funds, webhook, or public URL
```

It needs Node.js 22.13 or later. Get `npm run check` passing **before** changing anything. Then,
with the addresses and the public URL ready:

```bash
npm run webhook -- create https://pay.example.com
npm start
npm run webhook -- test    # in a second terminal; free
```

```
webhook → save → check on-chain → screen → invoice status → your code
```

| The user wants | Change |
| --- | --- |
| To ship an order or send an email when paid | `src/on-status-change.ts` |
| Different timing or risk limits | `.env`. After changing `CONFIRMATIONS`, run `create` again |
| More addresses | `addresses.txt`, then run `create` again and restart |

### Rules to keep when changing it

- **Ship only on `paid`, never on `pending`.**
- **Verify the signature on the raw body,** before parsing it.
- **Save the event before answering 200.** GetBlock does not send it again after that.
- **Keep the scan.** Webhook events missed during an outage are not replayed.
- **Count money only after checking it on-chain.**
- **Keep `CONFIRMATIONS=96` while screening is on.** A payment 10 blocks old had no screening data
  yet; payments about 100 blocks old did.
- **Never reuse an address** for another invoice.
- **Keep amounts as whole token units (`bigint`),** never as floating-point numbers.
- **A score without the payer in `counterparties.in` is not a pass.** Hold the payment.
- **Add no signing or sending code.**

## Done checklist

`npm run check` replays real past payments through a temporary copy of the app and exits with an
error if anything fails. Show the user the output. It covers:

- The project type-checks, the endpoint verifies, and the token contracts are correct on-chain
- Forged, changed, and old deliveries are rejected
- A payment goes from `pending` to `paid`, and repeats change nothing
- Reorganized payments stop counting
- Underpaid, late, wrong-token, risky, and unscreened payments are not marked as paid
- A missed payment is found after a restart
- No credential is in source, and no code can send funds

It simulates screening. `npm run check -- --screen` adds one real check, which is billed, so ask
first.

Then prove the live path:

1. `/health` returns `"ok": true`.
2. `npm run webhook -- test` makes the app log `Test event received`.
3. The user pays one small invoice and it becomes `paid`. Only they can do this. The app must not
   log `Found a payment the webhook did not deliver`: that means the webhook is not working.

Report any step that was not done, and say the work is **incomplete** until it is. Never weaken
a check to make it pass.

## If the user asks for refunds, payouts, or moving funds

This blueprint stops at receiving. Say so, and explain that key custody and sending need their
own design and review. Screening results are informational and do not by themselves meet a legal
AML duty.
