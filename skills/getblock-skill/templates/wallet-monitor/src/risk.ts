import { isContract } from "./chain.js";
import { config } from "./config.js";
import type { Store } from "./store.js";

export type CheckWallet = (address: string) => Promise<string>;

/** Reads a Wallet Risk response. Anything unexpected is "check failed", never "low". */
export function readRisk(body: unknown, address: string): string {
  const data = (body as { data?: Record<string, any> } | null)?.data;
  const probability = Number.parseFloat(data?.probabilityFraud); // text in the response
  if (String(data?.walletAddress).toLowerCase() !== address || !(probability >= 0 && probability <= 1)) return "check failed";

  // Each flag is "0" or "1". data_source is free text, not a flag.
  const flags = Object.entries(data?.forensic_details ?? {})
    .filter(([name, value]) => name !== "data_source" && Number(value) > 0)
    .map(([name]) => name.replaceAll("_", " "));
  if ((data?.sanctionData ?? []).some((entry: any) => entry?.isSanctioned === true)) flags.push("sanctions match");

  if (flags.length > 0) return `HIGH (${[...new Set(flags)].join(", ")})`;
  if (data?.status === "Fraud" || probability >= 0.5) return `HIGH (fraud probability ${Math.round(probability * 100)}%)`;
  if (data?.status === "New Address") return "unknown (new address)";
  if (data?.status !== "Not Fraud") return "check failed";
  return probability >= 0.2 ? `medium (fraud probability ${Math.round(probability * 100)}%)` : "low";
}

/** One billed request. It is not retried. */
export const checkWallet: CheckWallet = async (address) => {
  try {
    const response = await fetch("https://services.getblock.io/v1/wallet-audit/check", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ network: "ETH", address }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return readRisk(await response.json(), address);
    console.error(`Risk check returned HTTP ${response.status}`);
  } catch {
    console.error("Risk check request failed");
  }
  return "check failed";
};

/** Uses a result from the last 24 hours when there is one, and respects the daily limit. */
export async function riskOf(address: string, store: Store, check: CheckWallet): Promise<string | null> {
  if (config.riskChecksPerDay === 0) return null;
  const known = store.risk(address);
  if (known) return known;
  if (await isContract(address)) return "not checked (contract)"; // the product covers wallets only
  if (!store.useRiskCheck(config.riskChecksPerDay)) return "not checked (daily limit reached)";
  const result = await check(address);
  if (result !== "check failed") store.saveRisk(address, result);
  return result;
}
