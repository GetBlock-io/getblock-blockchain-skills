import { DatabaseSync } from "node:sqlite";
import type { Alert } from "./alerts.js";

const now = () => Math.floor(Date.now() / 1000);
const DAY = 86_400;

/** Everything is on disk, so a restart loses no event and no alert. */
export class Store {
  private db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS events (
        key TEXT PRIMARY KEY, body TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS events_todo ON events (done);
      CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY, body TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS alerts_todo ON alerts (sent, next_at);
      CREATE TABLE IF NOT EXISTS risk (address TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL);`);
  }

  close(): void { this.db.close(); }

  // Webhook events

  /** Returns false for a repeat. */
  addEvent(key: string, body: string): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO events (key, body) VALUES (?, ?)").run(key, body).changes > 0;
  }
  openEvents(): { key: string; body: string; attempts: number }[] {
    return this.db.prepare("SELECT key, body, attempts FROM events WHERE done = 0 ORDER BY rowid").all() as any;
  }
  finishEvent(key: string): void { this.db.prepare("UPDATE events SET done = 1 WHERE key = ?").run(key); }
  retryEvent(key: string): void { this.db.prepare("UPDATE events SET attempts = attempts + 1 WHERE key = ?").run(key); }

  // Alerts, kept until they are sent

  /** The same id is stored, and so sent, only once. */
  addAlert(id: string, alert: Alert): void {
    this.db.prepare("INSERT OR IGNORE INTO alerts (id, body) VALUES (?, ?)").run(id, JSON.stringify(alert));
  }
  alert(id: string): Alert | null {
    const row = this.db.prepare("SELECT body FROM alerts WHERE id = ?").get(id);
    return row ? JSON.parse(row.body as string) : null;
  }
  dueAlerts(): { id: string; alert: Alert }[] {
    return this.db.prepare("SELECT id, body FROM alerts WHERE sent = 0 AND next_at <= ? ORDER BY rowid").all(now())
      .map((row) => ({ id: row.id as string, alert: JSON.parse(row.body as string) }));
  }
  alertSent(id: string): void { this.db.prepare("UPDATE alerts SET sent = 1 WHERE id = ?").run(id); }
  /** Waits longer after each failure, up to an hour. */
  alertFailed(id: string): void {
    this.db.prepare("UPDATE alerts SET attempts = attempts + 1, next_at = ? + MIN(3600, 15 << MIN(attempts, 8)) WHERE id = ?").run(now(), id);
  }
  stuckAlerts(): number {
    return this.db.prepare("SELECT COUNT(*) AS n FROM alerts WHERE sent = 0 AND attempts >= 3").get()!.n as number;
  }

  // Risk results and the daily limit

  risk(address: string): string | null {
    return (this.db.prepare("SELECT result FROM risk WHERE address = ? AND at > ?").get(address, now() - DAY)?.result as string) ?? null;
  }
  saveRisk(address: string, result: string): void {
    this.db.prepare("INSERT OR REPLACE INTO risk VALUES (?, ?, ?)").run(address, result, now());
  }
  /** Counts a check before it is made, so a crash cannot exceed the limit. */
  useRiskCheck(limit: number): boolean {
    const name = `risk_checks_${Math.floor(now() / DAY)}`;
    const used = this.setting(name) ?? 0;
    if (used >= limit) return false;
    this.set(name, used + 1);
    return true;
  }

  setting(name: string): number | null {
    return (this.db.prepare("SELECT value FROM settings WHERE name = ?").get(name)?.value as number) ?? null;
  }
  set(name: string, value: number): void {
    this.db.prepare("INSERT OR REPLACE INTO settings VALUES (?, ?)").run(name, value);
  }
}
