/**
 * Manages the GetBlock webhook for this app.
 *
 *   npm run webhook -- create https://pay.example.com   create it, or update its URL and addresses
 *   npm run webhook -- test                             send a test event (free)
 *   npm run webhook -- status
 *   npm run webhook -- delete
 */
import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { readAddresses } from "../src/addresses.js";
import { safeMessage, TRANSFER_TOPIC } from "../src/chain.js";
import { config, TOKENS } from "../src/config.js";

const API = "https://public-api.getblock.io/api/v1";
const PATH = "/webhooks/getblock";

async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} returned HTTP ${response.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** Saves a value in .env without printing it. */
function saveEnv(name: string, value: string): void {
  const lines = readFileSync(".env", "utf8").replace(/\n$/, "").split("\n");
  const index = lines.findIndex((line) => line.startsWith(`${name}=`));
  if (index >= 0) lines[index] = `${name}=${value}`;
  else lines.push(`${name}=${value}`);
  writeFileSync(".env", `${lines.join("\n")}\n`);
  chmodSync(".env", 0o600);
  process.env[name] = value;
}

const saved = (name: string) => process.env[name]?.trim() ?? "";
function webhookId(): string {
  if (!saved("WEBHOOK_ID")) throw new Error("There is no webhook yet. Run: npm run webhook -- create <public https URL>");
  return saved("WEBHOOK_ID");
}

async function create(base: string | undefined): Promise<void> {
  if (!base || !URL.canParse(base) || new URL(base).protocol !== "https:") {
    throw new Error("Give the public https URL of this app, for example https://pay.example.com");
  }
  const target = base.replace(/\/+$/, "") + PATH;
  const addresses = readAddresses();
  if (!config.appKey) saveEnv("APP_API_KEY", randomBytes(32).toString("hex"));

  if (saved("ADDRESS_LIST_ID")) await api("PUT", `/address-lists/${saved("ADDRESS_LIST_ID")}/entries`, { addresses });
  else {
    const name = `payment addresses ${randomBytes(3).toString("hex")}`; // names are unique per account
    saveEnv("ADDRESS_LIST_ID", (await api("POST", "/address-lists", { name, addresses })).id);
  }

  if (saved("WEBHOOK_ID")) {
    await api("PATCH", `/webhooks/${webhookId()}`, { target_url: target, confirm_depth: config.confirmations });
    console.log(`Updated ${webhookId()}: ${addresses.length} address(es), ${target}`);
    return;
  }
  const webhook = await api("POST", "/webhooks", {
    name: "crypto payments",
    chain: "eth",
    network: "mainnet",
    trigger_type: "address_activity", // the trigger to use with address lists
    phases: ["unconfirmed", "confirmed"],
    confirm_depth: config.confirmations,
    target_url: target,
    // Only USDC and USDT arriving at your addresses, so you do not pay for spam tokens.
    filters: {
      all: [
        { type: "contract", in: Object.values(TOKENS) },
        { type: "topic", position: 0, in: [TRANSFER_TOPIC] },
        { type: "address", dir: "in", list_refs: [saved("ADDRESS_LIST_ID")] },
      ],
    },
  });
  // The secret is shown only once.
  saveEnv("WEBHOOK_SECRETS", webhook.secret);
  saveEnv("WEBHOOK_ID", webhook.id);
  console.log(`Created ${webhook.id}: ${addresses.length} address(es), ${target}`);
  console.log("The signing secret is in .env. Restart the app, then run: npm run webhook -- test");
  console.log("Allow about 2 minutes before real payments are delivered. The scan finds any earlier ones.");
}

async function main(): Promise<void> {
  if (!config.apiKey) throw new Error("GETBLOCK_API_KEY is not set. See .env.example.");
  const [command, url] = process.argv.slice(2);
  if (command === "create") return create(url);
  if (command === "test") {
    await api("POST", `/webhooks/${webhookId()}/test`);
    console.log('Sent. The app should log "Test event received".');
  } else if (command === "status") {
    const { status, target_url, confirm_depth } = await api("GET", `/webhooks/${webhookId()}`);
    console.log({ status, target_url, confirm_depth });
  } else if (command === "delete") {
    if (saved("WEBHOOK_ID")) await api("DELETE", `/webhooks/${webhookId()}`);
    saveEnv("WEBHOOK_ID", "");
    saveEnv("WEBHOOK_SECRETS", "");
    // The list can be deleted only after the webhook that uses it.
    if (saved("ADDRESS_LIST_ID")) await api("DELETE", `/address-lists/${saved("ADDRESS_LIST_ID")}`);
    saveEnv("ADDRESS_LIST_ID", "");
    console.log("Deleted the webhook and its address list.");
  } else throw new Error("Use one of: create <url>, test, status, delete");
}

main().catch((error) => {
  console.error(safeMessage(error));
  process.exit(1);
});
