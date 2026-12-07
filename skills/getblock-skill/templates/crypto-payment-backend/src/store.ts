import { DatabaseSync } from "node:sqlite";
import type { Transfer } from "./chain.js";
import type { Token } from "./config.js";

export interface Invoice {
  id: string;
  token: Token;
  amount: bigint;
  address: string;
  createdAt: number;
  expiresAt: number;
  /** The last status passed to onStatusChange. */
  notified: string;
}

export interface StoredTransfer extends Transfer {
  state: "pending" | "confirmed" | "removed";
  /** "accepted" means a person accepted the risk. Null means not screened. */
  screening: "clear" | "high_risk" | "screening_failed" | "accepted" | null;
  score: number | null;
  /** A person allowed a late payment or one in the other token. */
  allowed: boolean;
}

export interface StoredEvent { key: string; body: string; attempts: number }

type Row = Record<string, any>;
const now = () => Math.floor(Date.now() / 1000);

/** Amounts are stored as text: they can be larger than a JavaScript number holds. */
export class Store {
  private db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS addresses (address TEXT PRIMARY KEY, position INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY, token TEXT NOT NULL, amount TEXT NOT NULL, address TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, notified TEXT NOT NULL DEFAULT 'open');
      CREATE TABLE IF NOT EXISTS events (
        key TEXT PRIMARY KEY, body TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS events_todo ON events (done);
      CREATE TABLE IF NOT EXISTS transfers (
        id TEXT PRIMARY KEY, tx TEXT NOT NULL, block INTEGER NOT NULL, token TEXT NOT NULL, sender TEXT NOT NULL,
        recipient TEXT NOT NULL, amount TEXT NOT NULL, time INTEGER NOT NULL, state TEXT NOT NULL,
        screening TEXT, score REAL, allowed INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS transfers_recipient ON transfers (recipient);
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL);`);
  }

  close(): void { this.db.close(); }

  // Addresses and invoices

  addAddresses(addresses: string[]): void {
    const insert = this.db.prepare("INSERT OR IGNORE INTO addresses VALUES (?, (SELECT COUNT(*) FROM addresses))");
    for (const address of addresses) insert.run(address);
  }

  freeAddresses(): number {
    return this.db.prepare("SELECT COUNT(*) AS n FROM addresses WHERE address NOT IN (SELECT address FROM invoices)").get()!.n as number;
  }

  /** Gives the invoice an address that was never used before. Null when none are left. */
  createInvoice(id: string, token: Token, amount: bigint, minutes: number): Invoice | null {
    const created = now();
    const { changes } = this.db.prepare(`
      INSERT INTO invoices (id, token, amount, address, created_at, expires_at)
      SELECT ?, ?, ?, address, ?, ? FROM addresses
      WHERE address NOT IN (SELECT address FROM invoices) ORDER BY position LIMIT 1`)
      .run(id, token, String(amount), created, created + Math.round(minutes * 60));
    return changes ? this.invoice(id) : null;
  }

  invoice(id: string): Invoice | null {
    return this.toInvoice(this.db.prepare("SELECT * FROM invoices WHERE id = ?").get(id));
  }
  invoiceAt(address: string): Invoice | null {
    return this.toInvoice(this.db.prepare("SELECT * FROM invoices WHERE address = ?").get(address));
  }
  invoices(): Invoice[] {
    return this.db.prepare("SELECT * FROM invoices").all().map((row) => this.toInvoice(row)!);
  }
  setNotified(id: string, status: string): void {
    this.db.prepare("UPDATE invoices SET notified = ? WHERE id = ?").run(status, id);
  }

  // Webhook events, kept until they are processed

  /** Returns false for a repeat. */
  addEvent(key: string, body: string): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO events (key, body) VALUES (?, ?)").run(key, body).changes > 0;
  }
  openEvents(): StoredEvent[] {
    return this.db.prepare("SELECT key, body, attempts FROM events WHERE done = 0 ORDER BY rowid").all() as unknown as StoredEvent[];
  }
  finishEvent(key: string): void { this.db.prepare("UPDATE events SET done = 1 WHERE key = ?").run(key); }
  retryEvent(key: string): void { this.db.prepare("UPDATE events SET attempts = attempts + 1 WHERE key = ?").run(key); }

  // Transfers

  /** Adds a transfer. An existing one keeps its state: "pending" never replaces newer news. */
  addPending(transfer: Transfer): void { this.insert(transfer, "pending", ""); }
  /** Call only after checking the chain. */
  setConfirmed(transfer: Transfer): void { this.insert(transfer, "confirmed", "DO UPDATE SET state = 'confirmed'"); }
  setRemoved(transfer: Transfer): void { this.insert(transfer, "removed", "DO UPDATE SET state = 'removed'"); }

  private insert(t: Transfer, state: string, onConflict: string): void {
    this.db.prepare(`
      INSERT INTO transfers (id, tx, block, token, sender, recipient, amount, time, state)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) ${onConflict || "DO NOTHING"}`)
      .run(t.id, t.tx, t.block, t.token, t.from, t.to, String(t.amount), t.time, state);
  }

  transfer(id: string): StoredTransfer | null {
    const row = this.db.prepare("SELECT * FROM transfers WHERE id = ?").get(id);
    return row ? this.toTransfer(row) : null;
  }
  transfersTo(address: string): StoredTransfer[] {
    return this.db.prepare("SELECT * FROM transfers WHERE recipient = ? ORDER BY block, id").all(address).map((row) => this.toTransfer(row));
  }
  pendingUpTo(block: number): StoredTransfer[] {
    return this.db.prepare("SELECT * FROM transfers WHERE state = 'pending' AND block <= ?").all(block).map((row) => this.toTransfer(row));
  }
  setScreening(id: string, result: StoredTransfer["screening"], score: number | null): void {
    this.db.prepare("UPDATE transfers SET screening = ?, score = ? WHERE id = ?").run(result, score, id);
  }
  allow(id: string): void { this.db.prepare("UPDATE transfers SET allowed = 1 WHERE id = ?").run(id); }

  // The last block the scan has covered

  scannedTo(): number | null {
    return (this.db.prepare("SELECT value FROM settings WHERE name = 'scanned_to'").get()?.value as number) ?? null;
  }
  setScannedTo(block: number): void {
    this.db.prepare("INSERT OR REPLACE INTO settings VALUES ('scanned_to', ?)").run(block);
  }

  private toInvoice(row: Row | undefined): Invoice | null {
    return row ? {
      id: row.id, token: row.token, amount: BigInt(row.amount), address: row.address,
      createdAt: row.created_at, expiresAt: row.expires_at, notified: row.notified,
    } : null;
  }
  private toTransfer(row: Row): StoredTransfer {
    return {
      id: row.id, tx: row.tx, block: row.block, token: row.token, from: row.sender, to: row.recipient,
      amount: BigInt(row.amount), time: row.time, state: row.state, screening: row.screening,
      score: row.score, allowed: row.allowed === 1,
    };
  }
}
