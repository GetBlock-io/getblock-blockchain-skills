import { createServer } from "node:http";
import { config } from "./config.js";
import type { Price, PriceFeed } from "./feeds/feed.js";
import { MarketDataFeed } from "./feeds/market-data.js";
import { RpcFeed } from "./feeds/rpc.js";
import { positionAfter, Risk } from "./risk.js";
import { simulateOrder } from "./solana.js";
import type { State } from "./state.js";
import { ExampleStrategy, type Strategy } from "./strategy.js";
import { usage } from "./usage.js";

export interface Options {
  strategy?: Strategy;
  feed?: PriceFeed;
  killFile?: string;
}

/** price feed -> strategy -> risk -> simulate -> paper order */
export class App {
  readonly state: State = { ready: false, position: 0 };
  readonly stats = { prices: 0, paperOrders: 0, rejected: 0, errors: 0 };
  readonly feed: PriceFeed;
  readonly risk: Risk;

  /** Called once when the CU budget is reached, after the app has stopped. */
  onBudgetReached: () => void = () => {};

  private readonly strategy: Strategy;
  private readonly server = createServer((req, res) => {
    if (req.url !== "/health") return void res.writeHead(404).end();
    const health = this.health();
    res.writeHead(health.ok ? 200 : 503, { "content-type": "application/json" }).end(JSON.stringify(health));
  });
  private budgetTimer?: NodeJS.Timeout;
  private busy = false;

  constructor(options: Options = {}) {
    this.strategy = options.strategy ?? new ExampleStrategy();
    this.feed = options.feed ?? (config.dataSource === "rpc" ? new RpcFeed() : new MarketDataFeed());
    this.risk = new Risk(config.limits, options.killFile ?? config.killFile);
    this.feed.onReady = (ready) => (this.state.ready = ready);
    this.feed.onPrice = (price) => void this.evaluate(price);
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(config.port, "127.0.0.1", resolve);
    });
    try {
      await this.feed.start();
    } catch (error) {
      this.stop();
      throw error;
    }
    if (config.cuBudget > 0) {
      this.budgetTimer = setInterval(() => {
        if (usage.cu < config.cuBudget) return;
        this.stop();
        this.onBudgetReached();
      }, 250);
    }
  }

  stop(): void {
    clearInterval(this.budgetTimer);
    this.feed.stop();
    this.state.ready = false;
    this.server.close();
  }

  health() {
    const { state, risk } = this;
    return {
      ok: state.ready && !risk.killed && !risk.isStale(state),
      mode: "paper",
      source: config.dataSource,
      killSwitch: risk.killed,
      ready: state.ready,
      price: state.price?.value ?? null,
      priceSlot: state.price?.slot ?? null,
      priceTime: state.price ? new Date(state.price.at).toISOString() : null,
      position: state.position,
      estimatedCu: usage.cu,
      ...this.stats,
      feed: this.feed.stats,
    };
  }

  private async evaluate(price: Price): Promise<void> {
    this.state.price = price;
    this.stats.prices++;
    if (this.busy) return; // an order is still being simulated
    this.busy = true;
    try {
      const order = this.strategy.onPrice(price.value);
      if (!order) return;

      const reason = this.risk.reject(order, this.state);
      if (reason) return this.rejected(reason);

      const simulation = await simulateOrder();
      if (simulation.error) return this.rejected(`simulation failed: ${simulation.error}`);

      // Conditions can change during the simulation, so check again before recording.
      const lateReason = this.risk.reject(order, this.state);
      if (lateReason) return this.rejected(lateReason);

      this.state.position = positionAfter(order, this.state);
      this.stats.paperOrders++;
      console.log(`PAPER ${order.side} ${order.size} at ${price.value.toFixed(4)}, position ${this.state.position}`);
    } catch (error) {
      this.stats.errors++;
      console.error("evaluation failed:", error instanceof Error ? error.message : error);
    } finally {
      this.busy = false;
    }
  }

  private rejected(reason: string): void {
    this.stats.rejected++;
    console.log(`order rejected: ${reason}`);
  }
}
