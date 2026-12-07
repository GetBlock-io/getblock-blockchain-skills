# Blueprint: Wallet Monitor

Watches Ethereum wallets and sends an alert to Slack, Discord, or any URL when funds move.
**Watch only: it needs public addresses, never a private key, and cannot move or block funds.**

Call the result a *starter*, not "production-ready". Follow the steps in
[SKILL.md §0](../SKILL.md#0-build-a-solution). This file supplies the monitoring decisions.

## Products

| Need | Product | Required |
| --- | --- | --- |
| Know when funds move | Webhooks ([reference](../references/webhooks-reference.md)) | Yes |
| Skip failed transactions and find missed transfers | Shared node, `json-rpc`, Ethereum mainnet | Yes |
| Rate the other party | Wallet Risk (Address Audit) | No, off by default |

Any plan works. The Free plan allows 1 webhook and 10 wallets. Starter allows 100,000.

## Defaults

| Decision | Default |
| --- | --- |
| Network | Ethereum mainnet. The starter supports no other network |
| Assets | ETH, USDC, and USDT, each with a minimum amount |
| Speed | As soon as a transfer is in a block, with a correction if it is undone |
| Alerts | Printed only, until the user sets `ALERT_URL` |

Ask only what cannot be inferred: which wallets, and where alerts should go. If the user wants to
accept payments rather than watch wallets, use
[crypto-payment-backend.md](crypto-payment-backend.md).

## GetBlock setup

1. **Token.** Reuse a match from `list_tokens(protocol="eth", network="mainnet")`, or call
   `create_token` after approval. Set `GETBLOCK_RPC_URL`.
2. **Secrets.** The user pastes `GETBLOCK_API_KEY` (the account API key) and `ALERT_URL` into
   `.env`. Anyone with a Slack or Discord URL can post to that channel. Never ask for either in
   the chat, and never print them.
3. **Wallets.** The user's public addresses go in `wallets.txt`, each with a label.
4. **Public URL.** Webhooks need a public `https` domain. For a local test the user can run a
   tunnel. Opening one exposes the app to the internet, so get approval first.

List these in the plan: the token, one webhook, one address list, and what the user must do.

## Running cost

| Item | Cost |
| --- | --- |
| Each delivery | 25 CU, plus 20 CU to check an ETH transfer |
| The safety scan | About 6,000 to 10,000 CU a day with the default settings |
| Risk checks | 5 a day free, then $0.20 each. `RISK_CHECKS_PER_DAY` is the limit |

Never raise `RISK_CHECKS_PER_DAY` above 5 without asking. Exchange and trading wallets can make
thousands of transfers a day: estimate the CU before adding one.

## Build it

**Use the starter. Do not write this from scratch.**

```bash
scripts/setup_project.py --solution wallet-monitor --dir wallet-monitor
cd wallet-monitor
cp .env.example .env    # add the endpoint URL, account API key, and alert URL
npm install
npm run check           # needs no funds, webhook, or public URL
```

It needs Node.js 22.13 or later. Get `npm run check` passing **before** changing anything. Then,
with the wallets and the public URL ready:

```bash
npm run webhook -- create https://monitor.example.com
npm start
npm run webhook -- test    # in a second terminal; free
```

```
webhook → save → worth an alert? → risk check (optional) → alert
```

| The user wants | Change |
| --- | --- |
| More wallets | `wallets.txt`, then run `create` again and restart |
| More tokens | `src/assets.ts`, then run the check, run `create` again, and restart |
| Other minimum amounts | `src/assets.ts` |
| Another alert format or destination | `src/alerts.ts` |

### Rules to keep when changing it

- **Verify the signature on the raw body,** before parsing it.
- **Save the event before answering 200,** and keep an alert until it is sent.
- **Keep the asset list and the minimums.** Without them, fake tokens and tiny scam transfers
  raise alerts.
- **Show unknown addresses in full.** Scammers create look-alikes with the same first and last
  characters.
- **Check that an ETH transaction succeeded.** A failed one is delivered too.
- **Keep the webhook status warning.** A monitor that stops silently is worse than none.
- **Never show a failed or missing risk check as low risk.**
- **Add no signing or sending code.**

**Tell the user two limits of the starter.** It does not see ETH sent by a contract, and it cannot
recover ETH transfers missed while the webhook was down.

## Done checklist

`npm run check` replays real past transfers through a temporary copy of the app and exits with an
error if anything fails. Show the user the output. It covers:

- The project type-checks, the endpoint verifies, and the asset list matches the chain
- Forged, changed, and old deliveries are rejected
- ETH and token transfers raise one alert each, and repeats raise none
- Failed transactions, tiny amounts, and unlisted tokens raise none
- A reorganized transfer is corrected
- Alerts survive an outage and a restart, and a missed token transfer is found
- A paused webhook raises a warning
- Risk checks stop at the daily limit
- No credential is in source, and no code can send funds

`npm run check -- --risk` adds one real risk check. It can be billed, so ask first.

Then prove the live path:

1. `/health` returns `"ok": true`.
2. `npm run webhook -- test` sends a test alert to the user's channel.
3. After about 2 minutes, a real transfer raises an alert. The user makes a small one, or waits.

Report any step that was not done, and say the work is **incomplete** until it is. Never weaken
a check to make it pass.

## If the user asks to stop or reverse a transfer

This blueprint only watches. A confirmed transfer cannot be reversed, and blocking one needs
controls in the wallet itself, such as a multisig or a spending limit.
