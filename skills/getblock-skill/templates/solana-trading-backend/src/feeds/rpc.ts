import { config } from "../config.js";
import { getEventsSince, getPoolPrice, loadPool, type ChainEvent, type Pool } from "../solana.js";
import { usage } from "../usage.js";
import { Connection } from "./connection.js";
import type { Price, PriceFeed } from "./feed.js";

const MAX_REMEMBERED = 50_000;
const RECOVERY_RETRY_MS = 3_000;

/** Remembers which events were seen, and where to resume after a disconnect. */
export class EventLog {
  lastSlot = 0;

  /** From a completed slot, so no event in a partly received slot is missed. */
  resumeFrom?: string;

  private readonly seen = new Set<string>();
  private newest?: string;

  /** Returns false for a duplicate. */
  add(event: ChainEvent): boolean {
    if (this.seen.has(event.signature)) return false;
    this.seen.add(event.signature);
    if (this.seen.size > MAX_REMEMBERED) this.seen.delete(this.seen.values().next().value!);

    if (event.slot > this.lastSlot) {
      this.resumeFrom = this.newest ?? event.signature;
      this.lastSlot = event.slot;
    }
    if (event.slot === this.lastSlot) this.newest = event.signature;
    return true;
  }

  has(signature: string): boolean {
    return this.seen.has(signature);
  }
}

/**
 * Fallback without a Market Data subscription. Watches one pool over an RPC WebSocket and
 * reads an approximate price from its balances. Every event received is billed.
 */
export class RpcFeed implements PriceFeed {
  onPrice: (price: Price) => void = () => {};
  onReady: (ready: boolean) => void = () => {};
  readonly stats = { events: 0, recovered: 0, reconnects: 0, errors: 0 };
  readonly log = new EventLog();

  private readonly connection: Connection;
  private pool?: Pool;
  private session = 0;
  private subscribedBefore = false;
  private gapStart?: string;
  private reading = false;
  private nextReadAt = 0;
  private priceSlot = 0;

  constructor() {
    this.connection = new Connection({
      url: config.wsUrl,
      method: "logsSubscribe",
      params: [{ mentions: [config.pool] }, { commitment: "confirmed" }],
      help: "Check GETBLOCK_WS_URL. It needs a ws token, in the right region.",
      onMessage: () => usage.units++,
      onSubscribed: () => {
        if (this.subscribedBefore) this.stats.reconnects++;
        this.subscribedBefore = true;
        void this.recover(this.session);
      },
      onDisconnected: () => {
        this.session++;
        this.gapStart ??= this.log.resumeFrom; // keep the oldest gap if it drops again
        this.onReady(false);
      },
      onData: ({ result: { context, value } }) => {
        if (!this.log.add({ signature: value.signature, slot: context.slot })) return;
        this.stats.events++;
        void this.readPrice();
      },
    });
  }

  async start(): Promise<void> {
    this.pool = await loadPool();
    await this.connection.start();
  }

  stop(): void {
    this.session++;
    this.connection.stop();
  }

  drop(reconnectAfterMs: number): void {
    this.connection.drop(reconnectAfterMs);
  }

  /** Fetches events missed while disconnected, and keeps trying until it succeeds. */
  private async recover(session: number): Promise<void> {
    while (session === this.session) {
      try {
        const missed = this.gapStart ? await getEventsSince(this.gapStart) : [];
        if (session !== this.session) return; // dropped again; the next connection retries
        for (const event of missed) if (this.log.add(event)) this.stats.recovered++;
        this.gapStart = undefined;
        this.onReady(true);
        return;
      } catch (error) {
        this.fail("recovery", error);
        await new Promise((resolve) => setTimeout(resolve, RECOVERY_RETRY_MS));
      }
    }
  }

  private async readPrice(): Promise<void> {
    if (this.reading || Date.now() < this.nextReadAt) return;
    this.reading = true;
    this.nextReadAt = Date.now() + config.priceIntervalMs;
    const { session } = this;
    const at = Date.now();
    try {
      const { price, slot } = await getPoolPrice(this.pool!);
      if (session !== this.session || slot < this.priceSlot) return;
      this.priceSlot = slot;
      this.onPrice({ value: price, slot, at });
    } catch (error) {
      this.fail("price read", error);
    } finally {
      this.reading = false;
    }
  }

  private fail(step: string, error: unknown): void {
    this.stats.errors++;
    console.error(`${step} failed:`, error instanceof Error ? error.message : error);
  }
}
