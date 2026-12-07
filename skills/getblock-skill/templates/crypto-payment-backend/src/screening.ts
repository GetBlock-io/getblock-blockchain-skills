import { config } from "./config.js";
import type { Transfer } from "./chain.js";

export interface ScreeningResult {
  result: "clear" | "high_risk" | "screening_failed";
  score: number | null;
}
export type Screen = (transfer: Transfer) => Promise<ScreeningResult>;

/**
 * Reads a Crypto AML transaction check. The payer must be listed in it: a score of 0 with no
 * counterparties means nothing was screened, not that the payment is safe.
 */
export function readResult(body: unknown, payer: string): ScreeningResult {
  const data = (body as { data?: { riskScore?: unknown; counterparties?: { in?: Record<string, unknown> } } } | null)?.data;
  const score = data?.riskScore;
  const payers = Object.keys(data?.counterparties?.in ?? {}).map((address) => address.toLowerCase());
  if (typeof score !== "number" || !Number.isFinite(score) || !payers.includes(payer)) {
    return { result: "screening_failed", score: null };
  }
  return { result: score >= config.maxRisk ? "high_risk" : "clear", score };
}

/** Each call is billed, so it is made once. Any problem holds the payment for review. */
export const screenPayment: Screen = async (transfer) => {
  try {
    const response = await fetch("https://services.getblock.io/v1/aml/tx-check", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ tx: transfer.tx, network: "eth", asset: transfer.token.toLowerCase() }),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) {
      const result = readResult(await response.json(), transfer.from);
      if (result.result === "screening_failed") {
        console.error(`Screening has no score for the payer of ${transfer.tx}. It may be too new: try again later.`);
      }
      return result;
    }
    console.error(`Screening returned HTTP ${response.status}`);
  } catch {
    console.error("Screening request failed");
  }
  return { result: "screening_failed", score: null };
};
