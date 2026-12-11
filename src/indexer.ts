/**
 * The indexer: walks Solana RPC for transactions that touch the target
 * program, decodes their instructions with the Anchor IDL, and stores
 * everything in SQLite.
 *
 * Two ways to pick transactions:
 *   - indexSignatures([...]) — explicit list (best for tests and replays).
 *   - indexSlotRange(from, to) — ask RPC for every signature of the
 *     program in a slot range (getSignaturesForAddress, newest first),
 *     then index them oldest-first.
 *
 * Re-runs are safe: signatures already in the database are skipped.
 */
import type { BorshCoder } from "@coral-xyz/anchor";
import type { Connection, ParsedTransactionWithMeta } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import { decodeTransaction, toInstructionRow } from "./decode";
import type { IndexerDb, TransactionRow } from "./db";
import type { Logger } from "./logger";

export interface IndexStats {
  requested: number;
  indexed: number;
  skipped: number;
  failed: number;
  decodedInstructions: number;
}

const PAGE_SIZE = 1000;

export class Indexer {
  constructor(
    private readonly connection: Connection,
    private readonly coder: BorshCoder,
    private readonly programId: PublicKey,
    private readonly db: IndexerDb,
    private readonly log: Logger,
  ) {}

  private toRow(
    signature: string,
    tx: ParsedTransactionWithMeta,
  ): Omit<TransactionRow, "indexed_at"> {
    const signers = tx.transaction.message.accountKeys
      .filter((key) => key.signer)
      .map((key) => key.pubkey.toBase58());
    return {
      signature,
      slot: tx.slot,
      block_time: tx.blockTime ?? null,
      fee_payer: tx.transaction.message.accountKeys[0]?.pubkey.toBase58() ?? null,
      signers_json: JSON.stringify(signers),
      success: tx.meta?.err === null ? 1 : 0,
      raw_json: JSON.stringify(tx, (_key, value) =>
        typeof value === "bigint" ? value.toString() : value,
      ),
    };
  }

  async indexSignatures(signatures: string[]): Promise<IndexStats> {
    const stats: IndexStats = {
      requested: signatures.length,
      indexed: 0,
      skipped: 0,
      failed: 0,
      decodedInstructions: 0,
    };

    for (let i = 0; i < signatures.length; i++) {
      const signature = signatures[i] as string;
      if (this.db.hasTransaction(signature)) {
        stats.skipped += 1;
        continue;
      }
      try {
        const tx = await this.connection.getParsedTransaction(signature, {
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        });
        if (tx === null) {
          this.log.warn("Transaction not found on RPC, skipping", {
            signature,
          });
          stats.failed += 1;
          continue;
        }
        const decoded = decodeTransaction(
          this.coder,
          this.programId.toBase58(),
          tx,
        );
        this.db.insertTransaction(
          this.toRow(signature, tx),
          decoded.map((d) => toInstructionRow(signature, d)),
        );
        stats.indexed += 1;
        stats.decodedInstructions += decoded.length;
      } catch (err) {
        this.log.error("Failed to index transaction", {
          signature,
          error: err instanceof Error ? err.message : String(err),
        });
        stats.failed += 1;
      }
      if ((i + 1) % 10 === 0 || i === signatures.length - 1) {
        this.log.info("Indexing progress", {
          done: i + 1,
          total: signatures.length,
          indexed: stats.indexed,
          failed: stats.failed,
        });
      }
    }
    return stats;
  }

  /**
   * Index every transaction of the program in [fromSlot, toSlot].
   * getSignaturesForAddress pages newest-first, so we collect the
   * in-range signatures, then index them oldest-first.
   */
  async indexSlotRange(
    fromSlot: number,
    toSlot: number,
    maxSignatures = 10_000,
  ): Promise<IndexStats> {
    if (fromSlot > toSlot) {
      throw new Error(
        `Invalid slot range: fromSlot (${fromSlot}) > toSlot (${toSlot}).`,
      );
    }
    this.log.info("Fetching signatures for slot range", {
      programId: this.programId.toBase58(),
      fromSlot,
      toSlot,
    });

    const signatures: string[] = [];
    let before: string | undefined;
    let done = false;
    while (!done && signatures.length < maxSignatures) {
      const page = await this.connection.getSignaturesForAddress(
        this.programId,
        before === undefined ? { limit: PAGE_SIZE } : { before, limit: PAGE_SIZE },
        "confirmed",
      );
      if (page.length === 0) break;
      for (const info of page) {
        if (info.slot > toSlot) continue;
        if (info.slot < fromSlot) {
          done = true; // pages are newest-first: nothing older can match.
          break;
        }
        signatures.push(info.signature);
      }
      before = page[page.length - 1]?.signature;
      this.log.debug("Fetched signature page", {
        pageSize: page.length,
        collected: signatures.length,
        before,
      });
    }
    // Oldest first, so the database fills up in chronological order.
    signatures.reverse();
    this.log.info("Signatures collected for slot range", {
      count: signatures.length,
    });
    return this.indexSignatures(signatures);
  }

  /** Index the N most recent transactions of the program. */
  async indexLatest(limit: number): Promise<IndexStats> {
    const infos = await this.connection.getSignaturesForAddress(
      this.programId,
      { limit: Math.min(limit, PAGE_SIZE) },
      "confirmed",
    );
    const signatures = infos.map((i) => i.signature).reverse();
    return this.indexSignatures(signatures);
  }
}
