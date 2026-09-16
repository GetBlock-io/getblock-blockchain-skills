#!/usr/bin/env node
/**
 * Verify a GetBlock setup before writing application code.
 *
 * Checks the endpoint URL statically first (most failures are visible without a network
 * call), then makes one live request, then tests any product keys found in .env.
 * Failures are mapped onto GetBlock's documented error taxonomy.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

for (const c of [".env", "../.env"]) {
  const p = resolve(process.cwd(), c);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  break;
}

const REGIONS = ["eu-central-1", "us-east-1", "ap-southeast-1"];
let failures = 0;
let checksRun = 0;

/* ------------------------------------------------------------ node endpoint */

const raw = process.argv[2] ?? process.env.GETBLOCK_RPC_URL;

if (!raw) {
  console.log("\n  skip  node endpoint — GETBLOCK_RPC_URL not set");
} else {
  let url;
  try { url = new URL(raw); } catch { url = null; }

  if (!url) {
    console.log(`\n  FAIL  node endpoint — not a valid URL: ${raw}`);
    checksRun++;
    failures++;
  } else {
    let token = url.pathname.split("/").filter(Boolean).pop() ?? "";
    // URL() percent-encodes angle brackets, so <ACCESS_TOKEN> arrives as %3C...%3E.
    try { token = decodeURIComponent(token); } catch { /* keep raw */ }
    const [service, region] = url.hostname.split(".");

    console.log(`\n  endpoint  ${url.hostname}`);
    console.log(`  region    ${REGIONS.includes(region) ? region : "(dedicated / non-standard)"}`);
    console.log(`  token     ${token ? `${token.slice(0, 6)}…${token.slice(-4)}` : "MISSING"}`);

    const bad = [];
    if (!token) bad.push("No access token in the path.");
    if (/^<.*>$/.test(token) || token.toUpperCase().includes("YOUR_"))
      bad.push(`Token is an unsubstituted placeholder: "${token}"`);
    if (token !== token.trim()) bad.push("Token has surrounding whitespace.");
    if (service === "shared" && !REGIONS.includes(region))
      bad.push(`"${region}" is not a GetBlock region.`);

    if (bad.length) {
      checksRun++;
      console.log("");
      for (const b of bad) console.log(`  FAIL  ${b}`);
      failures++;
    } else {
      const t0 = Date.now();
      try {
        const res = await fetch(raw, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", method: "eth_blockNumber", params: [], id: "getblock.io" }),
          signal: AbortSignal.timeout(15_000),
        });
        const text = await res.text();
        const ms = Date.now() - t0;
        let body = null;
        try { body = JSON.parse(text); } catch { /* non-JSON */ }

        checksRun++;
        if (res.ok && body?.result) {
          console.log(`\n  PASS  ${res.status}  ${ms}ms  block ${parseInt(body.result, 16).toLocaleString()}`);
        } else if (res.ok && body?.error?.code === -32601) {
          console.log(`\n  PASS  reachable and authenticated (eth_blockNumber not offered — non-EVM chain)`);
        } else {
          failures++;
          console.log(`\n  FAIL  ${res.status}  ${ms}ms`);
          if (res.status === 401 && text.toLowerCase().includes("missing token")) {
            console.log("        401 Missing token-id — token segment empty or malformed.");
          } else if (res.status === 401) {
            console.log("        401 Unknown token. Check in this order:");
            console.log(`          1. WRONG REGION — you called "${region}". Tokens are region-bound;`);
            console.log("             a valid token on the wrong host gives exactly this error.");
            console.log("          2. Rolled or deleted   3. Typo   4. Never issued");
          } else if (res.status === 403) {
            console.log("        403 — range limit (eth_getLogs caps at 1,500 blocks/call),");
            console.log("        or this product is not enabled on the account.");
          } else if (res.status === 429) {
            console.log("        429 — over the plan's RPS ceiling.");
          } else {
            console.log(`        ${text.slice(0, 160)}`);
          }
        }
      } catch (e) {
        checksRun++;
        failures++;
        console.log(`\n  FAIL  no response — ${e.name}: ${e.message}`);
      }
    }
  }
}

/* ----------------------------------------------------------- product keys */

const products = [
  { env: "GETBLOCK_ADDRESS_AUDIT_API_KEY", name: "Address Audit",
    path: "/v1/wallet-audit/check",
    body: { network: "ETH", address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" } },
  { env: "GETBLOCK_AML_API_KEY", name: "Crypto AML",
    path: "/v1/aml/wallet-check",
    body: { address: "0x8589427373D6D84E98730D7795D8f6f8731FDA16", network: "eth" } },
];

for (const p of products) {
  const key = process.env[p.env];
  if (!key) continue;
  checksRun++;

  const t0 = Date.now();
  try {
    const res = await fetch(`https://services.getblock.io${p.path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(p.body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    const ms = Date.now() - t0;
    let body = null;
    try { body = JSON.parse(text); } catch { /* */ }

    if (res.ok && body?.data) {
      const d = body.data;
      const summary = d.overallRiskScore !== undefined
        ? `overallRiskScore ${d.overallRiskScore}`
        : `status "${d.status}" risk ${Number.parseFloat(d.probabilityFraud).toFixed(4)}`;
      console.log(`\n  PASS  ${p.name}  ${res.status}  ${ms}ms  ${summary}`);
    } else {
      failures++;
      console.log(`\n  FAIL  ${p.name}  ${res.status}  ${ms}ms`);
      if (res.status === 401 || res.status === 403) {
        console.log(`        Crypto AML and Address Audit use SEPARATE keys.`);
        console.log(`        Confirm ${p.env} is a ${p.name} key.`);
      } else if (res.status === 402) {
        console.log("        402 insufficient balance — 5 free requests/day, then $0.20 each.");
      } else {
        console.log(`        ${(body?.error ?? text).toString().slice(0, 160)}`);
      }
    }
  } catch (e) {
    failures++;
    console.log(`\n  FAIL  ${p.name} — ${e.name}: ${e.message}`);
  }
}

if (checksRun === 0) {
  console.log(`
  Nothing was checked — no credentials found.

  Set at least one of these in .env:
    GETBLOCK_RPC_URL                 node access (token in the URL path)
    GETBLOCK_ADDRESS_AUDIT_API_KEY   Wallet Risk / Wallet Audit / Rug Pull
    GETBLOCK_AML_API_KEY             Crypto AML

  These are separate credentials issued in different places. See the GetBlock skill.
`);
  process.exit(1);
}

console.log(
  failures === 0
    ? `\n  ${checksRun} check(s) passed.\n`
    : `\n  ${failures} of ${checksRun} check(s) failed.\n`,
);
process.exit(failures === 0 ? 0 : 1);
