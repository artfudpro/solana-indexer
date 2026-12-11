/**
 * Decode tests — no live RPC needed. We encode real instructions with the
 * same Anchor BorshCoder the indexer uses, then check that decoding a
 * mock parsed transaction recovers the instruction name, accounts, and
 * inner instructions.
 */
import { BorshCoder } from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import type { ParsedTransactionWithMeta } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { loadIdlFromFile } from "../src/idl";
import { createDecoder, decodeTransaction } from "../src/decode";

const PROGRAM_ID = "6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r";
const OTHER_PROGRAM = "11111111111111111111111111111111";
const PAYER = new PublicKey("DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK");
const COUNTER = new PublicKey("3x7Pez7xZ2R9p8vJ8X1hP2J5gH6ZqW4vN3mK1yL9dE2f");

function loadExampleIdl(): Idl {
  return loadIdlFromFile("examples/anchor-smoke-test.idl.json");
}

/** Minimal parsed-transaction shape, cast to the full web3.js type. */
function mockTx(
  instructions: Array<{
    programId: string;
    data: string;
    accounts: string[];
  }>,
  innerInstructions: unknown[] = [],
): ParsedTransactionWithMeta {
  return {
    slot: 12345,
    blockTime: 1_700_000_000,
    transaction: {
      signatures: ["sig-test"],
      message: {
        accountKeys: [
          { pubkey: PAYER, signer: true, writable: true },
          { pubkey: COUNTER, signer: false, writable: true },
        ],
        instructions: instructions.map((ix) => ({
          programId: new PublicKey(ix.programId),
          program: "unknown",
          parsed: undefined,
          data: ix.data,
          accounts: ix.accounts.map((a) => new PublicKey(a)),
          stackHeight: null,
        })),
        recentBlockhash: "11111111111111111111111111111111",
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1_000_000],
      postBalances: [995_000],
      innerInstructions: innerInstructions as never,
      logMessages: [],
      preTokenBalances: [],
      postTokenBalances: [],
      rewards: [],
      loadedAddresses: { readonly: [], writable: [] },
    },
  } as unknown as ParsedTransactionWithMeta;
}

describe("IDL loading", () => {
  it("loads the bundled example IDL and lists its instructions", () => {
    const idl = loadExampleIdl();
    expect(idl.instructions.map((i) => i.name).sort()).toEqual([
      "increment",
      "initialize",
    ]);
  });
});

describe("decodeTransaction", () => {
  it("decodes an `initialize` instruction encoded by the same coder", () => {
    const coder: BorshCoder = createDecoder(loadExampleIdl());
    const data = bs58.encode(Buffer.from(coder.instruction.encode("initialize", {})));
    const decoded = decodeTransaction(
      coder,
      PROGRAM_ID,
      mockTx([
        {
          programId: PROGRAM_ID,
          data,
          accounts: [PAYER.toBase58(), COUNTER.toBase58()],
        },
      ]),
    );
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.name).toBe("initialize");
    expect(decoded[0]?.accounts).toEqual([PAYER.toBase58(), COUNTER.toBase58()]);
    expect(decoded[0]?.instructionIndex).toBe(0);
    expect(decoded[0]?.innerIndex).toBeNull();
  });

  it("decodes an `increment` instruction", () => {
    const coder = createDecoder(loadExampleIdl());
    const data = bs58.encode(Buffer.from(coder.instruction.encode("increment", {})));
    const decoded = decodeTransaction(
      coder,
      PROGRAM_ID,
      mockTx([
        { programId: PROGRAM_ID, data, accounts: [COUNTER.toBase58(), PAYER.toBase58()] },
      ]),
    );
    expect(decoded[0]?.name).toBe("increment");
  });

  it("ignores instructions from other programs", () => {
    const coder = createDecoder(loadExampleIdl());
    const data = bs58.encode(Buffer.from(coder.instruction.encode("increment", {})));
    const decoded = decodeTransaction(
      coder,
      PROGRAM_ID,
      mockTx([
        { programId: OTHER_PROGRAM, data, accounts: [PAYER.toBase58()] },
      ]),
    );
    expect(decoded).toHaveLength(0);
  });

  it("keeps unknown discriminators with a null name instead of crashing", () => {
    const coder = createDecoder(loadExampleIdl());
    const unknown = bs58.encode(Buffer.from([9, 9, 9, 9, 9, 9, 9, 9]));
    const decoded = decodeTransaction(
      coder,
      PROGRAM_ID,
      mockTx([
        { programId: PROGRAM_ID, data: unknown, accounts: [] },
      ]),
    );
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.name).toBeNull();
  });

  it("decodes inner (CPI) instructions with their parent index", () => {
    const coder = createDecoder(loadExampleIdl());
    const data = bs58.encode(Buffer.from(coder.instruction.encode("increment", {})));
    const decoded = decodeTransaction(
      coder,
      PROGRAM_ID,
      mockTx([], [
        {
          index: 0,
          instructions: [
            {
              programId: new PublicKey(PROGRAM_ID),
              data,
              accounts: [COUNTER, PAYER],
              stackHeight: 1,
            },
          ],
        },
      ] as never),
    );
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.name).toBe("increment");
    expect(decoded[0]?.instructionIndex).toBe(0);
    expect(decoded[0]?.innerIndex).toBe(0);
  });
});
