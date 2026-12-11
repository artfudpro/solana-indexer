/**
 * CLI entry point.
 *
 *   npm run dev        — start the REST API server
 *   npm run index      — index the configured slot range / latest txs once
 *
 *   node dist/index.js serve
 *     [--index-latest N]   index the N latest txs before serving
 *
 *   node dist/index.js index
 *     [--from-slot N --to-slot M]   index a slot range
 *     [--signatures a,b,c]          index explicit signatures
 *     [--limit N]                   index the N latest txs (default)
 *
 * Configuration comes from env vars / .env — see .env.example.
 */
import "dotenv/config";
import { Connection } from "@solana/web3.js";
import { createDecoder } from "./decode";
import { loadConfig } from "./config";
import { openDatabase } from "./db";
import { loadIdl } from "./idl";
import { Indexer } from "./indexer";
import { createApi } from "./api";
import { Logger } from "./logger";

function flagValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1 || index + 1 >= args.length) return undefined;
  return args[index + 1];
}

function flagInt(args: string[], name: string): number | undefined {
  const raw = flagValue(args, name);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) ? n : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "serve";
  if (command !== "serve" && command !== "index") {
    console.error(
      `Unknown command "${command}". Use "serve" or "index".`,
    );
    process.exitCode = 2;
    return;
  }

  const config = loadConfig();
  const log = new Logger(config.logLevel);

  // SQLite is the only backend wired up right now. DB_URL is accepted as a
  // config value so the Docker Compose postgres profile has somewhere to
  // point, but fail fast instead of silently ignoring it — see README
  // "Switching to PostgreSQL" for what swapping the backend involves.
  if (config.dbUrl !== undefined) {
    throw new Error(
      "DB_URL is set, but this build only ships the SQLite backend " +
        "(DB_PATH). Unset DB_URL or follow the README's PostgreSQL notes.",
    );
  }

  log.info("Solana program indexer starting", {
    rpcUrl: config.rpcUrl,
    programId: config.programIdString,
    idlSource: config.idlSource,
    idlPath: config.idlSource === "file" ? config.idlPath : undefined,
    dbPath: config.dbPath,
    command,
  });

  const connection = new Connection(config.rpcUrl, {
    commitment: "confirmed",
    disableRetryOnRateLimit: false,
  });
  const idl = await loadIdl(config, connection, log);
  const coder = createDecoder(idl);
  const db = openDatabase(config.dbPath);
  const indexer = new Indexer(connection, coder, config.programId, db, log);

  if (command === "index") {
    const signaturesRaw = flagValue(args, "--signatures");
    const fromSlot =
      flagInt(args, "--from-slot") ?? config.indexFromSlot;
    const toSlot = flagInt(args, "--to-slot") ?? config.indexToSlot;
    const limit = flagInt(args, "--limit") ?? config.indexLimit;

    let stats;
    if (signaturesRaw !== undefined) {
      const signatures = signaturesRaw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== "");
      stats = await indexer.indexSignatures(signatures);
    } else if (fromSlot !== undefined && toSlot !== undefined) {
      stats = await indexer.indexSlotRange(fromSlot, toSlot);
    } else {
      log.info("No slot range given, indexing latest transactions", {
        limit,
      });
      stats = await indexer.indexLatest(limit);
    }
    log.info("Indexing run finished", stats);
    db.close();
    return;
  }

  // serve
  const indexLatest = flagInt(args, "--index-latest");
  if (indexLatest !== undefined) {
    log.info("Indexing latest transactions before serving", {
      limit: indexLatest,
    });
    const stats = await indexer.indexLatest(indexLatest);
    log.info("Pre-index finished", stats);
  }

  const app = createApi(db, config, log, indexer);
  app.listen(config.port, config.host, () => {
    log.info("REST API listening", {
      url: `http://${config.host}:${config.port}`,
      endpoints: [
        "GET /health",
        "GET /transactions/:signature",
        "GET /transactions?instruction=&signer=",
        "POST /index",
      ],
    });
  });
}

main().catch((err: unknown) => {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      msg: "Fatal startup error",
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
