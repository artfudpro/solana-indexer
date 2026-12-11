# Solana Program Indexer

A beginner-friendly Solana program indexer: it fetches transactions over
RPC, decodes their instructions with an Anchor IDL, stores the results in
SQLite, and serves them over a small REST API.

Built for the [Superteam Earn bounty "Build Solana Program Indexer
(Beginner)"](https://superteam.fun/earn/listing/build-solana-program-indexer-beginner/).

## What it does

1. **Loads an Anchor IDL** — from a local JSON file (`IDL_PATH`) or from the
   program's on-chain IDL account (`IDL_SOURCE=chain`).
2. **Indexes transactions** for one program — by explicit signatures, by a
   slot range, or the N latest transactions (`getSignaturesForAddress` +
   `getParsedTransaction` over RPC).
3. **Decodes instructions** with Anchor's `BorshCoder`: the 8-byte
   discriminator + borsh layout in the IDL turn raw instruction bytes back
   into names like `initialize` / `increment`, including inner (CPI)
   instructions.
4. **Stores everything in SQLite** — one row per transaction, one row per
   decoded instruction. Re-runs are idempotent: known signatures are
   skipped.
5. **Serves a REST API** — fetch a transaction by signature, or list
   transactions filtered by instruction name or signer.

## Project layout

```
solana-indexer/
├── src/
│   ├── index.ts     # CLI entry: `serve` and `index` commands
│   ├── config.ts    # env-var config (RPC URL, program id, IDL, DB, port)
│   ├── logger.ts    # JSON line logger (stdout/stderr)
│   ├── idl.ts       # load IDL from file or from the on-chain IDL account
│   ├── decode.ts    # BorshCoder decoding of parsed transactions
│   ├── indexer.ts   # RPC walking: signatures / slot range / latest
│   ├── db.ts        # SQLite storage (better-sqlite3)
│   └── api.ts       # Express REST API
├── tests/           # vitest: decode, API, and IDL-account tests (17 tests)
├── examples/
│   └── anchor-smoke-test.idl.json   # example IDL (see below)
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── package.json / tsconfig.json     # TypeScript strict
```

### Architecture

```
                ┌─────────────┐
  Solana RPC ──►│   Indexer   │──► SQLite (./data/indexer.db)
  (getSignatures│  (indexer)  │      transactions
   ForAddress,  │  BorshCoder │      instructions
   getParsedTx) └──────┬──────┘
                       │ REST API (Express, :3000)
                       ▼
                 GET /transactions/:signature
                 GET /transactions?instruction=&signer=
                 POST /index
```

Only `src/db.ts` talks to the database, so swapping SQLite for Postgres
means changing one module (see below). Only `src/idl.ts` knows how an IDL
is obtained, and only `src/decode.ts` knows how bytes become names.

## Quickstart (local)

```bash
npm install
cp .env.example .env   # optional — defaults already work with the example
npm run build
npm run index -- --limit 5   # index the 5 latest txs of the example program
npm start                     # serve the API on http://localhost:3000
```

Or run the dev server directly: `npm run dev`.

### Commands

```bash
# Index once, then exit
npm run index -- --limit 20
npm run index -- --from-slot 300000000 --to-slot 300001000
npm run index -- --signatures <sig1>,<sig2>

# Serve the API (optionally pre-index first)
npm start
node dist/index.js serve --index-latest 20
```

## Run with Docker

```bash
docker compose up --build
# API at http://localhost:3000, SQLite data persisted in ./data
```

The compose file runs the indexer together with its database in one
command. SQLite is embedded in the container, so the "database" is the
`./data` volume. An optional Postgres service is included under the
`postgres` profile for when you outgrow SQLite:

```bash
docker compose --profile postgres up
```

> **Note:** Docker was not available in the VM where this was built, so
> `docker compose up` itself could not be run end-to-end there. The
> Dockerfile and compose file were validated for YAML syntax and reviewed
> against the local `npm run build` output; please run `docker compose up
> --build` on a machine with Docker as the final check.

## REST API

### `GET /health`

```bash
curl http://localhost:3000/health
```

```json
{"status":"ok","programId":"6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r","rpcUrl":"https://api.devnet.solana.com","indexedTransactions":1}
```

### `GET /transactions/:signature` — one transaction

```bash
curl http://localhost:3000/transactions/4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM
```

```json
{
  "signature": "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM",
  "slot": 300,
  "blockTime": 1700000300,
  "feePayer": "DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK",
  "signers": ["DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK"],
  "success": true,
  "instructions": [
    {
      "index": 0,
      "innerIndex": null,
      "programId": "6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r",
      "name": "initialize",
      "data": {},
      "accounts": ["DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK", "3x7Pez7xZ2R9p8vJ8X1hP2J5gH6ZqW4vN3mK1yL9dE2f", "11111111111111111111111111111111"]
    },
    {
      "index": 0,
      "innerIndex": 0,
      "programId": "6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r",
      "name": "increment",
      "data": {},
      "accounts": ["3x7Pez7xZ2R9p8vJ8X1hP2J5gH6ZqW4vN3mK1yL9dE2f", "DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK"]
    }
  ]
}
```

Unknown signatures return `404 {"error": "Transaction not found: ..."}`.

### `GET /transactions` — list with filters

```bash
# All transactions, newest slot first (default limit 20, max 100)
curl "http://localhost:3000/transactions"

# Only transactions that ran an `increment` instruction
curl "http://localhost:3000/transactions?instruction=increment"

# Only transactions signed by a given wallet
curl "http://localhost:3000/transactions?signer=DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK"

# Pagination
curl "http://localhost:3000/transactions?limit=10&offset=20"
```

Response: `{ "total": 1, "limit": 20, "offset": 0, "data": [ ...same shape as above... ] }`.
Filters can be combined (`?instruction=increment&signer=...`).

### `POST /index` — trigger an indexing run

```bash
curl -X POST http://localhost:3000/index \
  -H 'content-type: application/json' \
  -d '{"limit": 10}'

curl -X POST http://localhost:3000/index \
  -H 'content-type: application/json' \
  -d '{"fromSlot": 300000000, "toSlot": 300001000}'

curl -X POST http://localhost:3000/index \
  -H 'content-type: application/json' \
  -d '{"signatures": ["<sig1>", "<sig2>"]}'
```

Response: `{ "requested": 10, "indexed": 8, "skipped": 1, "failed": 1, "decodedInstructions": 12 }`.

## Configuration

All settings are env vars (see `.env.example`):

| Variable | Default | What it does |
|---|---|---|
| `RPC_URL` | `https://api.devnet.solana.com` | Solana RPC endpoint |
| `RPC_TIMEOUT_MS` | `30000` | Per-call RPC timeout |
| `PROGRAM_ID` | `6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r` | Program to index |
| `IDL_SOURCE` | `file` | `file` or `chain` |
| `IDL_PATH` | `examples/anchor-smoke-test.idl.json` | IDL file (when `IDL_SOURCE=file`) |
| `IDL_ACCOUNT_ADDRESS` | _(empty)_ | Explicit on-chain IDL account; empty = derive it from the program id |
| `DB_PATH` | `./data/indexer.db` | SQLite file (`:memory:` works for tests) |
| `DB_URL` | _(empty)_ | Postgres URL — **not wired up yet** (see below); setting it fails fast with an explanatory error |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | API server |
| `INDEX_FROM_SLOT` / `INDEX_TO_SLOT` | _(empty)_ | Default slot range for `npm run index` |
| `INDEX_LIMIT` | `100` | Default "latest N" count |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` |

Logs are one JSON object per line on stdout/stderr (startup, indexing
progress every 10 transactions, errors with the failing signature), so
`docker compose logs` works without extra setup.

## The example program & IDL

The defaults point at a **real, locally built Anchor program** — the
`anchor_smoke_test` counter program from this machine's Anchor smoke test
(`~/workspace/anchor-smoke-test/`, built and verified 2026-12-11). Its
IDL is copied verbatim to `examples/anchor-smoke-test.idl.json` and its
program id is `6CuZyNtPxJ6fdVxiNbidQBhzt1qe6EidtXeRsXd5xL4r`.

**It is a localnet-only example: the program is not deployed on devnet or
mainnet**, so indexing it against a public RPC correctly returns zero
transactions. It exists so you can run the whole pipeline (index → decode
→ store → serve) without needing a live program, and so the decode tests
have a genuine IDL to work with.

## Pointing it at a real program

1. **Get the program's IDL.** Either:
   - Save the program's IDL JSON somewhere and set
     `IDL_PATH=/path/to/program.json` (`IDL_SOURCE=file`), or
   - Set `IDL_SOURCE=chain` and let the indexer fetch the IDL from the
     program's on-chain IDL account. The indexer derives that address
     exactly like Anchor does (`createWithSeed(base PDA, "anchor:idl")`)
     and inflates the stored IDL. If the program never ran
     `anchor idl init`, startup fails with a clear error telling you so.
     You can also point at a specific account with `IDL_ACCOUNT_ADDRESS`.
2. **Set the program id:** `PROGRAM_ID=<real program address>`.
3. **Pick an RPC:** `RPC_URL=https://api.mainnet-beta.solana.com` for
   mainnet, or your own node / Helius / QuickNode endpoint. Public
   endpoints rate-limit; a dedicated RPC is recommended for large ranges.
4. **Index:** `npm run index -- --from-slot <from> --to-slot <to>` or
   `POST /index`.
5. **Query:** `GET /transactions?instruction=<instruction name from the IDL>`.

## Switching to PostgreSQL

SQLite is the default because the bounty asks for simplicity and the whole
indexer then runs with zero external services. To switch:

1. Start the compose `postgres` service:
   `docker compose --profile postgres up`.
2. Replace `src/db.ts` with a Postgres implementation behind the same
   exported functions (`openDatabase`, `insertTransaction`,
   `getTransactionBySignature`, `listTransactions`, `countTransactions`,
   `hasTransaction`) — the indexer and API only use those. The schema
   maps 1:1: `transactions` / `instructions` tables, `signers_json` and
   `data_json` become `jsonb`, the `json_each` signer filter becomes
   `signers_json @> '["<signer>"]'::jsonb`.
3. Install `pg`, wire `DB_URL` in `src/index.ts` (today it fails fast on
   purpose — see `src/index.ts`), and remove the guard.

## Verification (what was actually run)

Environment: Node v24.22.1, npm 10.9.4, Rust 1.100.1, Solana CLI 4.1.2
(binary reports 4.1.2), Anchor CLI 1.2.2, AVM 1.2.1. Docker was **not**
available in this VM.

| Check | Result |
|---|---|
| `npm install` | ✅ 219 packages (needed `--legacy-peer-deps`; plain `npm install` hit an npm 10.9 resolver bug, `Cannot read properties of null (reading 'edgesOut')`) |
| `npm run typecheck` (TS strict) | ✅ passes |
| `npm run build` | ✅ passes, `dist/` emitted |
| `npm test` (vitest) | ✅ 17/17 pass — IDL decode (incl. inner instructions + unknown discriminators), API endpoints + filters + pagination, on-chain IDL-account helpers |
| Server smoke test | ✅ boots, `/health` OK, unknown signature → 404 |
| Live RPC check | ✅ `POST /index` against devnet returns `requested: 0` for the example program (correct: it is localnet-only); direct `getSlot` works on devnet and mainnet |
| Mock-RPC end-to-end | ✅ a local JSON-RPC double served a canned `initialize` + inner `increment` transaction; the real CLI indexed it (`indexed: 1, decodedInstructions: 2`), re-run skipped it (idempotent), and the API returned both decoded instructions and both filters |
| `docker compose up` | ⚠️ **not run** — no Docker in the VM. Compose file parses as valid YAML; Dockerfile reviewed against the local build. Run `docker compose up --build` on a Docker machine as the final check. |
| Real localnet e2e | ⚠️ **not possible in this VM** — `solana-test-validator` panics on startup: `assertion failed: io_uring_supported()` (the sandbox blocks the `io_uring_setup` syscall). The mock-RPC e2e above is the substitute. |

### Bugs found by verification (fixed)

- **bs58 v6 is ESM-only.** The first build used `bs58@^6`, which works
  under vitest but `require('bs58')` in the compiled CommonJS `dist/`
  returns only `{ default }` — decoding would have crashed at runtime.
  Pinned to `bs58@5.0.0` (CJS) and re-verified the built output.
- **web3.js `getParsedTransaction` calls the `getTransaction` RPC
  method**, not `getParsedTransaction` — the mock-RPC double was fixed to
  answer both (the indexer itself was correct).

## Known limitations

- Public RPCs rate-limit. For slot ranges of thousands of transactions,
  use a dedicated RPC and/or run indexing in smaller chunks; `getParsedTransaction`
  is one RPC call per signature.
- `getSignaturesForAddress` only returns the program's recent history on
  public nodes (tx history is pruned). For deep history, use an indexer
  RPC (Helius, QuickNode, etc.) or a BigTable-backed endpoint.
- No websocket/live subscription yet — indexing is on-demand
  (`index` command, `POST /index`, or `--index-latest` on serve). A
  `logsSubscribe` watcher is the natural next step.
- Transactions that never touch the target program are still stored (as
  "seen"), but only target-program instructions are decoded and stored.
- The example program is localnet-only (see above) — swap in a real
  program + IDL before judging it on live data.
