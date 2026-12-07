export interface Order {
  side: "buy" | "sell";
  /** In the quote token. */
  size: number;
}

/** Put your own logic behind this interface. */
export interface Strategy {
  onPrice(price: number): Order | null;
}

/**
 * EXAMPLE ONLY, not a trading recommendation.
 * Buys below a short moving average and sells above it.
 */
export class ExampleStrategy implements Strategy {
  private readonly prices: number[] = [];

  constructor(private readonly window = 5, private readonly threshold = 0.001) {}

  onPrice(price: number): Order | null {
    this.prices.push(price);
    if (this.prices.length > this.window) this.prices.shift();
    if (this.prices.length < this.window) return null;

    const average = this.prices.reduce((sum, p) => sum + p, 0) / this.prices.length;
    const change = (price - average) / average;
    if (change < -this.threshold) return { side: "buy", size: 50 };
    if (change > this.threshold) return { side: "sell", size: 50 };
    return null;
  }
}
