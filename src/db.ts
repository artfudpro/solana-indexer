/**
 * SQLite storage (better-sqlite3, synchronous API).
 *
 * Schema:
 *   transactions — one row per indexed transaction signature.
 *   instructions — one row per decoded instruction belonging to the target
 *                  program (top-level and inner instructions).
 *
 * A transaction is stored even when it contains no instruction for the
 * target program, so "indexed" always means "seen and recorded".
 *
 * PostgreSQL note: only this module talks to the database. To switch, swap
 * the SQL here (and the driver) — the indexer and the API only use the
 * functions exported below. See README "Switching to PostgreSQL".
 */
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";

export interface TransactionRow {
  signature: string;
  slot: number;
  block_time: number | null;
  fee_payer: string | null;
  signers_json: string;
  success: number;
  raw_json: string;
  indexed_at: string;
}

export interface InstructionRow {
  id: number;
  signature: string;
  instruction_index: number;
  inner_index: number | null;
  program_id: string;
  name: string | null;
  data_json: string;
  accounts_json: string;
}

export interface TransactionWithInstructions {
  transaction: TransactionRow;
  instructions: InstructionRow[];
}

export interface ListFilters {
  instructionName?: string | undefined;
  signer?: string | undefined;
  limit: number;
  offset: number;
}

export interface ListResult {
  data: TransactionWithInstructions[];
  total: number;
  limit: number;
  offset: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS transactions (
  signature   TEXT PRIMARY KEY,
  slot        INTEGER NOT NULL,
  block_time  INTEGER,
  fee_payer   TEXT,
  signers_json TEXT NOT NULL DEFAULT '[]',
  success     INTEGER NOT NULL DEFAULT 1,
  raw_json    TEXT NOT NULL,
  indexed_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_slot ON transactions (slot);
CREATE INDEX IF NOT EXISTS idx_transactions_fee_payer ON transactions (fee_payer);

CREATE TABLE IF NOT EXISTS instructions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  signature         TEXT NOT NULL REFERENCES transactions(signature),
  instruction_index INTEGER NOT NULL,
  inner_index       INTEGER,
  program_id        TEXT NOT NULL,
  name              TEXT,
  data_json         TEXT NOT NULL DEFAULT '{}',
  accounts_json     TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_instructions_signature ON instructions (signature);
CREATE INDEX IF NOT EXISTS idx_instructions_name ON instructions (name);
CREATE INDEX IF NOT EXISTS idx_instructions_program ON instructions (program_id);
`;

export class IndexerDb {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  hasTransaction(signature: string): boolean {
    const row = this.db
      .prepare("SELECT 1 AS one FROM transactions WHERE signature = ?")
      .get(signature) as { one: number } | undefined;
    return row !== undefined;
  }

  countTransactions(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS n FROM transactions")
      .get() as { n: number };
    return row.n;
  }

  insertTransaction(
    tx: Omit<TransactionRow, "indexed_at">,
    instructions: Array<Omit<InstructionRow, "id">>,
  ): void {
    const insertTx = this.db.prepare(
      `INSERT OR IGNORE INTO transactions
         (signature, slot, block_time, fee_payer, signers_json, success, raw_json, indexed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertIx = this.db.prepare(
      `INSERT INTO instructions
         (signature, instruction_index, inner_index, program_id, name, data_json, accounts_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const run = this.db.transaction(() => {
      insertTx.run(
        tx.signature,
        tx.slot,
        tx.block_time,
        tx.fee_payer,
        tx.signers_json,
        tx.success,
        tx.raw_json,
        new Date().toISOString(),
      );
      for (const ix of instructions) {
        insertIx.run(
          ix.signature,
          ix.instruction_index,
          ix.inner_index,
          ix.program_id,
          ix.name,
          ix.data_json,
          ix.accounts_json,
        );
      }
    });
    run();
  }

  getTransactionBySignature(
    signature: string,
  ): TransactionWithInstructions | null {
    const tx = this.db
      .prepare("SELECT * FROM transactions WHERE signature = ?")
      .get(signature) as TransactionRow | undefined;
    if (tx === undefined) return null;
    const instructions = this.db
      .prepare(
        "SELECT * FROM instructions WHERE signature = ? ORDER BY instruction_index, inner_index",
      )
      .all(signature) as InstructionRow[];
    return { transaction: tx, instructions };
  }

  listTransactions(filters: ListFilters): ListResult {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.instructionName !== undefined) {
      conditions.push(
        `EXISTS (SELECT 1 FROM instructions i
                  WHERE i.signature = transactions.signature AND i.name = ?)`,
      );
      params.push(filters.instructionName);
    }
    if (filters.signer !== undefined) {
      conditions.push(
        `EXISTS (SELECT 1 FROM json_each(transactions.signers_json) AS j
                  WHERE j.value = ?)`,
      );
      params.push(filters.signer);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS n FROM transactions ${where}`)
      .get(...params) as { n: number };

    const rows = this.db
      .prepare(
        `SELECT * FROM transactions ${where}
         ORDER BY slot DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, filters.limit, filters.offset) as TransactionRow[];

    const data: TransactionWithInstructions[] = rows.map((tx) => ({
      transaction: tx,
      instructions: this.db
        .prepare(
          "SELECT * FROM instructions WHERE signature = ? ORDER BY instruction_index, inner_index",
        )
        .all(tx.signature) as InstructionRow[],
    }));

    return {
      data,
      total: totalRow.n,
      limit: filters.limit,
      offset: filters.offset,
    };
  }
}

export function openDatabase(dbPath: string): IndexerDb {
  return new IndexerDb(dbPath);
}
