/**
 * Configuration, loaded from environment variables (and a local .env file
 * when present). Every setting has a safe default so the indexer runs out
 * of the box with the bundled example program + IDL.
 */
import { PublicKey } from "@solana/web3.js";
import type { LogLevel } from "./logger";

export interface Config {
  rpcUrl: string;
  rpcTimeoutMs: number;
  programId: PublicKey;
  programIdString: string;
  /** "file" = read IDL_PATH, "chain" = fetch the on-chain IDL account. */
  idlSource: "file" | "chain";
  idlPath: string;
  /** Optional explicit on-chain IDL account address (overrides derivation). */
  idlAccountAddress: string | undefined;
  dbPath: string;
  dbUrl: string | undefined;
  port: number;
  host: string;
  indexFromSlot: number | undefined;
  indexToSlot: number | undefined;
  indexLimit: number;
  logLevel: LogLevel;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") {
    return raw;
  }
  return "info";
}

function parseOptionalInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isInteger(n) ? n : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rpcUrl = env.RPC_URL ?? "https://api.devnet.solana.com";
  const programIdString =
    env.PROGRAM_ID ?? "6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r";

  let programId: PublicKey;
  try {
    programId = new PublicKey(programIdString);
  } catch {
    throw new Error(
      `Invalid PROGRAM_ID "${programIdString}": not a valid Solana address.`,
    );
  }

  const idlSource = env.IDL_SOURCE === "chain" ? "chain" : "file";
  const idlAccountAddress =
    env.IDL_ACCOUNT_ADDRESS !== undefined && env.IDL_ACCOUNT_ADDRESS !== ""
      ? env.IDL_ACCOUNT_ADDRESS
      : undefined;

  return {
    rpcUrl,
    rpcTimeoutMs: parseOptionalInt(env.RPC_TIMEOUT_MS) ?? 30_000,
    programId,
    programIdString,
    idlSource,
    idlPath: env.IDL_PATH ?? "examples/anchor-smoke-test.idl.json",
    idlAccountAddress,
    dbPath: env.DB_PATH ?? "./data/indexer.db",
    dbUrl:
      env.DB_URL !== undefined && env.DB_URL !== "" ? env.DB_URL : undefined,
    port: parseOptionalInt(env.PORT) ?? 3000,
    host: env.HOST ?? "0.0.0.0",
    indexFromSlot: parseOptionalInt(env.INDEX_FROM_SLOT),
    indexToSlot: parseOptionalInt(env.INDEX_TO_SLOT),
    indexLimit: parseOptionalInt(env.INDEX_LIMIT) ?? 100,
    logLevel: parseLogLevel(env.LOG_LEVEL),
  };
}
