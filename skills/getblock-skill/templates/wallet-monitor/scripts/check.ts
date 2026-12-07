/**
 * Runs the done checklist. Exits 1 if anything fails.
 *
 * It replays real Ethereum transfers through a temporary copy of the app, so it needs no funds,
 * no public URL, and no webhook, and it sends nothing to ALERT_URL. Risk checks are simulated.
 * Add --risk to also make one real risk check, which can be billed.
 */
import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicClient, http, parseAbi } from "viem";
import { formatFor, sendAlert, type Alert } from "../src/alerts.js";
import { ASSETS, ETH, TOKEN_CONTRACTS } from "../src/assets.js";
import { getChainId, getHead, toMovement, TRANSFER_TOPIC, type Movement, type RawLog, type RawTransaction } from "../src/chain.js";
import { config, safeMessage } from "../src/config.js";
import { Monitor } from "../src/monitor.js";
import { checkWallet, readRisk, riskOf } from "../src/risk.js";
import { startServer } from "../src/server.js";
import { verifySignature } from "../src/signature.js";
import { Store } from "../src/store.js";
import { parseWallets, type Wallets } from "../src/wallets.js";

let failures = 0;
async function check(name: string, run: () => Promise<unknown> | unknown): Promise<void> {
  try {
    const detail = await run();
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ""}`);
  } catch (error) {
    failures++;
    console.log(`FAIL  ${name}  (${safeMessage(error)})`);
  }
}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function equal(actual: unknown, expected: unknown, what: string): void {
  assert(actual === expected, `${what}: expected ${expected}, got ${actual}`);
}

// Files
const read = (file: string) => readFileSync(file, "utf8");
const sources = ["src", "scripts"].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => join(dir, f)));

await check("private files are git-ignored and no credential is in source", () => {
  const ignored = read(".gitignore").split(/\r?\n/);
  for (const name of [".env", "*.db", "*.db-*"]) assert(ignored.includes(name), `${name} is not in .gitignore`);
  const token = new URL(config.rpcUrl).pathname.replaceAll("/", "");
  const secrets = [token, config.apiKey, config.alertUrl, ...config.webhookSecrets].filter(Boolean);
  for (const file of [...sources, "README.md", ".env.example"]) {
    assert(!secrets.some((secret) => read(file).includes(secret)), `credential found in ${file}`);
  }
});
await check("no code that holds keys or sends funds", () => {
  const forbidden = /sendTransaction|sendRawTransaction|signTransaction|writeContract|createWalletClient|privateKey|mnemonic|secretKey/i;
  const found = sources.filter((file) => file !== join("scripts", "check.ts") && forbidden.test(read(file)));
  assert(found.length === 0, found.join(", "));
});

// Signatures. This is the published GetBlock test vector, with fake secrets.
await check("webhook signatures are verified", () => {
  const vector = JSON.parse(read("scripts/signature-vector.json"));
  const body = Buffer.from(vector.body);
  const verify = (header: string, data = body, secret = vector.secret, now = vector.t) => verifySignature(header, data, [secret], now);
  equal(verify(vector.header), "ok", "published vector");
  equal(verify(vector.header_with_previous, body, vector.previous_secret), "ok", "rotated secret");
  equal(verify(vector.header, Buffer.from(`${vector.body} `)), "mismatch", "changed body");
  equal(verify(vector.header, body, "whsec_wrong"), "mismatch", "wrong secret");
  equal(verify(vector.header, body, vector.secret, vector.t + 301), "expired", "old delivery");
  equal(verify(`${vector.header},t=1`), "malformed", "two timestamps");
});
await check("wallets are validated", () => {
  const good = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
  equal(parseWallets(`# comment\n${good}  Cold storage # note`).get(good.toLowerCase()), "Cold storage", "label");
  for (const bad of ["0x123", good.replace("A0b", "a0b"), "# nothing"]) {
    let rejected = false;
    try { parseWallets(bad); } catch { rejected = true; }
    assert(rejected, `accepted: ${bad}`);
  }
});
await check("Slack and Discord get their own format", () => {
  const alert: Alert = { kind: "test", text: "<@everyone> & co" };
  equal(JSON.stringify(formatFor("https://hooks.slack.com/services/x", alert)), '{"text":"&lt;@everyone&gt; &amp; co"}', "Slack");
  equal(JSON.stringify(formatFor("https://discord.com/api/webhooks/x", alert)), '{"content":"<@everyone> & co","allowed_mentions":{"parse":[]}}', "Discord");
  equal(formatFor("https://example.com", alert), alert, "other URL");
});
await check("an unclear risk result is never shown as low", () => {
  const address = "0x00000000000000000000000000000000000000aa";
  const body = (change: object) => ({ data: { walletAddress: address, status: "Not Fraud", probabilityFraud: "0.01", forensic_details: { mixer: "0", data_source: "x" }, ...change } });
  equal(readRisk(body({}), address), "low", "clean wallet");
  equal(readRisk(body({ forensic_details: { mixer: "1" } }), address), "HIGH (mixer)", "flag");
  equal(readRisk(body({ sanctionData: [{ isSanctioned: true }] }), address), "HIGH (sanctions match)", "sanctions");
  equal(readRisk(body({ probabilityFraud: "0.93" }), address), "HIGH (fraud probability 93%)", "high probability");
  equal(readRisk(body({ status: "New Address" }), address), "unknown (new address)", "new address");
  for (const bad of [body({ walletAddress: "0x1" }), body({ probabilityFraud: null }), body({ status: "?" }), {}, null]) {
    equal(readRisk(bad, address), "check failed", JSON.stringify(bad));
  }
});

