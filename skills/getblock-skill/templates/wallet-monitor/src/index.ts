import { getChainId } from "./chain.js";
import { config, safeMessage } from "./config.js";
import { Monitor } from "./monitor.js";
import { startServer } from "./server.js";
import { Store } from "./store.js";
import { readWallets } from "./wallets.js";

async function main(): Promise<void> {
  if (!config.webhookId || config.webhookSecrets.length === 0 || !config.apiKey) {
    throw new Error("The webhook is not set up. Run: npm run webhook -- create <public https URL>");
  }
  if ((await getChainId()) !== 1) throw new Error("GETBLOCK_RPC_URL is not an Ethereum mainnet endpoint.");
  if (!config.alertUrl) console.warn("ALERT_URL is empty: alerts are only printed here.");

  const monitor = new Monitor(new Store(config.database), readWallets());
  await monitor.scan();
  const server = await startServer(monitor);
  console.log(`Watching ${monitor.wallets.size} wallet(s) on http://127.0.0.1:${config.port}. Webhook: ${monitor.stats.webhook}.`);

  const every = (ms: number, work: () => Promise<void>) =>
    setInterval(() => void work().catch((error) => console.error(safeMessage(error))), ms);
  const timers = [every(15_000, () => monitor.process()), every(config.scanMinutes * 60_000, () => monitor.scan())];

  const stop = () => {
    timers.forEach(clearInterval);
    server.close();
    process.exit(0); // every event and alert is already on disk
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main().catch((error) => {
  console.error(safeMessage(error));
  process.exit(1);
});
