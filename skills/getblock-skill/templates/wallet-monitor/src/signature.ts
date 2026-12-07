import { createHmac, timingSafeEqual } from "node:crypto";

export type SignatureResult = "ok" | "no_secrets" | "malformed" | "expired" | "mismatch";

/** Checks the X-GetBlock-Signature header against the raw request body. */
export function verifySignature(
  header: string, body: Buffer, secrets: string[], now = Date.now() / 1000, tolerance = 300,
): SignatureResult {
  if (secrets.length === 0) return "no_secrets";

  let time: string | null = null;
  const signatures: Buffer[] = [];
  for (const element of header.split(",")) {
    const item = element.trim();
    const split = item.indexOf("=");
    if (split < 0) return "malformed";
    const key = item.slice(0, split);
    const value = item.slice(split + 1);
    if (key === "t") {
      if (time !== null || !/^\d{1,15}$/.test(value)) return "malformed";
      time = value;
    } else if (key === "v1") {
      if (!/^[0-9a-f]{64}$/i.test(value)) return "malformed";
      signatures.push(Buffer.from(value, "hex"));
    } // Unknown keys are ignored: the scheme can gain new ones.
  }
  if (time === null || signatures.length === 0) return "malformed";
  if (Math.abs(Math.floor(now) - Number(time)) > tolerance) return "expired";

  for (const secret of secrets) {
    const expected = createHmac("sha256", secret).update(`${time}.`).update(body).digest();
    if (signatures.some((signature) => timingSafeEqual(expected, signature))) return "ok";
  }
  return "mismatch";
}
