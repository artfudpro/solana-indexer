/**
 * Loading an Anchor IDL from either:
 *   1. a local JSON file (IDL_PATH), or
 *   2. an on-chain IDL account (IDL_SOURCE=chain).
 *
 * On-chain layout (Anchor convention): the IDL account lives at the address
 * derived by Anchor's `idlAddress(programId)` — createWithSeed(base PDA,
 * "anchor:idl"). Its data is: 8-byte discriminator, then a borsh struct
 * { authority: pubkey (32 bytes), data: vec<u8> (u32 LE length + bytes) }
 * where `data` is the zlib-deflated IDL JSON. This mirrors exactly what
 * Anchor's `Program.fetchIdl` does; the two helpers are implemented here
 * because Anchor does not export them from its package root.
 */
import type { Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import * as fs from "node:fs";
import { inflate } from "pako";
import type { Config } from "./config";
import type { Logger } from "./logger";

/** Anchor's deterministic IDL account address for a program id. */
export async function deriveIdlAddress(
  programId: PublicKey,
): Promise<PublicKey> {
  const [base] = await PublicKey.findProgramAddress([], programId);
  return PublicKey.createWithSeed(base, "anchor:idl", programId);
}

/** Decode an IDL account's data (after the 8-byte discriminator). */
export function decodeIdlAccountData(data: Buffer): Buffer {
  if (data.length < 36) {
    throw new Error("IDL account data too short to hold authority + length.");
  }
  const length = data.readUInt32LE(32);
  const idlBytes = data.subarray(36, 36 + length);
  if (idlBytes.length !== length) {
    throw new Error("IDL account data is truncated.");
  }
  return Buffer.from(idlBytes);
}

export function loadIdlFromFile(filePath: string): Idl {
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { instructions?: unknown }).instructions)
  ) {
    throw new Error(
      `IDL file ${filePath} does not look like an Anchor IDL (missing "instructions" array).`,
    );
  }
  return parsed as Idl;
}

export async function fetchIdlFromChain(
  connection: Connection,
  programId: PublicKey,
  explicitAddress?: string,
): Promise<Idl> {
  const address =
    explicitAddress !== undefined
      ? new PublicKey(explicitAddress)
      : await deriveIdlAddress(programId);
  const accountInfo = await connection.getAccountInfo(address);
  if (accountInfo === null) {
    throw new Error(
      `No IDL account found at ${address.toBase58()} for program ${programId.toBase58()}. ` +
        `Run "anchor idl init" for this program, or point IDL_PATH at a local IDL file.`,
    );
  }
  // Chop off the 8-byte account discriminator, then borsh-decode.
  const compressed = decodeIdlAccountData(
    Buffer.from(accountInfo.data.subarray(8)),
  );
  const inflated = inflate(compressed);
  const parsed: unknown = JSON.parse(Buffer.from(inflated).toString("utf-8"));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { instructions?: unknown }).instructions)
  ) {
    throw new Error(
      `IDL account ${address.toBase58()} did not decode into an Anchor IDL.`,
    );
  }
  return parsed as Idl;
}

export async function loadIdl(
  config: Config,
  connection: Connection,
  log: Logger,
): Promise<Idl> {
  if (config.idlSource === "chain") {
    log.info("Loading IDL from chain", {
      programId: config.programIdString,
      idlAccount: config.idlAccountAddress ?? "derived",
    });
    const idl = await fetchIdlFromChain(
      connection,
      config.programId,
      config.idlAccountAddress,
    );
    log.info("IDL loaded from chain", {
      instructions: idl.instructions.map((i) => i.name),
    });
    return idl;
  }
  log.info("Loading IDL from file", { path: config.idlPath });
  const idl = loadIdlFromFile(config.idlPath);
  log.info("IDL loaded from file", {
    instructions: idl.instructions.map((i) => i.name),
  });
  return idl;
}
