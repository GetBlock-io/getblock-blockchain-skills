import { formatUnits } from "viem";
import type { Movement } from "./chain.js";
import { config } from "./config.js";
import { short, type Wallets } from "./wallets.js";

export interface Alert {
  kind: "transfer" | "reversed" | "problem" | "test";
  text: string;
  direction?: "in" | "out" | "internal";
  asset?: string;
  amount?: string;
  from?: string;
  to?: string;
  tx?: string;
  risk?: string | null;
}

export function transferAlert(movement: Movement, wallets: Wallets, risk: string | null): Alert {
  const { asset, from, to, tx } = movement;
  const direction = wallets.has(from) && wallets.has(to) ? "internal" : wallets.has(from) ? "out" : "in";
  const amount = formatUnits(movement.amount, asset.decimals);
  // Unknown addresses are shown in full: scammers create look-alikes with the same first and last characters.
  const name = (address: string) => (wallets.has(address) ? `${wallets.get(address)} (${short(address)})` : address);
  const text = [
    `${direction.toUpperCase()}: ${amount} ${asset.symbol}`,
    `From: ${name(from)}`,
    `To: ${name(to)}`,
    ...(risk ? [`Risk of the other party: ${risk}`] : []),
    `https://etherscan.io/tx/${tx}`,
  ].join("\n");
  return { kind: "transfer", text, direction, asset: asset.symbol, amount, from, to, tx, risk };
}

/** Slack and Discord each expect their own format. Any other URL gets the whole alert as JSON. */
export function formatFor(url: string, alert: Alert): unknown {
  const { hostname } = new URL(url);
  if (hostname === "hooks.slack.com") {
    return { text: alert.text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") };
  }
  if (hostname === "discord.com" || hostname === "discordapp.com") return { content: alert.text, allowed_mentions: { parse: [] } };
  return alert;
}

export async function sendAlert(alert: Alert): Promise<void> {
  console.log(`\n${alert.text}`);
  if (!config.alertUrl) return;
  const response = await fetch(config.alertUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(formatFor(config.alertUrl, alert)),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`the alert URL returned HTTP ${response.status}`);
}
