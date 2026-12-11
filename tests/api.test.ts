/**
 * API tests — spin up the real Express app against an in-memory SQLite
 * database seeded with example transactions. No live RPC, no network.
 */
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApi } from "../src/api";
import { loadConfig } from "../src/config";
import type { IndexerDb } from "../src/db";
import { openDatabase } from "../src/db";
import { Logger } from "../src/logger";

const SIGNER_A = "DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK";
const SIGNER_B = "3x7Pez7xZ2R9p8vJ8X1hP2J5gH6ZqW4vN3mK1yL9dE2f";
const PROGRAM_ID = "6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r";

let db: IndexerDb;
let baseUrl: string;
let server: ReturnType<ReturnType<typeof createApi>["listen"]>;

function seed(): void {
  db.insertTransaction(
    {
      signature: "sig-initialize-aaa",
      slot: 100,
      block_time: 1_700_000_100,
      fee_payer: SIGNER_A,
      signers_json: JSON.stringify([SIGNER_A]),
      success: 1,
      raw_json: "{}",
    },
    [
      {
        signature: "sig-initialize-aaa",
        instruction_index: 0,
        inner_index: null,
        program_id: PROGRAM_ID,
        name: "initialize",
        data_json: "{}",
        accounts_json: JSON.stringify([SIGNER_A]),
      },
    ],
  );
  db.insertTransaction(
    {
      signature: "sig-increment-bbb",
      slot: 200,
      block_time: 1_700_000_200,
      fee_payer: SIGNER_B,
      signers_json: JSON.stringify([SIGNER_B]),
      success: 1,
      raw_json: "{}",
    },
    [
      {
        signature: "sig-increment-bbb",
        instruction_index: 0,
        inner_index: null,
        program_id: PROGRAM_ID,
        name: "increment",
        data_json: "{}",
        accounts_json: JSON.stringify([SIGNER_B]),
      },
    ],
  );
}

beforeAll(async () => {
  db = openDatabase(":memory:");
  seed();
  const config = loadConfig({
    ...process.env,
    PROGRAM_ID,
    RPC_URL: "https://api.devnet.solana.com",
  });
  const app = createApi(db, config, new Logger("error"));
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
  db.close();
});

describe("GET /health", () => {
  it("reports ok and the indexed count", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      indexedTransactions: number;
    };
    expect(body.status).toBe("ok");
    expect(body.indexedTransactions).toBe(2);
  });
});

describe("GET /transactions/:signature", () => {
  it("returns the transaction with decoded instructions", async () => {
    const res = await fetch(`${baseUrl}/transactions/sig-initialize-aaa`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      signature: string;
      slot: number;
      feePayer: string;
      instructions: Array<{ name: string }>;
    };
    expect(body.signature).toBe("sig-initialize-aaa");
    expect(body.slot).toBe(100);
    expect(body.feePayer).toBe(SIGNER_A);
    expect(body.instructions[0]?.name).toBe("initialize");
  });

  it("returns 404 for an unknown signature", async () => {
    const res = await fetch(`${baseUrl}/transactions/nope`);
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/not found/i);
  });
});

describe("GET /transactions", () => {
  it("lists all indexed transactions, newest slot first", async () => {
    const res = await fetch(`${baseUrl}/transactions`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      total: number;
      data: Array<{ signature: string }>;
    };
    expect(body.total).toBe(2);
    expect(body.data[0]?.signature).toBe("sig-increment-bbb");
  });

  it("filters by instruction name", async () => {
    const res = await fetch(`${baseUrl}/transactions?instruction=initialize`);
    const body = (await res.json()) as {
      total: number;
      data: Array<{ signature: string }>;
    };
    expect(body.total).toBe(1);
    expect(body.data[0]?.signature).toBe("sig-initialize-aaa");
  });

  it("filters by signer", async () => {
    const res = await fetch(
      `${baseUrl}/transactions?signer=${encodeURIComponent(SIGNER_B)}`,
    );
    const body = (await res.json()) as {
      total: number;
      data: Array<{ signature: string }>;
    };
    expect(body.total).toBe(1);
    expect(body.data[0]?.signature).toBe("sig-increment-bbb");
  });

  it("respects limit and offset", async () => {
    const res = await fetch(`${baseUrl}/transactions?limit=1&offset=1`);
    const body = (await res.json()) as {
      total: number;
      data: Array<{ signature: string }>;
    };
    expect(body.total).toBe(2);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.signature).toBe("sig-initialize-aaa");
  });
});

describe("POST /index", () => {
  it("returns 503 when no indexer is attached to the API", async () => {
    const res = await fetch(`${baseUrl}/index`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limit: 5 }),
    });
    expect(res.status).toBe(503);
  });
});
