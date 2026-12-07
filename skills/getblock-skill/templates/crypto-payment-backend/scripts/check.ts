/**
 * Runs the done checklist. Exits 1 if anything fails.
 *
 * It replays real Ethereum payments through a temporary copy of the app, so it needs no funds,
 * no public URL, and no webhook. Screening is simulated. Add --screen to also make one real,
 * billed screening request.
 */
import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicClient, formatUnits, http, parseAbi } from "viem";
import { parseAddresses } from "../src/addresses.js";
import { findOnChain, getChainId, getHead, TRANSFER_TOPIC, type Transfer } from "../src/chain.js";
import { config, DECIMALS, TOKENS, type Token } from "../src/config.js";
import { Payments } from "../src/payments.js";
import { readResult, screenPayment, type ScreeningResult } from "../src/screening.js";
import { startServer } from "../src/server.js";
import { verifySignature } from "../src/signature.js";
import { Store } from "../src/store.js";

let failures = 0;
async function check(name: string, run: () => Promise<unknown> | unknown): Promise<void> {
  try {
    const detail = await run();
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ""}`);
  } catch (error) {
    failures++;
    const text = (error as { shortMessage?: string }).shortMessage ?? (error instanceof Error ? error.message : error);
    console.log(`FAIL  ${name}  (${text})`);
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
  const secrets = [token, config.apiKey, config.appKey, ...config.webhookSecrets].filter(Boolean);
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
  equal(verifySignature(vector.header, body, [], vector.t), "no_secrets", "no secrets");
});
await check("receiving addresses are validated", () => {
  const good = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
  equal(parseAddresses(`# comment\n${good}\n${good.toLowerCase()}`).length, 1, "addresses read");
  for (const bad of ["0x123", good.replace("A0b", "a0b"), "# nothing"]) {
    let rejected = false;
    try { parseAddresses(bad); } catch { rejected = true; }
    assert(rejected, `accepted: ${bad}`);
  }
});
await check("a screening result without the payer is not accepted", () => {
  const payer = "0x00000000000000000000000000000000000000aa";
  const body = (riskScore: unknown, list = {}) => ({ data: { riskScore, counterparties: { in: list, out: {} } } });
  equal(readResult(body(1, { [payer]: 1 }), payer).result, "clear", "low score");
  equal(readResult(body(config.maxRisk, { [payer]: 1 }), payer).result, "high_risk", "high score");
  for (const bad of [body(0), body("1", { [payer]: 1 }), {}, null]) {
    equal(readResult(bad, payer).result, "screening_failed", JSON.stringify(bad));
  }
});

