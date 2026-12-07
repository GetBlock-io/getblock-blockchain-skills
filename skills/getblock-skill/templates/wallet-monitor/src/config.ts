import "dotenv/config";

const optional = (name: string) => process.env[name]?.trim() ?? "";

function required(name: string): string {
  const value = optional(name);
  if (!value || value.includes("<")) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

function number(name: string, fallback: number, min: number, max: number): number {
  const value = Number(optional(name) || fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

export const config = {
  rpcUrl: required("GETBLOCK_RPC_URL"),
  /** Account API key. Used to manage the webhook and for risk checks. */
  apiKey: optional("GETBLOCK_API_KEY"),
  /** Signing secrets, comma-separated. Two are valid while you rotate. */
  webhookSecrets: optional("WEBHOOK_SECRETS").split(",").map((s) => s.trim()).filter(Boolean),
  webhookId: optional("WEBHOOK_ID"),

  /** Where alerts go: Slack, Discord, or any URL. Empty prints them only. Treat it as a secret. */
  alertUrl: optional("ALERT_URL"),
  /** 0 turns risk checks off. */
  riskChecksPerDay: number("RISK_CHECKS_PER_DAY", 0, 0, 100_000),
  scanMinutes: number("SCAN_MINUTES", 10, 1, 1_440),

  walletFile: "wallets.txt",
  database: optional("DATABASE") || "monitor.db",
  port: number("PORT", 8787, 0, 65_535),
};

/** Error text without credentials. The endpoint URL and the alert URL both contain one. */
export function safeMessage(error: unknown): string {
  const text = (error as { shortMessage?: string })?.shortMessage ?? (error instanceof Error ? error.message : String(error));
  const token = new URL(config.rpcUrl).pathname.replaceAll("/", "");
  return [token, config.apiKey, config.alertUrl, ...config.webhookSecrets]
    .filter(Boolean)
    .reduce((safe, secret) => safe.replaceAll(secret, "[hidden]"), text);
}
