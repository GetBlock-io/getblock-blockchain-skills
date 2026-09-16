# Account API (programmatic provisioning)

GetBlock exposes an admin surface for managing tokens and reading the catalogue. Where
it is available as an MCP server, the tools are:

| Tool | Purpose | Side effects |
| --- | --- | --- |
| `list_protocols` | Chains available on shared nodes. `based_on: "eth"` filters to EVM. | read |
| `get_protocol` | One protocol's networks, sync modes, APIs, add-ons — **the valid values for token creation** | read |
| `list_addons` | Shared-node add-on catalogue with supported protocols | read |
| `list_tokens` | The account's tokens with ready-to-use endpoint URLs | read |
| `list_dedicated_nodes` / `list_limitless_nodes` | The account's nodes, with the APIs and add-ons each supports | read |
| `list_subscriptions` / `get_subscription` | Current plan, add-ons, request packages | read |
| `get_balance` | CU and credit balances | read |
| `create_token` | Create a shared token, returns its endpoint URL | **write** |
| `create_dedicated_token` / `create_limitless_token` | Token bound to one of the account's nodes | **write** |
| `rotate_token` | Replace a token, same configuration | **write** |
| `delete_token` | Remove a token | **write, destructive** |

## Always call `get_protocol` before creating a token

Valid values are not guessable and vary by network within the same protocol.

```json
get_protocol("eth") →
{
  "id": "eth", "name": "Ethereum",
  "networks": [
    { "id": "mainnet", "modes": ["archive","full"],
      "apis": ["graphql","json-rpc","ws"],
      "addons": ["mevprotected","mevprotectedrelay"] },
    { "id": "sepolia", "modes": ["full"], "apis": ["graphql","json-rpc","ws"], "addons": [] },
    { "id": "hoodi",   "modes": ["full"], "apis": ["ws","graphql","json-rpc"], "addons": [] }
  ]
}
```

Read off it: mainnet has archive, the testnets do not; only mainnet carries the MEV
add-ons. Guessing `archive` on Sepolia fails, and guessing an add-on on a testnet fails.

`create_token` takes `protocol`, `network`, `api` (required) plus `mode` (defaults to
`full`), `region` (defaults to `eu-central-1`), and `addon`.

## Rules for agent-driven provisioning

Token creation and deletion are real account writes with billing and security
consequences. They are not safe to infer from an ambiguous request.

1. **Confirm before creating.** State the protocol, network, API, mode, and region, and
   wait for a yes. "Set me up for Ethereum" does not specify mainnet vs Sepolia, full vs
   archive, or region — and archive costs 2× forever.
2. **Never delete without an explicit, specific instruction.** Deleting a token breaks
   whatever is using it, and you cannot see what that is.
3. **Check the token budget first.** Plans cap access tokens (Free allows 2). Creating
   tokens until the cap is hit leaves no room for the endpoint the user actually needs.
4. **Treat a returned token as a live credential.** Do not write it into a file the user
   did not ask for, do not echo it into a shared log, and do not commit it.
5. **Region defaults to `eu-central-1`.** If the user is not in Europe, that default is a
   latency decision made by accident. Ask.
6. **Prefer `rotate_token` to delete-then-create** when replacing a compromised token —
   it keeps the configuration and is one step instead of two.

## Reading the catalogue is always safe

The read tools are the right way to answer "which chains do you support", "does GetBlock
have archive for X", and "is Yellowstone available on my plan" — better than the docs,
because they reflect the account and the live catalogue rather than a page that may lag.

Prefer them over guessing from a chain list, and prefer them over the docs when the two
disagree.
