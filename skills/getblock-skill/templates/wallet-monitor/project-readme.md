# Wallet monitor starter

Watches Ethereum wallets and sends an alert to Slack, Discord, or any URL when ETH, USDC, or
USDT moves in or out.

**Watch only.** It needs public addresses, never a private key, and it cannot move or block funds.

```
OUT: 200 USDT
From: Treasury (0x1234...abcd)
To: 0x...
Risk of the other party: low
https://etherscan.io/tx/0x...
```

## Run it

Needs Node.js 22.13 or later.

```bash
cp .env.example .env    # add your endpoint URL, account API key, and alert URL
npm install
npm run check           # tests everything with real past transfers
```

Then go live:

1. Put the wallets in `wallets.txt`, one per line, each with a label:
   `0x1234... Treasury`
2. Make the app reachable at a public `https` URL that forwards to port 8787.
3. Create the webhook. This also saves its signing secret in `.env`:

   ```bash
   npm run webhook -- create https://monitor.example.com
   ```

4. Start the app, then send a free test event from a second terminal:

   ```bash
   npm start
   npm run webhook -- test    # you should receive a test alert
   ```

5. Wait about 2 minutes for the webhook to start, then make one small transfer to confirm that a
   real alert arrives.

| To change | Edit | Then |
| --- | --- | --- |
| Wallets | `wallets.txt` | Run `create` again and restart |
| Tokens | `src/assets.ts` | Run `npm run check`, run `create` again, and restart |
| Minimum amounts | `src/assets.ts` | Restart |
| Alert text or destination | `src/alerts.ts` | Restart |

`npm run webhook -- delete` removes the webhook and its address list.

## Risk checks

Set `RISK_CHECKS_PER_DAY` to add a risk result for the other party. It is off by default.
GetBlock includes 5 checks a day for free, then bills $0.20 each, so `5` normally costs nothing.
Results are reused for 24 hours. Contracts are not checked. A result is a signal, not proof.

## Good to know

- **Alerts are sent as soon as a transfer is in a block.** If the network undoes it, you get a
  second alert marked `REVERSED`.
- **ETH sent by a contract is not detected,** such as a withdrawal from some apps or a smart
  wallet. Only ETH sent directly by a transaction is.
- **Other tokens, NFTs, and other networks are not watched.**
- **Missed token transfers are recovered.** Every `SCAN_MINUTES`, the app reads the chain itself.
  Missed ETH transfers cannot be found this way, so you get a warning if the webhook stops.
- **Watch the monitor too.** If the app is down, it cannot warn you. Point an uptime service at
  `/health`, which returns 503 when something is wrong.
- **Cost:** 25 CU for each delivery, including your wallets' own contract calls, and about 6,000
  to 10,000 CU a day for the scan.
- **An alert can arrive twice** after a crash, but it is not lost.
- **Run one copy of the app.** The database is a local file.
