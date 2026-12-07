/**
 * Manages the GetBlock webhook for this app.
 *
 *   npm run webhook -- create https://monitor.example.com   create it, or update its URL, wallets, and tokens
 *   npm run webhook -- test                                 send a test event (free)
 *   npm run webhook -- status
 *   npm run webhook -- resume                               restart it after a pause
 *   npm run webhook -- delete
 */
import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { TOKEN_CONTRACTS } from "../src/assets.js";
import { TRANSFER_TOPIC } from "../src/chain.js";
import { config, safeMessage } from "../src/config.js";
import { api } from "../src/getblock.js";
import { readWallets } from "../src/wallets.js";

const PATH = "/webhooks/getblock";

/** Token and NFT events. Leaving these out keeps ETH transfers, which have no topics. */
const TOKEN_TOPICS = [
  TRANSFER_TOPIC,
  "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925", // Approval
  "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31", // ApprovalForAll
  "0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62", // TransferSingle
  "0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb", // TransferBatch
];

/** ETH and the listed tokens, to or from your wallets. Spam tokens are never sent, or billed. */
const filtersFor = (listId: string) => {
  const notAToken = { not: { type: "topic", position: 0, in: TOKEN_TOPICS } };
  const listed = { all: [{ type: "contract", in: TOKEN_CONTRACTS }, { type: "topic", position: 0, in: [TRANSFER_TOPIC] }] };
  return { all: [
    { type: "address", dir: "any", list_refs: [listId] },
    TOKEN_CONTRACTS.length > 0 ? { any: [listed, notAToken] } : notAToken,
  ] };
};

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
    throw new Error("Give the public https URL of this app, for example https://monitor.example.com");
  }
  const target = base.replace(/\/+$/, "") + PATH;
  const addresses = [...readWallets().keys()];

  if (saved("ADDRESS_LIST_ID")) await api("PUT", `/address-lists/${saved("ADDRESS_LIST_ID")}/entries`, { addresses });
  else {
    const name = `watched wallets ${randomBytes(3).toString("hex")}`; // names are unique per account
    saveEnv("ADDRESS_LIST_ID", (await api("POST", "/address-lists", { name, addresses })).id);
  }
  const filters = filtersFor(saved("ADDRESS_LIST_ID"));

  if (saved("WEBHOOK_ID")) {
    await api("PATCH", `/webhooks/${webhookId()}`, { target_url: target, filters });
    console.log(`Updated ${webhookId()}: ${addresses.length} wallet(s), ${target}. Restart the app.`);
    return;
  }
  const webhook = await api("POST", "/webhooks", {
    name: "wallet monitor",
    chain: "eth",
    network: "mainnet",
    trigger_type: "address_activity",
    phases: ["unconfirmed"], // the fastest alert; reorg corrections come with this phase too
    target_url: target,
    filters,
  });
  // The secret is shown only once.
  saveEnv("WEBHOOK_SECRETS", webhook.secret);
  saveEnv("WEBHOOK_ID", webhook.id);
  console.log(`Created ${webhook.id}: ${addresses.length} wallet(s), ${target}`);
  console.log("The signing secret is in .env. Start the app, then run: npm run webhook -- test");
  console.log("Allow about 2 minutes before real transfers are delivered.");
}

async function main(): Promise<void> {
  if (!config.apiKey) throw new Error("GETBLOCK_API_KEY is not set. See .env.example.");
  const [command, url] = process.argv.slice(2);
  if (command === "create") return create(url);
  if (command === "test") {
    await api("POST", `/webhooks/${webhookId()}/test`);
    console.log("Sent. You should receive a test alert.");
  } else if (command === "status") {
    const { status, target_url } = await api("GET", `/webhooks/${webhookId()}`);
    console.log({ status, target_url });
  } else if (command === "resume") {
    await api("POST", `/webhooks/${webhookId()}/resume`);
    console.log("Resumed. Transfers made while it was paused are not sent.");
  } else if (command === "delete") {
    if (saved("WEBHOOK_ID")) await api("DELETE", `/webhooks/${webhookId()}`);
    saveEnv("WEBHOOK_ID", "");
    saveEnv("WEBHOOK_SECRETS", "");
    // The list can be deleted only after the webhook that uses it.
    if (saved("ADDRESS_LIST_ID")) await api("DELETE", `/address-lists/${saved("ADDRESS_LIST_ID")}`);
    saveEnv("ADDRESS_LIST_ID", "");
    console.log("Deleted the webhook and its address list.");
  } else throw new Error("Use one of: create <url>, test, status, resume, delete");
}

main().catch((error) => {
  console.error(safeMessage(error));
  process.exit(1);
});
