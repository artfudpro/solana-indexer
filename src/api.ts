/**
 * REST API (Express).
 *
 *   GET  /health                         — liveness + index stats
 *   GET  /transactions/:signature        — one transaction + its decoded instructions
 *   GET  /transactions?instruction=&signer=&limit=&offset=
 *                                         — list, filterable by instruction
 *                                           name or signer
 *   POST /index                          — trigger an indexing run
 *                                           { signatures } | { fromSlot, toSlot } | { limit }
 *
 * Responses are plain JSON. Errors use { error: string } with a matching
 * HTTP status code.
 */
import express from "express";
import type { Express, Request, Response } from "express";
import type { Config } from "./config";
import type { IndexerDb } from "./db";
import type { Indexer } from "./indexer";
import type { Logger } from "./logger";

const MAX_LIMIT = 100;

function parseLimit(raw: unknown, fallback: number): number {
  const n = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n <= 0) return fallback;
  return Math.min(n, MAX_LIMIT);
}

function parseOffset(raw: unknown): number {
  const n = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < 0) return 0;
  return n;
}

export function createApi(
  db: IndexerDb,
  config: Config,
  log: Logger,
  indexer?: Indexer,
): Express {
  const app = express();
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      programId: config.programIdString,
      rpcUrl: config.rpcUrl,
      indexedTransactions: db.countTransactions(),
    });
  });

  app.get("/transactions/:signature", (req: Request, res: Response) => {
    const signature = req.params.signature as string;
    const found = db.getTransactionBySignature(signature);
    if (found === null) {
      res.status(404).json({ error: `Transaction not found: ${signature}` });
      return;
    }
    res.json({
      signature: found.transaction.signature,
      slot: found.transaction.slot,
      blockTime: found.transaction.block_time,
      feePayer: found.transaction.fee_payer,
      signers: JSON.parse(found.transaction.signers_json) as string[],
      success: found.transaction.success === 1,
      instructions: found.instructions.map((ix) => ({
        index: ix.instruction_index,
        innerIndex: ix.inner_index,
        programId: ix.program_id,
        name: ix.name,
        data: JSON.parse(ix.data_json) as unknown,
        accounts: JSON.parse(ix.accounts_json) as string[],
      })),
    });
  });

  app.get("/transactions", (req: Request, res: Response) => {
    const instructionName =
      typeof req.query.instruction === "string" &&
      req.query.instruction !== ""
        ? req.query.instruction
        : undefined;
    const signer =
      typeof req.query.signer === "string" && req.query.signer !== ""
        ? req.query.signer
        : undefined;
    const limit = parseLimit(req.query.limit, 20);
    const offset = parseOffset(req.query.offset);

    const result = db.listTransactions({
      instructionName,
      signer,
      limit,
      offset,
    });
    res.json({
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      data: result.data.map((entry) => ({
        signature: entry.transaction.signature,
        slot: entry.transaction.slot,
        blockTime: entry.transaction.block_time,
        feePayer: entry.transaction.fee_payer,
        signers: JSON.parse(entry.transaction.signers_json) as string[],
        success: entry.transaction.success === 1,
        instructions: entry.instructions.map((ix) => ({
          index: ix.instruction_index,
          innerIndex: ix.inner_index,
          programId: ix.program_id,
          name: ix.name,
          data: JSON.parse(ix.data_json) as unknown,
          accounts: JSON.parse(ix.accounts_json) as string[],
        })),
      })),
    });
  });

  app.post("/index", async (req: Request, res: Response) => {
    if (indexer === undefined) {
      res
        .status(503)
        .json({ error: "Indexer is not configured for this server." });
      return;
    }
    try {
      const body = req.body as {
        signatures?: unknown;
        fromSlot?: unknown;
        toSlot?: unknown;
        limit?: unknown;
      };
      if (Array.isArray(body.signatures)) {
        const signatures = body.signatures.filter(
          (s): s is string => typeof s === "string",
        );
        const stats = await indexer.indexSignatures(signatures);
        res.status(202).json(stats);
        return;
      }
      if (typeof body.fromSlot === "number" && typeof body.toSlot === "number") {
        const stats = await indexer.indexSlotRange(body.fromSlot, body.toSlot);
        res.status(202).json(stats);
        return;
      }
      const limit =
        typeof body.limit === "number" && Number.isInteger(body.limit)
          ? body.limit
          : config.indexLimit;
      const stats = await indexer.indexLatest(limit);
      res.status(202).json(stats);
    } catch (err) {
      log.error("POST /index failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({
        error: err instanceof Error ? err.message : "Indexing failed.",
      });
    }
  });

  return app;
}