// Ethereum
const client = createPublicClient({ transport: http(config.rpcUrl) });
await check("the endpoint is Ethereum mainnet", async () => equal(await getChainId(), 1, "chain ID"));
await check("the asset list matches the contracts on-chain", async () => {
  const abi = parseAbi(["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
  for (const { symbol, decimals, contract } of ASSETS) {
    if (!contract) continue;
    equal(contract, contract.toLowerCase(), `${symbol} contract must be lower case`);
    equal(await client.readContract({ address: contract, abi, functionName: "symbol" }), symbol, "symbol");
    equal(await client.readContract({ address: contract, abi, functionName: "decimals" }), decimals, `${symbol} decimals`);
  }
  return ASSETS.map((asset) => asset.symbol).join(", ");
});

interface Samples { eth: RawTransaction; failed: RawTransaction; tokens: RawLog[]; unlisted: RawLog }

/** Real transfers from recent blocks. */
async function findSamples(): Promise<Samples> {
  const request = client.request as (args: { method: string; params: unknown[] }) => Promise<any>;
  const end = (await getHead()) - 20;
  const hex = (n: number) => `0x${n.toString(16)}`;
  let eth: RawTransaction | undefined;
  let failed: RawTransaction | undefined;
  for (let block = end; block > end - 8 && !(eth && failed); block--) {
    const { transactions } = await request({ method: "eth_getBlockByNumber", params: [hex(block), true] });
    const receipts = await request({ method: "eth_getBlockReceipts", params: [hex(block)] });
    const status = new Map(receipts.map((r: any) => [r.transactionHash, r.status]));
    const transfers = transactions.filter((tx: RawTransaction) => toMovement(tx) && tx.from !== tx.to);
    eth ??= transfers.find((tx: RawTransaction & { input: string }) => status.get(tx.hash) === "0x1" && tx.input === "0x");
    failed ??= transfers.find((tx: RawTransaction) => status.get(tx.hash) === "0x0");
  }
  const logs: RawLog[] = await request({ method: "eth_getLogs", params: [{ topics: [TRANSFER_TOPIC], fromBlock: hex(end), toBlock: hex(end) }] });
  const tokens = logs.filter((log) => log.topics.length === 3 && toMovement(log) && log.topics[1] !== log.topics[2]).slice(0, 3);
  const unlisted = logs.find((log) => log.topics.length === 3 && !TOKEN_CONTRACTS.includes(log.address as `0x${string}`));
  assert(eth && failed && tokens.length === 3 && unlisted, "not enough recent transfers; run again");
  return { eth, failed, tokens, unlisted };
}

let samples: Samples | undefined;
await check("recent transfers can be read from the chain", async () => { samples = await findSamples(); });

if (samples) {
  const dir = mkdtempSync(join(tmpdir(), "monitor-"));
  const file = join(dir, "check.db");
  const { eth, failed, tokens, unlisted } = samples;
  const [incoming, outgoing, missed] = tokens.map((log) => ({ log, movement: toMovement(log)! })) as { log: RawLog; movement: Movement }[];
  const address = (topic: string | undefined) => `0x${topic!.slice(26)}`;

  // A stand-in for Slack. It can be switched off.
  const received: Alert[] = [];
  let online = true;
  const inbox = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    if (online) received.push(JSON.parse(body));
    response.writeHead(online ? 200 : 500).end();
  });
  await new Promise<void>((resolve) => inbox.listen(0, "127.0.0.1", resolve));

  config.alertUrl = `http://127.0.0.1:${(inbox.address() as { port: number }).port}`;
  config.webhookSecrets = ["whsec_check_only"];
  config.webhookId = "wh_check";
  config.riskChecksPerDay = 0;
  let webhook = "active";
  const log = console.log;
  const quiet = async (alert: Alert) => { console.log = () => {}; try { await sendAlert(alert); } finally { console.log = log; } };

  let store = new Store(file);
  const start = (wallets: Wallets) => new Monitor(store, wallets, { send: quiet, status: async () => webhook, check: async () => "low" });
  const all: Wallets = new Map([
    [eth.from.toLowerCase(), "ETH sender"], [failed.from.toLowerCase(), "Failed sender"], [address(unlisted.topics[2]), "Spam target"],
    [incoming!.movement.to, "Receiver"], [outgoing!.movement.from, "Sender"],
  ]);
  let app = start(all);
  let server = await startServer(app, 0);

  const deliver = async (raw: RawLog | RawTransaction, change: { removed?: boolean; test?: boolean; secret?: string } = {}) => {
    const isLog = "topics" in raw;
    const identity = isLog ? `${raw.transactionHash}:${Number(raw.logIndex)}` : `${raw.hash}:native:0`;
    const body = JSON.stringify({
      webhookId: "wh_check", eventId: `eth:mainnet:${change.test ? "test:" : ""}${raw.blockHash}:${identity}`, type: "address_activity",
      network: "eth-mainnet", confirmed: false, removed: change.removed ?? false, block: { number: raw.blockNumber, hash: raw.blockHash }, raw,
    });
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", change.secret ?? config.webhookSecrets[0]!).update(`${time}.${body}`).digest("hex");
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/webhooks/getblock`, {
      method: "POST", body, headers: { "X-GetBlock-Signature": `t=${time},v1=${signature}` },
    });
    await app.process();
    return response.status;
  };
  const alertsFor = (tx: string) => received.filter((alert) => alert.tx === tx);

  await check("a test event becomes a test alert", async () => {
    await deliver(eth, { test: true });
    equal(received.at(-1)?.kind, "test", "alert");
  });
  await check("an ETH transfer raises one alert", async () => {
    equal(await deliver(eth, { secret: "whsec_forged" }), 401, "forged delivery");
    equal(alertsFor(eth.hash).length, 0, "alerts after a forged delivery");
    await deliver(eth);
    await deliver(eth);
    equal(alertsFor(eth.hash).length, 1, "alerts after a repeat");
    const [alert] = alertsFor(eth.hash);
    equal(alert!.direction, all.has(eth.to!.toLowerCase()) ? "internal" : "out", "direction");
    return `${alert!.amount} ETH`;
  });
  await check("token transfers raise an alert in both directions", async () => {
    await deliver(incoming!.log);
    await deliver(outgoing!.log);
    const find = ({ movement }: { movement: Movement }) => received.find((a) => a.tx === movement.tx && a.from === movement.from && a.to === movement.to);
    for (const sample of [incoming!, outgoing!]) {
      const expected = all.has(sample.movement.from) && all.has(sample.movement.to) ? "internal" : all.has(sample.movement.to) ? "in" : "out";
      equal(find(sample)?.direction, expected, "direction");
    }
    return `${find(incoming!)!.amount} ${find(incoming!)!.asset} in, ${find(outgoing!)!.amount} ${find(outgoing!)!.asset} out`;
  });
  await check("failed transactions, tiny amounts, and unlisted tokens raise no alert", async () => {
    const count = received.length;
    await deliver(failed);
    await deliver(unlisted);
    await deliver({ ...eth, hash: `0x${"cd".repeat(32)}`, value: "0x1" });
    await deliver({ ...incoming!.log, logIndex: "0xffff", data: "0x1" });
    equal(received.length, count, "alerts");
    equal(store.openEvents().length, 0, "events left");
  });
  await check("a reorganized transfer is corrected", async () => {
    await deliver(eth, { removed: true });
    equal(alertsFor(eth.hash).at(-1)?.kind, "reversed", "alert");
    const early = { ...incoming!.log, logIndex: "0xfffe" };
    const count = received.length;
    await deliver(early, { removed: true });
    await deliver(early);
    equal(received.length, count, "alerts when the correction arrives first");
  });
  await check("alerts survive an outage and a restart, and missed transfers are found", async () => {
    server.close();
    store.close();
    store = new Store(file);
    app = start(new Map([[missed!.movement.to, "Missed"]]));
    server = await startServer(app, 0);
    online = false;
    const { error, warn } = console;
    console.error = console.warn = () => {}; // failures are expected here
    store.set("scanned_to", missed!.movement.block - 1);
    await app.scan();
    console.error = error;
    console.warn = warn;
    const find = () => received.filter((a) => a.tx === missed!.movement.tx && a.to === missed!.movement.to);
    equal(find().length, 0, "alerts while the alert URL is down");
    online = true;
    await new Promise((resolve) => setTimeout(resolve, 16_000)); // the first retry is after 15 seconds
    await app.process();
    assert(find().length >= 1, "the alert was lost");
    assert(app.stats.recovered >= 1, "the scan did not count it as recovered");
    const count = received.length;
    await deliver(missed!.log);
    equal(received.length, count, "alerts after a late delivery");
  });
  await check("a paused webhook raises one warning, then one when it is back", async () => {
    const { warn } = console;
    console.warn = () => {};
    const problems = () => received.filter((alert) => alert.kind === "problem").length;
    equal(app.health().ok, true, "health while active");
    webhook = "paused_auto";
    await app.scan();
    await app.scan();
    equal(problems(), 1, "warnings");
    equal(app.health().ok, false, "health while paused");
    webhook = "active";
    await app.scan();
    equal(problems(), 2, "warnings after it is back");
    console.warn = warn;
  });
  await check("risk checks are reused and stop at the daily limit", async () => {
    const wallets = [1, 2].map((n) => `0x${"0".repeat(36)}${n}abc`);
    let calls = 0;
    const count = async () => { calls++; return "low"; };
    equal(await riskOf(wallets[0]!, store, count), null, "when off");
    config.riskChecksPerDay = 1;
    equal(await riskOf(wallets[0]!, store, count), "low", "first wallet");
    equal(await riskOf(wallets[0]!, store, count), "low", "same wallet again");
    equal(await riskOf(wallets[1]!, store, count), "not checked (daily limit reached)", "second wallet");
    equal(await riskOf(TOKEN_CONTRACTS[0] ?? "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", store, count), "not checked (contract)", "contract");
    equal(calls, 1, "requests");
  });

  if (process.argv.includes("--risk")) {
    await check("live risk check works (can be billed)", async () => {
      assert(config.apiKey, "GETBLOCK_API_KEY is not set");
      const result = await checkWallet(eth.from.toLowerCase());
      assert(result !== "check failed", "no usable result. Check the key and the credit balance");
      return result;
    });
  } else console.log("SKIP  live risk check. It can be billed. To include it: npm run check -- --risk");

  server.close();
  inbox.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
}

if (!ETH) console.log("Note: ETH is not in the asset list, so ETH transfers raise no alert.");
console.log(failures ? `\n${failures} check(s) failed. This is not done.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
