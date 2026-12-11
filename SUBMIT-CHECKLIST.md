# Submit Checklist — Solana Program Indexer (Superteam Earn)

Bounty: **Build Solana Program Indexer (Beginner)**
Listing: https://superteam.fun/earn/listing/build-solana-program-indexer-beginner/
Prizes: 1st 250 USDG · 2nd 200 USDG · 3rd 150 USDG

## What is done (in this folder)

- [x] TypeScript strict indexer: RPC → Anchor IDL decode → SQLite → REST API
- [x] IDL from local file OR from the on-chain IDL account (`IDL_SOURCE=chain`)
- [x] Index by signatures, slot range, or latest N; idempotent re-runs
- [x] REST API: `GET /transactions/:signature`, `GET /transactions?instruction=&signer=`, `GET /health`, `POST /index`
- [x] Env-var config (`.env.example`), JSON logging, Dockerfile + docker-compose.yml
- [x] README with architecture, local + Docker run instructions, curl examples, how to swap IDL / program / RPC, Postgres notes
- [x] `npm run typecheck` ✅ · `npm run build` ✅ · `npm test` 17/17 ✅
- [x] Mock-RPC end-to-end verified (real CLI + API, decoded `initialize` + inner `increment`)
- [x] `TWITTER-THREAD.md` drafted (English, ready to post)
- [x] No fake program IDs / IDLs / transactions — the example is the real local Anchor smoke-test program, labelled localnet-only

## Still needs the user (Sponge)

- [ ] **Push to GitHub as a public repo** — suggested name `solana-indexer`
  (from `~/workspace/superteam-bounties/solana-indexer/`; do NOT push
  `node_modules/` or `dist/` — both are gitignored; do NOT push a `.env`
  file — only `.env.example` is included)
- [ ] **Run `docker compose up --build` once on a machine with Docker**
  and confirm the API answers on :3000 — Docker was not available in the
  build VM, so the compose path is syntax-validated only (see README).
- [ ] **Post the Twitter thread** from `TWITTER-THREAD.md` — replace the
  placeholder repo URL with the real GitHub URL first
- [ ] **Submit on Superteam Earn** — open the listing, paste the GitHub
  repo URL + the Twitter thread link, and confirm the wallet address for
  payout (USDC on Solana — the wallet that will receive the prize)
- [ ] Optional, strengthens the submission: index a real program (e.g. a
  known Anchor program on devnet/mainnet with a published IDL) and add
  one real decoded transaction as a README screenshot/example

## Before submitting, double-check

- [ ] Repo is public (Earn reviewers must be able to read it)
- [ ] README renders correctly on GitHub (tables, code blocks, curl examples)
- [ ] Thread link in the submission actually opens (post it first, then submit)
- [ ] No secrets in the repo (`.env`, keys, tokens) — run `git status` before pushing
- [ ] Wallet address on the Earn profile is correct — prizes go there

## Known limits to be honest about (already stated in README)

- Docker path not run end-to-end in the build VM (no Docker there)
- No live localnet e2e: `solana-test-validator` cannot start in the VM
  (io_uring blocked) — mock-RPC e2e is the substitute, documented in README
- Example program is localnet-only; zero live transactions on devnet is expected
- Postgres is documented, not implemented (SQLite is the shipped backend;
  `DB_URL` fails fast rather than being silently ignored)
