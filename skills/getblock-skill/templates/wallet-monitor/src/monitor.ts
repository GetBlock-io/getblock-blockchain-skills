import { sendAlert, transferAlert, type Alert } from "./alerts.js";
import { getHead, scanTokens, succeeded, toMovement, type Movement, type RawLog, type RawTransaction } from "./chain.js";
import { config, safeMessage } from "./config.js";
import { webhookStatus } from "./getblock.js";
import { checkWallet, riskOf, type CheckWallet } from "./risk.js";
import type { Store } from "./store.js";
import type { Wallets } from "./wallets.js";

interface WebhookEvent {
  eventId: string;
  removed: boolean;
  raw: RawLog | RawTransaction;
}

interface Options {
  send?: (alert: Alert) => Promise<void>;
  check?: CheckWallet;
  status?: () => Promise<string>;
}

const MAX_ATTEMPTS = 20;
const SCAN_DEPTH = 12; // leaves the newest blocks to the webhook, which also reports reorgs

/** webhook -> save -> is it worth an alert? -> risk check (optional) -> alert */
export class Monitor {
  readonly stats = { events: 0, duplicates: 0, alerts: 0, recovered: 0, lastScanAt: 0, webhook: "unknown" };
  private send: (alert: Alert) => Promise<void>;
  private check: CheckWallet;
  private status: () => Promise<string>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly store: Store, readonly wallets: Wallets, options: Options = {}) {
    this.send = options.send ?? sendAlert;
    this.check = options.check ?? checkWallet;
    this.status = options.status ?? webhookStatus;
  }

  /** Saves a verified webhook event. It must be on disk before the webhook is answered. */
  receive(body: string): void {
    const event = JSON.parse(body) as WebhookEvent;
    if (typeof event.eventId !== "string") throw new Error("event has no eventId");
    if (event.eventId.includes(":test:")) {
      this.store.addAlert(event.eventId, { kind: "test", text: "Wallet monitor: the test event arrived, and alerts are working." });
      return;
    }
    this.store.addEvent(`${event.eventId}:${event.removed ? "removed" : "new"}`, body) ? this.stats.events++ : this.stats.duplicates++;
  }

  /** Work runs one step at a time, so two updates never race. */
  private inOrder(work: () => Promise<void>): Promise<void> {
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
          this.store.finishEvent(key);
          this.problem(`${key}:failed`, `an event could not be processed: ${safeMessage(error)}`);
        }
      }
      await this.sendDue();
    });
  }

  private async apply(event: WebhookEvent): Promise<void> {
    const movement = toMovement(event.raw);
    if (!movement || !this.isWatched(movement)) return;

    if (event.removed) {
      const original = this.store.alert(movement.id);
      // Also stops a late first delivery from raising an alert for something already undone.
      if (!original) this.store.set(`removed_${movement.id}`, 1);
      else this.store.addAlert(`${movement.id}:reversed`, {
        ...original, kind: "reversed", text: `REVERSED: the network undid this transfer. It may be included again.\n${original.text}`,
      });
      return;
    }
    if (this.store.setting(`removed_${movement.id}`)) return;

    if (!movement.asset.contract) {
      const success = await succeeded(movement.tx);
      if (success === null) throw new Error("the node does not have this transaction yet");
      if (!success) return;
    }
    await this.alertFor(movement);
  }

  private isWatched = ({ from, to }: Movement) => this.wallets.has(from) || this.wallets.has(to);

  private async alertFor(movement: Movement): Promise<void> {
    if (this.store.alert(movement.id)) return;
    const other = this.wallets.has(movement.from) ? movement.to : movement.from;
    const risk = this.wallets.has(other) ? null : await riskOf(other, this.store, this.check);
    this.store.addAlert(movement.id, transferAlert(movement, this.wallets, risk));
  }

  private problem(id: string, text: string): void {
    this.store.addAlert(id, { kind: "problem", text: `WALLET MONITOR PROBLEM: ${text}` });
  }

  private async sendDue(): Promise<void> {
    for (const { id, alert } of this.store.dueAlerts()) {
      try {
        await this.send(alert);
        this.store.alertSent(id);
        this.stats.alerts++;
      } catch (error) {
        this.store.alertFailed(id);
        console.error(`Alert not sent, will retry: ${safeMessage(error)}`);
      }
    }
  }

  /**
   * Finds token transfers whose delivery was lost, and warns when the webhook is not active.
   * Webhooks are not replayed after an outage. ETH transfers leave no log, so a scan cannot
   * find them: that is why the warning matters.
   */
  scan(): Promise<void> {
    return this.inOrder(async () => {
      await this.checkWebhook();
      const target = (await getHead()) - SCAN_DEPTH;
      const last = this.store.setting("scanned_to");
      if (last !== null && target > last) {
        for (const movement of await scanTokens([...this.wallets.keys()], last + 1, target)) {
          if (this.store.alert(movement.id)) continue;
          this.stats.recovered++;
          console.warn(`Found a transfer the webhook did not deliver: ${movement.tx}`);
          await this.alertFor(movement);
        }
      }
      if (last === null || target > last) this.store.set("scanned_to", target);
      this.stats.lastScanAt = Date.now();
      await this.sendDue();
    });
  }

  private async checkWebhook(): Promise<void> {
    if (!config.webhookId) return;
    let status: string;
    try {
      status = await this.status();
    } catch (error) {
      console.error(`Could not read the webhook status: ${safeMessage(error)}`);
      this.stats.webhook = "unknown";
      return;
    }
    const wasDown = this.store.setting("webhook_down") === 1;
    if (status !== "active" && !wasDown) {
      this.problem(`down:${Date.now()}`, `the webhook is "${status}", so transfers are being missed. Fix the cause, then run: npm run webhook -- resume`);
    } else if (status === "active" && wasDown) {
      this.problem(`up:${Date.now()}`, "the webhook is active again. Check your wallets for ETH transfers made while it was down.");
    }
    this.store.set("webhook_down", status === "active" ? 0 : 1);
    this.stats.webhook = status;
  }

  health() {
    const stuckAlerts = this.store.stuckAlerts();
    const scanned = Date.now() - this.stats.lastScanAt < (config.scanMinutes * 2 + 1) * 60_000;
    return { ok: scanned && this.stats.webhook === "active" && stuckAlerts === 0, wallets: this.wallets.size, stuckAlerts, ...this.stats };
  }
}
