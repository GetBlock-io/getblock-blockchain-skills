# GetBlock MCP server (programmatic provisioning)

GetBlock exposes its account API as an MCP server. The skill expects it to be connected
and uses it to read the live catalogue and the user's plan, tokens, and nodes, and to
create endpoints.

## Connecting it

```bash
claude mcp add --transport http getblock https://mcp.getblock.io/v1 \
  --header "Authorization: Bearer <GETBLOCK_API_KEY>"
```

Or in a project `.mcp.json` / any MCP client config:

```json
{
  "mcpServers": {
    "getblock": {
      "type": "http",
      "url": "https://mcp.getblock.io/v1",
      "headers": { "Authorization": "Bearer ${GETBLOCK_API_KEY}" }
    }
  }
}
```

Clients that only speak stdio can bridge it with
`npx -y mcp-remote https://mcp.getblock.io/v1 --header "Authorization: Bearer <KEY>"`.

The key is the **account API key** from the dashboard. It is a different credential from
a node access token (the one in an endpoint URL), and it can create and delete tokens, so
treat it like a password: keep it in an environment variable and never commit a config
that contains it. Tools appear in the next session. In Claude Code they are named
`mcp__<server-name>__<tool>`.

To check whether it is connected, look for `list_tokens` among the available tools. If it
is missing, give the user the command above once and carry on. Never ask them to paste the
key into the chat.

## Tools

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
have archive for X", and "is Yellowstone available on my plan" because they
reflect the account and the live catalogue.

Use them as the final answer on availability, and never guess from a chain list.

## Behaviour that looks like a bug but is not

- **Put shared tokens on the regional host.** Build
  `https://shared.<region>.getblock.io/<id>/` (`wss://` for `ws`) from the `region` and `id`
  in the response, even if the returned `endpoint` shows a different host. The token is
  bound to that region, and guessing the region is the most common self-inflicted `401`.
  For dedicated and Limitless tokens, use `endpoint` as returned.
- **`status: "active"` is not "ready".** A fresh token can report active while the
  endpoint answers "The resource is being deployed". Poll the RPC, not the status.
- **`json-rpc` and `ws` are separate tokens.** A `ws` endpoint rejects HTTP with
  `expected websocket upgrade`.
- **Errors are flattened.** A failed create often surfaces only a status code. A bare
  `502` usually means the region is unavailable for that chain; `403 endpoint limit
  reached` means the plan's token cap.
