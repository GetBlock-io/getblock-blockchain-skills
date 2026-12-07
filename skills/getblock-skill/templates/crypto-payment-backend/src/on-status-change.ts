import type { Status } from "./invoice-status.js";
import type { Invoice } from "./store.js";

/**
 * Your code goes here: ship the order, send the email, alert someone about a review.
 *
 * Act on "paid", never on "pending". This can run twice for the same status after a crash, so
 * make it safe to repeat. If it throws, it is tried again.
 */
export async function onStatusChange(invoice: Invoice, status: Status): Promise<void> {
  console.log(`Invoice ${invoice.id}: ${invoice.notified} -> ${status}`);
}
