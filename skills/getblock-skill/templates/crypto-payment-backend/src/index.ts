import { readAddresses } from "./addresses.js";
import { getChainId, safeMessage } from "./chain.js";
import { config } from "./config.js";
import { Payments } from "./payments.js";
import { startServer } from "./server.js";
import { Store } from "./store.js";

async function main(): Promise<void> {
  if (!config.appKey) throw new Error("APP_API_KEY is not set. Run: npm run webhook -- create <public https URL>");
  if (config.screening === "on" && !config.apiKey) throw new Error("GETBLOCK_API_KEY is needed for screening. Or set SCREENING=off.");
  if ((await getChainId()) !== 1) throw new Error("GETBLOCK_RPC_URL is not an Ethereum mainnet endpoint.");
  if (config.screening === "on" && config.confirmations < 96) {
    console.warn("CONFIRMATIONS is below 96: new payments may not be screenable yet, and will wait for review.");
  }
  if (config.webhookSecrets.length === 0) console.warn("WEBHOOK_SECRETS is empty: payments are found by the scan only.");

  const store = new Store(config.database);
  store.addAddresses(readAddresses());
  const payments = new Payments(store);
  await payments.scan();

  const server = await startServer(payments);
  console.log(`Listening on http://127.0.0.1:${config.port}. Screening is ${config.screening}.`);

  const every = (ms: number, work: () => Promise<void>) =>
    setInterval(() => void work().catch((error) => console.error(safeMessage(error))), ms);
  const timers = [every(15_000, () => payments.process()), every(config.scanMinutes * 60_000, () => payments.scan())];

  const stop = () => {
    timers.forEach(clearInterval);
    server.close();
    process.exit(0); // every event is already on disk
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main().catch((error) => {
  console.error(safeMessage(error));
  process.exit(1);
});
