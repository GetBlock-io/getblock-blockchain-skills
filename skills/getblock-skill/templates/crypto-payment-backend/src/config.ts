import "dotenv/config";

const optional = (name: string) => process.env[name]?.trim() ?? "";

function required(name: string): string {
  const value = optional(name);
  if (!value || value.includes("<")) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

function number(name: string, fallback: number, min: number, max: number): number {
  const value = Number(optional(name) || fallback);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number from ${min} to ${max}.`);
  }
  return value;
}

const screening = optional("SCREENING") || "on";
if (screening !== "on" && screening !== "off") throw new Error('SCREENING must be "on" or "off".');

export const config = {
  rpcUrl: required("GETBLOCK_RPC_URL"),
  /** Account API key. Used to manage the webhook and to screen payments. */
  apiKey: optional("GETBLOCK_API_KEY"),
  /** Signing secrets, comma-separated. Two are valid while you rotate. */
  webhookSecrets: optional("WEBHOOK_SECRETS").split(",").map((s) => s.trim()).filter(Boolean),
  /** Protects /invoices. Your own backend sends it as a bearer token. */
  appKey: optional("APP_API_KEY"),

  /** A payment counts once its block has this many blocks on top of it. */
  confirmations: Math.round(number("CONFIRMATIONS", 96, 2, 96)),
  invoiceMinutes: number("INVOICE_MINUTES", 60, 1, 525_600),
  scanMinutes: number("SCAN_MINUTES", 10, 1, 1_440),

  screening: screening as "on" | "off",
  /** Payments that score this or higher are held for review. */
  maxRisk: number("MAX_RISK_SCORE", 50, 1, 100),

  addressFile: "addresses.txt",
  database: optional("DATABASE") || "payments.db",
  port: number("PORT", 8787, 0, 65_535),
};

/** Ethereum mainnet. Both tokens have 6 decimals. */
export const DECIMALS = 6;
export const TOKENS = {
  USDC: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
  USDT: "0xdac17f958d2ee523a2206206994597c13d831ec7",
} as const;
export type Token = keyof typeof TOKENS;

export const tokenAt = (contract: string): Token | undefined =>
  (Object.keys(TOKENS) as Token[]).find((token) => TOKENS[token] === contract.toLowerCase());
