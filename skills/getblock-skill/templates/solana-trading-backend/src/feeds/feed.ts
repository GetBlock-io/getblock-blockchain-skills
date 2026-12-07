export interface Price {
  value: number;
  slot: number;
  /** When the price was current, in milliseconds. Used to detect stale data. */
  at: number;
}

/** Implement this to add another source, such as Yellowstone gRPC. */
export interface PriceFeed {
  onPrice: (price: Price) => void;
  /** False while disconnected or catching up. Orders are blocked until it is true. */
  onReady: (ready: boolean) => void;
  readonly stats: Record<string, number>;
  /** Resolves once subscribed. Rejects if the first connection fails. */
  start(): Promise<void>;
  stop(): void;
  /** Closes the connection on purpose, to test recovery. */
  drop(reconnectAfterMs: number): void;
}
