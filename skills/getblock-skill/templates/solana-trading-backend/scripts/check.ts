/** Runs the done checklist against the live services in .env. Exits 1 if anything fails. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.js";
import { config } from "../src/config.js";
import { VwapRows, type VwapRow } from "../src/feeds/market-data.js";
import { RpcFeed } from "../src/feeds/rpc.js";
import { getEventsSince, getSlot, simulateOrder } from "../src/solana.js";
import type { Order } from "../src/strategy.js";
import { usage } from "../src/usage.js";

// Read prices often so the check finishes quickly.
config.priceIntervalMs = Math.min(config.priceIntervalMs, 2_000);
config.cuBudget = 0;

let failures = 0;

async function check(name: string, run: () => Promise<unknown> | unknown): Promise<void> {
  try {
    const detail = await run();
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ""}`);
  } catch (error) {
    failures++;
    console.log(`FAIL  ${name}  (${error instanceof Error ? error.message : error})`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function waitFor(condition: () => boolean, seconds: number, message: string): Promise<void> {
  const deadline = Date.now() + seconds * 1000;
  while (!condition()) {
    assert(Date.now() < deadline, `${message} in ${seconds}s`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

console.log(`Price source: ${config.dataSource}\n`);

// Files
const read = (file: string) => readFileSync(file, "utf8");
const sources = ["src", "scripts"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => join(dir, f)));

await check(".env is git-ignored and no credential is in source", () => {
  assert(read(".gitignore").split(/\r?\n/).includes(".env"), ".env is not in .gitignore");
  const token = (url: string) => (url ? new URL(url).pathname.replaceAll("/", "") : "");
  const secrets = [token(config.rpcUrl), token(config.wsUrl), config.marketDataKey].filter(Boolean);
  for (const file of [...sources, "README.md", ".env.example"]) {
    assert(!secrets.some((secret) => read(file).includes(secret)), `credential found in ${file}`);
  }
});
await check("no code that signs or sends transactions", () => {
  const forbidden = /sendTransaction|sendRawTransaction|signTransaction|secretKey|privateKey|createKeyPair/i;
  const found = sources.filter((file) => file !== join("scripts", "check.ts") && forbidden.test(read(file)));
  assert(found.length === 0, found.join(", "));
});
await check("README has run commands", () => assert(read("README.md").includes("npm start"), "npm start is missing"));

// RPC
await check("current slot over JSON-RPC", async () => `slot ${await getSlot()}`);
await check("transaction builds and simulates", async () => {
  const { error, units } = await simulateOrder();
  assert(!error, `${error}. Is SIMULATION_PAYER a funded address?`);
  return `${units} compute units`;
});

// Live feed
const killDir = mkdtempSync(join(tmpdir(), "kill-"));
const killFile = join(killDir, "KILL");
const order: Order = { side: "buy", size: 1 };
let forceSignal = false;
const strategy = { onPrice: () => (forceSignal ? order : null) };
const app = new App({ strategy, killFile });
const { state, stats, risk, feed } = app;

let started = false;
await check("price feed connects", async () => {
  await app.start();
  started = true;
});

if (started) {
  await check("live price received", async () => {
    await waitFor(() => state.ready && !risk.isStale(state), 60, "no fresh price. Check the market settings. Waited");
    return state.price!.value.toFixed(4);
  });
  await check("prices keep updating", async () => {
    const { prices } = stats;
    await waitFor(() => stats.prices >= prices + 3, 60, "fewer than 3 new prices");
  });
  await check("/health responds", async () => {
    const response = await fetch(`http://127.0.0.1:${config.port}/health`);
    const body = (await response.json()) as { ok: boolean };
    assert(response.status === 200 && body.ok, JSON.stringify(body));
  });

  if (feed instanceof RpcFeed) {
    await check("duplicate event ignored", () => {
      assert(!feed.log.add({ signature: feed.log.resumeFrom!, slot: feed.log.lastSlot }), "duplicate was accepted");
    });
  } else {
    await check("corrected and removed prices are handled", () => {
      const row = (id: number, second: number, vwap: string): VwapRow => {
        const time = `2026-01-01T00:00:${second}.000000000Z`;
        return { id, base: "", quote: "", slot: String(id), timestamp: time, window_start: time, vwap };
      };
      const rows = new VwapRows();
      rows.apply({ inserts: [row(2, 20, "101"), row(1, 10, "100")] });
      assert(rows.latest()?.value === 101, "did not use the newest window");
      rows.apply({ updates: [row(2, 20, "102")] });
      assert(rows.latest()?.value === 102, "correction was not applied");
      rows.apply({ deletes: [row(2, 20, "102")] });
      assert(rows.latest()?.value === 100, "removed price was still used");
      rows.apply({ deletes: [row(1, 10, "100")] });
      assert(rows.latest() === null, "returned a price with no data");
    });
  }

  await check("orders are blocked while disconnected, then it recovers", async () => {
    const from = feed instanceof RpcFeed ? feed.log.resumeFrom! : "";
    const reconnects = feed.stats.reconnects!;
    feed.drop(feed instanceof RpcFeed ? 10_000 : 3_000);
    assert(risk.reject(order, state) === "data feed is not ready", "orders were allowed");
    await waitFor(() => feed.stats.reconnects! > reconnects && state.ready, 60, "did not recover");
    const { prices } = stats;
    await waitFor(() => stats.prices > prices && !risk.isStale(state), 60, "no new price after reconnecting");
    if (!(feed instanceof RpcFeed)) return;

    const cutoff = feed.log.lastSlot;
    const missing = (await getEventsSince(from)).filter((e) => e.slot < cutoff && !feed.log.has(e.signature));
    assert(missing.length === 0, `${missing.length} events still missing`);
    assert(feed.stats.recovered > 0, "the market was quiet during the gap, so nothing was proven; run again");
    return `${feed.stats.recovered} missed events recovered`;
  });
  await check("test signal becomes a simulated paper order", async () => {
    forceSignal = true;
    await waitFor(() => stats.paperOrders > 0, 60, "no paper order");
    forceSignal = false;
    assert(state.position > 0, "position was not updated");
  });
  await check("risk limits block orders", () => {
    const fresh = { ready: true, position: 0, price: { value: 1, slot: 1, at: Date.now() } };
    const { maxOrder, maxPosition, staleMs } = config.limits;
    assert(risk.reject(order, fresh) === null, "a normal order was blocked");
    assert(risk.reject(order, fresh, Date.now() + staleMs + 1_000) === "data is stale", "stale data allowed");
    assert(risk.reject({ side: "buy", size: maxOrder + 1 }, fresh) === "order is too large", "large order allowed");
    assert(risk.reject(order, { ...fresh, position: maxPosition }) === "position is too large", "large position allowed");
  });
  await check("kill switch blocks orders", () => {
    writeFileSync(killFile, "");
    assert(risk.reject(order, state) === "kill switch is on", "order allowed");
  });
  app.stop();

  await check("CU budget stops the app", async () => {
    const limited = new App({ strategy, killFile });
    let stopped = false;
    limited.onBudgetReached = () => (stopped = true);
    config.cuBudget = 1; // already passed by the calls above
    await limited.start();
    await waitFor(() => stopped, 10, "kept running over budget");
  });
}

rmSync(killDir, { recursive: true, force: true });
console.log(`\nEstimated shared-node usage: ${usage.cu.toLocaleString()} CU`);
console.log(failures ? `${failures} check(s) failed. This is not done.` : "All checks passed.");
process.exit(failures ? 1 : 0);
