# Errors and Diagnosis

Diagnose in this order. The most misleading error is second, and people usually reach for
it last.

## HTTP / connection

| Code | Message | What it actually means |
| --- | --- | --- |
| 401 | Missing token-id | The token segment of the URL is empty, malformed, or has stray characters — a trailing space, a missing token, a placeholder never substituted. Copy the URL from the dashboard exactly as issued. |
| 401 | Unknown token | **Four different causes wear this one message.** See below. |
| 429 | Too many requests | Over the plan's RPS ceiling. Back off; check usage in the dashboard; upgrade if this is steady state rather than a spike. |
| — | Could not resolve host / DNS failure | The request never reached GetBlock. Check the host spelling against `<service>.<region>.getblock.io` and that the region matches the dashboard. |

### `401 Unknown token` — the four causes

In the order worth checking:

1. **Wrong region.** Tokens are region-bound. A perfectly valid `eu-central-1` token
   called against `us-east-1` produces this exact error. Check the region shown for the
   endpoint in the dashboard before touching the token.
2. **Rolled or deleted.** Someone regenerated it. Generate a fresh one.
3. **Typo.** Truncated on copy, or a stray character.
4. **Never issued.** A placeholder that was never replaced.

Cause 1 is the one that burns hours, because the message points at the token and the token
is fine. Check the host before you roll anything.

## JSON-RPC

| Code | Message | Cause |
| ---: | --- | --- |
| -32600 | Invalid Request ("method must be POST") | The request was a `GET`. This is what you get from opening the endpoint URL in a browser — which is the most common way people "test" an endpoint. JSON-RPC requires `POST` with a JSON body. |
| -32601 | Method does not exist / is not available | Method name wrong, or not offered on that chain, or not enabled for that endpoint's API type. Check the chain's method index. |
| -32602 | Invalid argument | Parameters do not match the method's expected shape. Block-number params usually need hex (`0x1449641`), not decimal. |
| -32700 | Parse error | Malformed JSON. Usually a shell-quoting problem in a `curl` example. |

A `-32600` from a browser visit is not a broken endpoint. Point people at the `curl` example in the SKILL.md Node Access section.

## Product-specific errors

The Risk & Compliance products (`services.getblock.io`) use bearer-header auth and a
different taxonomy — 402 for balance, 403 for product access. See
[risk-compliance-reference.md](risk-compliance-reference.md).

GetBlock's RPC surface also returns plain HTTP errors with a JSON body in places where a
JSON-RPC error object might be expected. **Verified example: `eth_getLogs` returns HTTP
403 with a plain JSON error body — not a JSON-RPC `-32005` — when the 1,500-block range
limit per call is exceeded.** A client that only parses JSON-RPC error objects will
mis-report this as a transport failure. Parse both shapes.

## Retry policy

| Condition | Retry? | How |
| --- | --- | --- |
| 429 | yes | Exponential backoff with jitter. Respect `Retry-After` if present. |
| 5xx | yes | Backoff. Transient. |
| Network / timeout | yes | Backoff, capped attempts. |
| 401 (either message) | **no** | Configuration bug. Retrying never fixes it and hides the cause. |
| -32601, -32602, -32700 | **no** | Your request is wrong. |
| 403 range-limit | **no** | Split the range and re-issue. See below. |

Retrying a 401 in a loop is the classic incident: the logs fill with auth failures, nobody
reads the message, and the actual cause — a region mismatch — sits there for a day.

## Diagnosing a dead endpoint, in order

1. Is it a `POST` with `Content-Type: application/json`? (`-32600` says no.)
2. Does the host region match the dashboard for that token? (`401 Unknown token`.)
3. Is the full URL, including the trailing slash, copied exactly? (`401 Missing token-id`.)
4. Is the method offered on this chain and this API type? (`-32601`.)
5. Is the CU balance exhausted or the RPS ceiling hit? (`429`, dashboard.)
6. Only then consider rolling the token.
