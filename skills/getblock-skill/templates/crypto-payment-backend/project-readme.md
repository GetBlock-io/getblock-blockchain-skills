# Crypto payment backend starter

Accepts USDC and USDT payments on Ethereum. It gives each invoice its own address, watches for
the payment, screens it, and marks the invoice as paid.

**Receive only.** Payments go straight to your own wallet addresses. The app never holds a
private key and cannot send, refund, or move funds.

## Run it

Needs Node.js 22.13 or later.

```bash
cp .env.example .env    # add your endpoint URL and account API key
npm install
npm run check           # tests everything with real past payments; needs no funds
```

Then go live:

1. Put your receiving addresses in `addresses.txt`, one per line. **Use addresses from a wallet
   you control.** Each invoice uses up one address for good.
2. Make the app reachable at a public `https` URL that forwards to port 8787.
3. Create the webhook. This also saves the signing secret and an `APP_API_KEY` in `.env`:

   ```bash
   npm run webhook -- create https://pay.example.com
   ```

4. Start the app, then send a free test event from a second terminal:

   ```bash
   npm start
   npm run webhook -- test    # the app logs "Test event received"
   ```

5. Wait about 2 minutes for the webhook to start, then pay one small invoice yourself before
   you accept customers.

After adding addresses, or to change the URL, run `create` again and restart the app.
`npm run webhook -- delete` removes the webhook and its address list.

## Use it

Call it from your own backend. Never put `APP_API_KEY` in a web page.

```bash
curl -X POST http://127.0.0.1:8787/invoices \
  -H "Authorization: Bearer $APP_API_KEY" \
  -d '{"id": "order-1001", "token": "USDC", "amount": "25.00"}'
```

Show the customer `payTo`, `amount`, `token`, and the network (Ethereum). Sending the same `id`
again returns the same invoice.

| Request | Does |
| --- | --- |
| `POST /invoices` | Creates an invoice |
| `GET /invoices/:id` | Shows its status and payments |
| `POST /invoices/:id/approve` | Accepts the payments that are held for review |
| `POST /invoices/:id/rescreen` | Screens again after a failed screening. Billed again |
| `GET /health` | Returns 503 when the app cannot read the chain |

| Status | Meaning |
| --- | --- |
| `open` | Nothing received yet |
| `pending` | Seen, but not confirmed or screened. **Do not ship yet** |
| `paid` | Confirmed and accepted. `overpaid` shows any extra |
| `underpaid` | Confirmed, but less than the amount |
| `review` | A person must decide: high risk, screening failed, late, or the wrong token |
| `expired` | Nothing arrived in time |

Put your own code, such as shipping an order, in `src/on-status-change.ts`.

## Good to know

- **Confirmation takes about 20 minutes.** `CONFIRMATIONS=96` is the safest setting. A lower
  number is faster, but a paid invoice can then go back to unpaid if the chain reorganizes, and
  very new payments cannot be screened yet, so they wait for review.
- **Screening is billed for each payment.** One check cost $0.40 in December 2026. A payment is
  screened only when it can complete an invoice. Set `SCREENING=off` to skip it.
- **Each payment costs 50 CU in webhook deliveries,** plus a few hundred CU at most to verify
  it. The scan uses about 6,000 CU a day when no payments arrive.
- **Missed deliveries are recovered.** Every `SCAN_MINUTES`, the app reads the chain itself.
- **Approving accepts the risk.** In the wrong-token case it counts 1 USDT as 1 USDC.
- **Payments on other networks or in other tokens are not detected.** Tell your customers.
- **Back up `payments.db`.** It records which address belongs to which invoice.
- **Run one copy of the app.** The database is a local file.
