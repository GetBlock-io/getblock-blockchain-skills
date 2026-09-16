# Endpoints and Authentication

## URL shape

```bash
https://shared.<region>.getblock.io/<ACCESS_TOKEN>/
```

| Part | Values |
| --- | --- |
| service | `shared` for shared nodes, `dedicated` for Dedicated, `limitless` for Limitless nodes |
| region | `eu-central-1` (Frankfurt), `us-east-1` (New York), `ap-southeast-1` (Singapore) |
| token | Issued per endpoint. One token = one endpoint = one protocol/network/API combination. |

The trailing slash is part of the issued URL. Keep it.

## The token goes in the path, never a header

GetBlock authenticates from the URL. Access tokens **cannot** be sent in headers.

```bash
# correct
curl -X POST 'https://shared.eu-central-1.getblock.io/<ACCESS_TOKEN>/' \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":"getblock.io"}'

# wrong — this is the Risk & Compliance pattern, not the node pattern
curl -X POST 'https://shared.eu-central-1.getblock.io/' \
  -H 'Authorization: Bearer <ACCESS_TOKEN>'
```

Any library that expects an API key as a header (many EVM tooling defaults) needs the
token baked into the RPC URL instead. There is nothing to configure beyond that.

## Tokens are region-bound

This is the highest-value fact on this page.

A token issued for `eu-central-1` called against `us-east-1` returns **`401 Unknown
token`** — the exact same error as a typo, a rolled token, or a token that never existed.
Developers lose hours here because the error text implicates the token, not the host.

When you see `401 Unknown token` and you are confident the token is current, check the
region shown for that endpoint in the dashboard **before** rolling the token.

Practical consequence: you cannot move traffic between regions by swapping the hostname.
Each region needs its own endpoint and its own token. A multi-region deployment holds a
token per region, keyed by region.

## Token scope

One access token maps to one endpoint, which is one combination of:

protocol (`eth`) × network (`mainnet`, `sepolia`, `hoodi`) × API (`json-rpc`, `ws`,
`graphql`) × mode (`full`, `archive`) × region × optional add-on.

So a project using Ethereum mainnet JSON-RPC, Ethereum mainnet WebSocket, and Sepolia for
tests holds **three** tokens. Plan token counts are per account, and they run out — the
Free plan allows 2.

Valid values per protocol are not guessable. Query them (`get_protocol`) rather than
assuming: Ethereum mainnet supports archive mode, but Sepolia and Hoodi are full-only, and
only mainnet carries the MEV Protected add-ons.

## Rolling and deleting

Dashboard → find the endpoint → three-dot menu → roll (regenerate) or delete.

Rolling affects only that endpoint. Other endpoints and their tokens keep working, which
makes rolling a compromised token cheap — do it immediately rather than investigating
first.

## Storing tokens

The token is the whole credential. There is no second factor, and anyone holding it spends
your CUs.

- Environment variables, never source. A token in a committed `.env` is a live credential
  in git history.
- **Never ship a node token to a browser.** Client-side dApps that call an RPC endpoint
  directly expose the token to every visitor. Proxy through your own backend, or accept
  that the token is public and rate-limit accordingly — but choose deliberately.
- Rotate on staff changes. Rolling is a one-click operation with no blast radius beyond
  the single endpoint.

## Archive mode

Archive endpoints serve historical state. Two things follow:

1. Not every network offers an archive tier. Check the dashboard, or `get_protocol`.
2. **Every request to an archive endpoint costs 2×**, including requests that need no
   historical state at all. See [compute-units-reference.md](compute-units-reference.md).

The correct pattern is two endpoints: a full-node endpoint for normal traffic and an
archive endpoint used only for historical queries. Routing everything through archive
because it "also works" doubles the bill for no benefit — it is the most common avoidable
overspend on the platform.