// Ethereum
const client = createPublicClient({ transport: http(config.rpcUrl) });
await check("the endpoint is Ethereum mainnet", async () => equal(await getChainId(), 1, "chain ID"));
await check("the token contracts are correct on-chain", async () => {
  const abi = parseAbi(["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
  for (const [name, address] of Object.entries(TOKENS)) {
    equal(await client.readContract({ address, abi, functionName: "symbol" }), name, "symbol");
    equal(await client.readContract({ address, abi, functionName: "decimals" }), DECIMALS, `${name} decimals`);
  }
});

/** Real transfers, each the only USDC or USDT its receiver got in the blocks searched. */
async function realTransfers(count: number): Promise<Transfer[]> {
  const end = (await getHead()) - config.confirmations - 5;
  const logs = await client.request({
    method: "eth_getLogs",
    params: [{
      address: Object.values(TOKENS), topics: [TRANSFER_TOPIC],
      fromBlock: `0x${(end - 5).toString(16)}`, toBlock: `0x${end.toString(16)}`,
    }],
  });
  const times = (values: string[], value: string) => values.filter((v) => v === value).length;
  const receivers = logs.map((log) => log.topics[2]!);
  const transactions = logs.map((log) => log.transactionHash!);
  const single = logs.filter((log) => times(receivers, log.topics[2]!) === 1
    && times(transactions, log.transactionHash!) === 1 && BigInt(log.data) >= 10_000_000n);
  const found: Transfer[] = [];
  for (const log of single.slice(0, count)) {
    found.push((await findOnChain(log.transactionHash!, `${log.blockHash}:${Number(log.logIndex)}`))!);
  }
  assert(found.length === count, "not enough recent transfers; run again");
  return found;
}

let samples: Transfer[] = [];
await check("recent payments can be read from the chain", async () => {
  samples = await realTransfers(8);
  return `${samples.length} real transfers`;
});

if (samples.length > 0) {
  const dir = mkdtempSync(join(tmpdir(), "payments-"));
  const file = join(dir, "check.db");
  let store = new Store(file);
  const screened: string[] = [];
  const statuses: string[] = [];
  let nextScreening: ScreeningResult = { result: "clear", score: 1 };
  const makeApp = (from: Store) => new Payments(from, {
    screen: async (transfer) => { screened.push(transfer.tx); return nextScreening; },
    onStatusChange: async (invoice, status) => { statuses.push(`${invoice.id}:${status}`); },
  });
  let app = makeApp(store);

  config.webhookSecrets = ["whsec_check_only"];
  config.appKey = "check-only";
  config.screening = "on";
  config.invoiceMinutes = 60;
  store.addAddresses(samples.map((t) => t.to));
  let server = await startServer(app, 0);
  const url = () => `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const call = async (method: string, path: string, body?: unknown, key = config.appKey) => {
    const response = await fetch(url() + path, {
      method, headers: { Authorization: `Bearer ${key}` }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { code: response.status, body: (await response.json()) as any };
  };
  const status = async (id: string) => (await call("GET", `/invoices/${id}`)).body.status as string;

  /** Addresses are handed out in order, so invoice n is paid by samples[n]. */
  let used = 0;
  const invoiceFor = async (id: string, change: { extra?: bigint; token?: Token } = {}) => {
    const transfer = samples[used++]!;
    const amount = formatUnits(transfer.amount + (change.extra ?? 0n), DECIMALS);
    const { code, body } = await call("POST", "/invoices", { id, token: change.token ?? transfer.token, amount });
    equal(code, 201, "create invoice");
    equal(body.payTo, transfer.to, "address");
    return transfer;
  };

  const hex = (n: number) => `0x${n.toString(16)}`;
  const word = (value: string) => `0x${value.replace(/^0x/, "").padStart(64, "0")}`;
  const deliver = async (t: Transfer, phase: "unconfirmed" | "confirmed" | "removed", secret = config.webhookSecrets[0]!) => {
    const [blockHash, logIndex] = t.id.split(":") as [string, string];
    const body = JSON.stringify({
      webhookId: "wh_check", eventId: `eth:mainnet:receipts:${blockHash}:${t.tx}:${logIndex}`, type: "address_activity",
      network: "eth-mainnet", confirmed: phase === "confirmed", removed: phase === "removed",
      block: { number: hex(t.block), hash: blockHash, timestamp: hex(t.time) },
      raw: {
        address: TOKENS[t.token], topics: [TRANSFER_TOPIC, word(t.from), word(t.to)], data: word(t.amount.toString(16)),
        blockNumber: hex(t.block), transactionHash: t.tx, blockHash, logIndex: hex(Number(logIndex)),
      },
    });
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");
    const response = await fetch(`${url()}/webhooks/getblock`, {
      method: "POST", body, headers: { "X-GetBlock-Signature": `t=${time},v1=${signature}` },
    });
    await app.process();
    return response.status;
  };

  await check("invoices need the app key and valid input", async () => {
    equal((await call("POST", "/invoices", {}, "wrong")).code, 401, "wrong key");
    for (const bad of [{ amount: "0" }, { amount: 5 }, { amount: "1.0000001" }, { token: "DAI" }, { id: "a b" }]) {
      equal((await call("POST", "/invoices", { id: "bad", token: "USDC", amount: "1", ...bad })).code, 400, JSON.stringify(bad));
    }
    equal(store.freeAddresses(), samples.length, "unused addresses");
  });
  await check("unconfirmed payment is pending, confirmed payment is paid", async () => {
    const t = await invoiceFor("normal");
    equal(await status("normal"), "open", "before payment");
    equal(await deliver(t, "unconfirmed", "whsec_forged"), 401, "forged delivery");
    equal(await status("normal"), "open", "after a forged delivery");
    equal(await deliver(t, "unconfirmed"), 200, "delivery");
    equal(await status("normal"), "pending", "unconfirmed");
    equal(screened.length, 0, "screenings before confirmation");
    await deliver(t, "confirmed");
    equal(await status("normal"), "paid", "confirmed");
    return `${formatUnits(t.amount, DECIMALS)} ${t.token}`;
  });
  await check("repeated deliveries change nothing", async () => {
    const t = samples[0]!;
    await deliver(t, "confirmed");
    await deliver(t, "unconfirmed");
    const { body } = await call("GET", "/invoices/normal");
    equal(body.transfers.length, 1, "transfers");
    equal(body.accepted, formatUnits(t.amount, DECIMALS), "accepted amount");
    equal(screened.length, 1, "screenings");
    equal(statuses.filter((s) => s === "normal:paid").length, 1, "paid notifications");
  });
  await check("repeating an invoice request returns the same invoice", async () => {
    const t = samples[0]!;
    const amount = formatUnits(t.amount, DECIMALS);
    equal((await call("POST", "/invoices", { id: "normal", token: t.token, amount })).body.payTo, t.to, "address");
    equal((await call("POST", "/invoices", { id: "normal", token: t.token, amount: "1" })).code, 409, "other amount");
  });
  await check("a reorganized payment stops counting", async () => {
    const t = await invoiceFor("reorg");
    const gone = { ...t, id: `0x${"ab".repeat(32)}:0` }; // a block that is not in the chain
    await deliver(gone, "unconfirmed");
    equal(await status("reorg"), "pending", "before the reorg");
    await deliver(gone, "removed");
    equal(await status("reorg"), "open", "after the reorg");
    await deliver(gone, "confirmed");
    equal(await status("reorg"), "open", "confirmation the chain does not support");
    await deliver(t, "confirmed");
    equal(await status("reorg"), "paid", "mined again");
  });
  await check("a payment below the amount is underpaid and is not screened", async () => {
    const count = screened.length;
    await deliver(await invoiceFor("under", { extra: 1n }), "confirmed");
    equal(await status("under"), "underpaid", "status");
    equal(screened.length, count, "screenings");
  });
  await check("risky or unscreened payments wait for a person", async () => {
    nextScreening = { result: "high_risk", score: 90 };
    await deliver(await invoiceFor("risky"), "confirmed");
    equal(await status("risky"), "review", "high risk");
    nextScreening = { result: "screening_failed", score: null };
    await deliver(await invoiceFor("unscreened"), "confirmed");
    equal(await status("unscreened"), "review", "failed screening");
    nextScreening = { result: "clear", score: 1 };
    equal((await call("POST", "/invoices/risky/approve")).body.status, "paid", "after approval");
    equal(await status("unscreened"), "review", "the other invoice");
    equal((await call("POST", "/invoices/unscreened/rescreen")).body.status, "paid", "after screening again");
  });
  await check("late payments and the wrong token wait for a person", async () => {
    const other = samples[used]!.token === "USDC" ? "USDT" : "USDC";
    await deliver(await invoiceFor("wrong", { token: other }), "confirmed");
    equal(await status("wrong"), "review", "wrong token");
    config.invoiceMinutes = -1_440; // expired before the payment was made
    const count = screened.length;
    await deliver(await invoiceFor("late"), "confirmed");
    config.invoiceMinutes = 60;
    equal(await status("late"), "review", "late");
    equal((await call("POST", "/invoices/late/approve")).body.status, "paid", "after approval");
    equal(screened.length, count + 1, "a late payment is still screened");
  });
  await check("a missed delivery is found by the scan, after a restart", async () => {
    const t = await invoiceFor("missed");
    server.close();
    store.close();
    store = new Store(file);
    app = makeApp(store);
    server = await startServer(app, 0);
    equal(await status("normal"), "paid", "earlier invoice");
    equal(await status("missed"), "open", "before the scan");
    store.setScannedTo(t.block - 1);
    await app.scan();
    equal(await status("missed"), "paid", "after the scan");
    assert(app.stats.recovered >= 1, "the scan did not count it as recovered"); // real addresses can get more
    await deliver(t, "confirmed");
    const { transfers } = (await call("GET", "/invoices/missed")).body as { transfers: { tx: string }[] };
    equal(transfers.filter(({ tx }) => tx === t.tx).length, 1, "copies after a late delivery");
  });
  await check("an address is never reused", async () => {
    equal((await call("POST", "/invoices", { id: "extra", token: "USDC", amount: "1" })).code, 503, "no addresses left");
  });
  await check("/health responds", async () => equal((await call("GET", "/health")).code, 200, "status"));

  if (process.argv.includes("--screen")) {
    await check("live screening works (billed)", async () => {
      assert(config.apiKey, "GETBLOCK_API_KEY is not set");
      const { result, score } = await screenPayment(samples[0]!);
      assert(result !== "screening_failed", "no usable result. The reason is above");
      return `score ${score}, ${result}`;
    });
  } else console.log("SKIP  live screening. It is billed. To include it: npm run check -- --screen");

  server.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} check(s) failed. This is not done.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
