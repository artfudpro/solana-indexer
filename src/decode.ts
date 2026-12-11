/**
 * Decoding transactions with an Anchor IDL.
 *
 * Flow: a parsed transaction from RPC gives us, per instruction, the
 * program id, the account list, and the instruction data as a base58
 * string. Anchor's BorshCoder knows the 8-byte discriminator + borsh
 * layout of every instruction in the IDL, so `coder.instruction.decode`
 * turns raw bytes back into `{ name, data }` — e.g. `initialize` or
 * `increment` for the example counter program.
 *
 * Only instructions that target the configured program are decoded.
 * Inner instructions (CPI calls recorded in `meta.innerInstructions`)
 * are decoded the same way and kept with their parent index.
 */
import { BorshCoder } from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import type {
  ParsedInstruction,
  ParsedTransactionWithMeta,
  PartiallyDecodedInstruction,
} from "@solana/web3.js";
import bs58 from "bs58";
import type { InstructionRow } from "./db";

export interface DecodedInstruction {
  /** Top-level instruction index inside the transaction message. */
  instructionIndex: number;
  /** Position inside meta.innerInstructions, or null for top-level. */
  innerIndex: number | null;
  programId: string;
  /** Decoded name from the IDL, or null when the discriminator is unknown. */
  name: string | null;
  /** Decoded instruction arguments ({} when the instruction takes none). */
  data: Record<string, unknown>;
  accounts: string[];
}

/** Build a decoder for one IDL. Cheap to construct once and reuse. */
export function createDecoder(idl: Idl): BorshCoder {
  return new BorshCoder(idl);
}

function decodeOne(
  coder: BorshCoder,
  programId: string,
  instructionIndex: number,
  innerIndex: number | null,
  dataBase58: string,
  accounts: string[],
): DecodedInstruction | null {
  let raw: Buffer;
  try {
    raw = Buffer.from(bs58.decode(dataBase58));
  } catch {
    return null;
  }
  let decoded: { name: string; data: Record<string, unknown> } | null = null;
  try {
    decoded = coder.instruction.decode(raw) as {
      name: string;
      data: Record<string, unknown>;
    } | null;
  } catch {
    decoded = null;
  }
  return {
    instructionIndex,
    innerIndex,
    programId,
    name: decoded?.name ?? null,
    data: decoded?.data ?? {},
    accounts,
  };
}

function isTargetProgram(
  ix: ParsedInstruction | PartiallyDecodedInstruction,
  programId: string,
): ix is PartiallyDecodedInstruction {
  return ix.programId.toBase58() === programId && "data" in ix;
}

/**
 * Decode every instruction in a parsed transaction that belongs to the
 * target program. Returns [] when the transaction never touches it.
 */
export function decodeTransaction(
  coder: BorshCoder,
  programId: string,
  tx: ParsedTransactionWithMeta,
): DecodedInstruction[] {
  const out: DecodedInstruction[] = [];
  const message = tx.transaction.message;
  const instructions = message.instructions;

  instructions.forEach((ix, index) => {
    if (!isTargetProgram(ix, programId)) return;
    const decoded = decodeOne(
      coder,
      programId,
      index,
      null,
      ix.data,
      ix.accounts.map((a) => a.toBase58()),
    );
    if (decoded !== null) out.push(decoded);
  });

  const inner = tx.meta?.innerInstructions ?? [];
  for (const group of inner) {
    group.instructions.forEach((ix, innerIndex) => {
      if (!isTargetProgram(ix, programId)) return;
      const decoded = decodeOne(
        coder,
        programId,
        group.index,
        innerIndex,
        ix.data,
        ix.accounts.map((a) => a.toBase58()),
      );
      if (decoded !== null) out.push(decoded);
    });
  }

  return out;
}

/** Shape a decoded instruction into a database row. */
export function toInstructionRow(
  signature: string,
  decoded: DecodedInstruction,
): Omit<InstructionRow, "id"> {
  return {
    signature,
    instruction_index: decoded.instructionIndex,
    inner_index: decoded.innerIndex,
    program_id: decoded.programId,
    name: decoded.name,
    data_json: JSON.stringify(decoded.data, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
    accounts_json: JSON.stringify(decoded.accounts),
  };
}
