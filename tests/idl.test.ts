/**
 * Tests for the on-chain IDL helpers (no live RPC): the IDL account
 * layout is rebuilt by hand — discriminator + borsh { authority, data } —
 * then decoded back, and the derived IDL address is checked for
 * determinism.
 */
import { PublicKey } from "@solana/web3.js";
import { deflate, inflate } from "pako";
import { describe, expect, it } from "vitest";
import { decodeIdlAccountData, deriveIdlAddress } from "../src/idl";

const PROGRAM_ID = new PublicKey(
  "6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r",
);

describe("deriveIdlAddress", () => {
  it("is deterministic and differs from the program id", async () => {
    const a = await deriveIdlAddress(PROGRAM_ID);
    const b = await deriveIdlAddress(PROGRAM_ID);
    expect(a.toBase58()).toBe(b.toBase58());
    expect(a.toBase58()).not.toBe(PROGRAM_ID.toBase58());
  });
});

describe("decodeIdlAccountData", () => {
  it("round-trips a hand-built IDL account payload", () => {
    const idlJson = JSON.stringify({
      instructions: [{ name: "increment", discriminator: [1, 2, 3, 4, 5, 6, 7, 8], accounts: [], args: [] }],
    });
    const compressed = Buffer.from(deflate(idlJson));
    const payload = Buffer.alloc(36 + compressed.length);
    // 32-byte authority (zeros here), then u32 LE length, then the bytes.
    payload.writeUInt32LE(compressed.length, 32);
    compressed.copy(payload, 36);

    const decoded = decodeIdlAccountData(payload);
    expect(Buffer.from(inflate(decoded)).toString("utf-8")).toBe(idlJson);
  });

  it("rejects truncated data", () => {
    expect(() => decodeIdlAccountData(Buffer.alloc(10))).toThrow();
    const payload = Buffer.alloc(40);
    payload.writeUInt32LE(999, 32); // claims 999 bytes, only 4 present
    expect(() => decodeIdlAccountData(payload)).toThrow();
  });
});
