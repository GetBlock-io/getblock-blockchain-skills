import { config } from "../config.js";
import { Connection } from "./connection.js";
import type { Price, PriceFeed } from "./feed.js";

const WINDOW = "10s";

export interface VwapRow {
  id: number;
  base: string;
  quote: string;
  slot: string;
  timestamp: string;
  window_start: string;
  vwap: string;
}

export interface Changes {
  inserts?: VwapRow[];
  updates?: VwapRow[];
  deletes?: VwapRow[];
}

/**
 * Keeps the current rows. Data arrives before it is final, so a row can be corrected by an
 * update or removed by a delete.
 */
export class VwapRows {
  private readonly rows = new Map<number, VwapRow>();

  apply({ inserts = [], updates = [], deletes = [] }: Changes): void {
    for (const row of [...inserts, ...updates]) this.rows.set(row.id, row);
    for (const row of deletes) this.rows.delete(row.id);
  }

  clear(): void {
    this.rows.clear();
  }

  /** The newest window's price, or null if there is none. */
  latest(): Price | null {
    let newest: VwapRow | undefined;
    for (const row of this.rows.values()) {
      if (!newest || row.window_start > newest.window_start) newest = row;
    }
    if (!newest) return null;
    const price = { value: Number(newest.vwap), slot: Number(newest.slot), at: Date.parse(newest.timestamp) };
    return price.value > 0 && Number.isFinite(price.value) && Number.isFinite(price.at) ? price : null;
  }
}

/** Volume-weighted average price across supported venues, from Solana Market Data. */
export class MarketDataFeed implements PriceFeed {
  onPrice: (price: Price) => void = () => {};
  onReady: (ready: boolean) => void = () => {};
  readonly stats = { messages: 0, reconnects: 0 };

  private readonly rows = new VwapRows();
  private readonly connection: Connection;
  private subscribedBefore = false;

  constructor() {
    const url = new URL(config.marketDataUrl);
    url.searchParams.set("apiKey", config.marketDataKey);
    this.connection = new Connection({
      url: url.href,
      method: "getblock_subscribe",
      params: [{
        source: "market",
        topic: "vwap",
        params: {
          base: config.baseMint,
          quote: config.quoteMint,
          window: WINDOW,
          hydrate: 2, // sends the current rows on every connect, so there is no gap to fill
          throttle: `${config.priceIntervalMs}ms`,
        },
      }],
      help: "Check GETBLOCK_MARKET_DATA_API_KEY, and that Solana Market Data is active on the account.",
      onSubscribed: () => {
        if (this.subscribedBefore) this.stats.reconnects++;
        this.subscribedBefore = true;
      },
      onDisconnected: () => {
        this.rows.clear();
        this.onReady(false);
      },
      onData: ({ result }) => this.receive(result),
    });
  }

  start(): Promise<void> {
    return this.connection.start();
  }

  stop(): void {
    this.connection.stop();
  }

  drop(reconnectAfterMs: number): void {
    this.connection.drop(reconnectAfterMs);
  }

  private receive(changes: Changes): void {
    this.stats.messages++;
    this.rows.apply(changes);
    const price = this.rows.latest();
    this.onReady(price !== null);
    if (price) this.onPrice(price);
  }
}
