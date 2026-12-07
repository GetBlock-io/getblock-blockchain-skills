import type { Invoice, StoredTransfer } from "./store.js";

export type Status = "open" | "pending" | "underpaid" | "paid" | "review" | "expired";
export type HoldReason = "late" | "wrong_token" | "high_risk" | "screening_failed";

/** Why a confirmed transfer needs a person to look at it. Null when it does not. */
export function holdReason(invoice: Invoice, transfer: StoredTransfer): HoldReason | null {
  if (!transfer.allowed && transfer.token !== invoice.token) return "wrong_token";
  if (!transfer.allowed && transfer.time > invoice.expiresAt) return "late";
  return transfer.screening === "high_risk" || transfer.screening === "screening_failed" ? transfer.screening : null;
}

export interface Summary {
  status: Status;
  /** Confirmed and accepted. */
  accepted: bigint;
  held: StoredTransfer[];
  /** The next transfer to screen. Set only when screening it could complete the invoice. */
  toScreen: StoredTransfer | null;
}

const sum = (transfers: StoredTransfer[]) => transfers.reduce((total, t) => total + t.amount, 0n);

/** Works out the status from the stored transfers, so repeats and event order do not matter. */
export function summarize(
  invoice: Invoice, transfers: StoredTransfer[], screening: boolean, now = Date.now() / 1000,
): Summary {
  const confirmed = transfers.filter((t) => t.state === "confirmed");
  const held = confirmed.filter((t) => holdReason(invoice, t) !== null);
  const usable = confirmed.filter((t) => holdReason(invoice, t) === null);
  const isAccepted = (t: StoredTransfer) => t.screening === "clear" || t.screening === "accepted" || !screening;
  const accepted = sum(usable.filter(isAccepted));

  const result = (status: Status, toScreen: StoredTransfer | null = null): Summary => ({ status, accepted, held, toScreen });
  if (accepted >= invoice.amount) return result("paid");
  if (sum(usable) >= invoice.amount) {
    // Largest first, so tiny unwanted transfers are not screened at your cost.
    const [next] = usable.filter((t) => !isAccepted(t)).sort((a, b) => (a.amount > b.amount ? -1 : 1));
    return result("pending", next);
  }
  if (held.length > 0) return result("review");
  if (transfers.some((t) => t.state === "pending")) return result("pending");
  if (usable.length > 0) return result("underpaid");
  return result(now > invoice.expiresAt ? "expired" : "open");
}
