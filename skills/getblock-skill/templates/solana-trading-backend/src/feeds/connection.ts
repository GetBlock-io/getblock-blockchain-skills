const FIRST_CONNECT_MS = 15_000;
const IDLE_MS = 60_000;
const MAX_BACKOFF_MS = 30_000;

interface Options {
  /** May contain a credential, so it is never logged. */
  url: string;
  method: string;
  params: unknown[];
  /** Shown if the first connection fails. */
  help: string;
  onSubscribed: () => void;
  onDisconnected: () => void;
  onData: (params: any) => void;
  /** Called for every message received. */
  onMessage?: () => void;
}

/** One WebSocket subscription that reconnects and resubscribes by itself. */
export class Connection {
  private socket?: WebSocket;
  private retryTimer?: NodeJS.Timeout;
  private idleTimer?: NodeJS.Timeout;
  private attempt = 0;
  private stopped = false;
  private lastError = "";
  private firstSubscribe?: () => void;

  constructor(private readonly options: Options) {}

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.stop();
        reject(new Error([`Could not subscribe. ${this.options.help}`, this.lastError].filter(Boolean).join(" ")));
      }, FIRST_CONNECT_MS);
      this.firstSubscribe = () => {
        clearTimeout(timeout);
        resolve();
      };
      this.connect();
    });
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.idleTimer);
    this.socket?.close();
  }

  drop(reconnectAfterMs: number): void {
    this.disconnect(reconnectAfterMs);
  }

  private connect(): void {
    const { url, method, params } = this.options;
    const socket = new WebSocket(url);
    this.socket = socket;
    this.watchForSilence();

    // Subscriptions do not survive a dropped connection, so subscribe on every open.
    socket.onopen = () => {
      if (socket === this.socket) socket.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
    };

    socket.onmessage = ({ data }) => {
      if (socket !== this.socket || this.stopped) return;
      this.watchForSilence();
      this.options.onMessage?.();
      const message = JSON.parse(String(data));

      if (message.error) {
        this.lastError = `The server said: ${message.error.message}`;
        console.error("subscription failed:", message.error.message);
        this.disconnect();
      } else if (message.id === 1) {
        this.attempt = 0;
        this.options.onSubscribed();
        this.firstSubscribe?.();
      } else if (message.params) {
        this.options.onData(message.params);
      }
    };

    socket.onerror = () => {}; // onclose always follows and handles the retry
    socket.onclose = () => {
      if (socket === this.socket) this.disconnect();
    };
  }

  private disconnect(delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.attempt++)): void {
    const old = this.socket;
    this.socket = undefined;
    clearTimeout(this.idleTimer);
    clearTimeout(this.retryTimer);
    old?.close();
    if (this.stopped) return;

    this.options.onDisconnected();
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  /** A dead connection can stay open without closing, so silence triggers a reconnect. */
  private watchForSilence(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.disconnect(), IDLE_MS);
  }
}
