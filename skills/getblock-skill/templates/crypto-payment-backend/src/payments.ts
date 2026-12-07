import { findOnChain, getHead, safeMessage, scanTransfers, toTransfer, type RawLog, type Transfer } from "./chain.js";
import { config, type Token } from "./config.js";
import { holdReason, summarize, type Status } from "./invoice-status.js";
import { onStatusChange } from "./on-status-change.js";
import { screenPayment, type Screen } from "./screening.js";
import type { Invoice, Store } from "./store.js";

interface WebhookEvent {
  eventId: string;
  confirmed: boolean;
  removed: boolean;
  block: { timestamp?: string };
  raw: RawLog;
}

interface Options {
  screen?: Screen;
  onStatusChange?: (invoice: Invoice, status: Status) => Promise<void>;
}

const MAX_ATTEMPTS = 20;

export class Payments {
  readonly stats = { events: 0, duplicates: 0, recovered: 0, lastScanAt: 0 };
  private screen: Screen;
  private notify: (invoice: Invoice, status: Status) => Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly store: Store, options: Options = {}) {
    this.screen = options.screen ?? screenPayment;
    this.notify = options.onStatusChange ?? onStatusChange;
  }

  /** Saves a verified webhook event. It must be on disk before the webhook is answered. */
  receive(body: string): void {
    const event = JSON.parse(body) as WebhookEvent;
    if (typeof event.eventId !== "string") throw new Error("event has no eventId");
    if (event.eventId.includes(":test:")) {
      console.log("Test event received");
      return;
    }
    const phase = event.removed ? "removed" : event.confirmed ? "confirmed" : "unconfirmed";
    this.store.addEvent(`${event.eventId}:${phase}`, body) ? this.stats.events++ : this.stats.duplicates++;
  }

  /** Work runs one step at a time, so two updates never race. */
  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  process(): Promise<void> {
    return this.inOrder(async () => {
      for (const { key, body, attempts } of this.store.openEvents()) {
        try {
          await this.apply(JSON.parse(body) as WebhookEvent);
          this.store.finishEvent(key);
        } catch (error) {
          this.store.retryEvent(key);
          if (attempts + 1 < MAX_ATTEMPTS) continue;
          this.store.finishEvent(key); // the scan still covers this block
          console.error(`Gave up on an event, leaving it to the scan: ${safeMessage(error)}`);
        }
      }
      await this.updateInvoices();
    });
  }

  private async apply(event: WebhookEvent): Promise<void> {
    const transfer = toTransfer(event.raw, Number(event.block.timestamp ?? Math.floor(Date.now() / 1000)));
    if (!transfer || !this.store.invoiceAt(transfer.to)) return;

    if (!event.confirmed && !event.removed) return this.store.addPending(transfer);

    // Money only counts, or stops counting, after the chain agrees.
    const onChain = await findOnChain(transfer.tx, transfer.id);
    if (event.removed) {
      if (!onChain) this.store.setRemoved(transfer);
      return;
    }
    if (!onChain) throw new Error("confirmed transfer was not found on-chain");
    this.store.addPending(onChain);
    if ((await getHead()) - onChain.block < config.confirmations) throw new Error("the node has not reached the depth yet");
    this.store.setConfirmed(onChain);
  }

  /**
   * Reads confirmed blocks directly. Webhooks are not replayed after an outage, so this is what
   * finds a payment whose delivery was lost.
   */
  scan(): Promise<void> {
    return this.inOrder(async () => {
      const target = (await getHead()) - config.confirmations;
      const last = this.store.scannedTo();
      if (last === null) this.store.setScannedTo(target); // first run: there is nothing older to find
      else if (target > last) {
        const addresses = this.store.invoices().map((invoice) => invoice.address);
        const found = await scanTransfers(addresses, last + 1, target);
        for (const transfer of found) this.record(transfer);
        // Anything still pending in these blocks was reorganized away, unless the chain has it.
        for (const pending of this.store.pendingUpTo(target)) {
          const onChain = await findOnChain(pending.tx, pending.id);
          onChain ? this.store.setConfirmed(onChain) : this.store.setRemoved(pending);
        }
        this.store.setScannedTo(target);
      }
      this.stats.lastScanAt = Date.now();
      await this.updateInvoices();
    });
  }

  private record(transfer: Transfer): void {
    if (!this.store.transfer(transfer.id)) {
      this.stats.recovered++;
      console.warn(`Found a payment the webhook did not deliver: ${transfer.tx}. Check the webhook's status.`);
    }
    this.store.setConfirmed(transfer);
  }

  /** Screens what needs screening, then reports every status that changed. */
  private async updateInvoices(): Promise<void> {
    for (const invoice of this.store.invoices()) {
      let summary = this.summary(invoice);
      while (summary.toScreen) {
        const { result, score } = await this.screen(summary.toScreen);
        this.store.setScreening(summary.toScreen.id, result, score);
        summary = this.summary(invoice);
      }
      if (summary.status === invoice.notified) continue;
      try {
        await this.notify(invoice, summary.status);
        this.store.setNotified(invoice.id, summary.status);
      } catch (error) {
        console.error(`onStatusChange failed for ${invoice.id}, will retry: ${safeMessage(error)}`);
      }
    }
  }

  summary(invoice: Invoice) {
    return summarize(invoice, this.store.transfersTo(invoice.address), config.screening === "on");
  }

  createInvoice(id: string, token: Token, amount: bigint): Invoice | null {
    return this.store.createInvoice(id, token, amount, config.invoiceMinutes);
  }

  /** Screens failed payments again. Each one is billed again. */
  rescreen(invoice: Invoice): Promise<void> {
    return this.inOrder(async () => {
      for (const transfer of this.store.transfersTo(invoice.address)) {
        if (transfer.screening === "screening_failed") this.store.setScreening(transfer.id, null, null);
      }
      await this.updateInvoices();
    });
  }

  /**
   * A person accepts what is held right now, for the reason shown. A late payment that is allowed
   * is still screened, so it can come back for a second review.
   */
  approve(invoice: Invoice): Promise<void> {
    return this.inOrder(async () => {
      for (const transfer of this.summary(invoice).held) {
        const reason = holdReason(invoice, transfer);
        if (reason === "late" || reason === "wrong_token") this.store.allow(transfer.id);
        else this.store.setScreening(transfer.id, "accepted", transfer.score);
      }
      await this.updateInvoices();
    });
  }
}
