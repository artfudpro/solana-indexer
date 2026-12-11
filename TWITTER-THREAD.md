# Twitter Thread — Solana Program Indexer (Superteam Earn bounty)

Draft for the bounty submission thread. English, ready to post, not posted.
Repo link to insert before posting: `https://github.com/artfudpro/solana-indexer`
(placeholder — replace with the real repo URL once pushed).

---

**1/**
I built a Solana program indexer for the @Superteam Earn beginner bounty 🧵

It fetches transactions over RPC, decodes their instructions with an Anchor IDL, stores them in SQLite, and serves them over a REST API.

Here's what I built, what broke, and what I learned 👇

**2/**
What it does:

→ Load an Anchor IDL from a file OR from the program's on-chain IDL account
→ Index transactions by signature, slot range, or "latest N"
→ Decode instructions with Anchor's BorshCoder (incl. inner/CPI calls)
→ Store in SQLite, serve via REST: by signature, or filtered by instruction name / signer

**3/**
Tech choices:

TypeScript strict + Express + @solana/web3.js + @coral-xyz/anchor + better-sqlite3.

Why SQLite? The bounty allows it, and it keeps the whole thing runnable with zero external services — `docker compose up` and you're indexing. Postgres is documented as the upgrade path.

**4/**
The part I'm proudest of: the IDL loading.

Most indexers only accept a local IDL file. This one also fetches the IDL from chain — deriving the IDL account address exactly like Anchor does (createWithSeed, "anchor:idl"), stripping the 8-byte discriminator, borsh-decoding, and inflating the stored JSON.

**5/**
The hardest part wasn't the indexing. It was verification.

The example program is localnet-only, so devnet correctly returned zero transactions. And solana-test-validator refused to start in my VM — it panics without io_uring support.

So I built a mock Solana JSON-RPC server and ran the real CLI + API against it end to end.

**6/**
That mock RPC caught a real bug.

bs58 v6 is ESM-only. It worked fine in tests (vitest) but the compiled CommonJS build would have crashed at runtime — require('bs58') returns only { default }.

Pinned bs58 to v5 (CJS) and re-verified the built output. Tests passing ≠ production working. The build is the thing you ship.

**7/**
It also taught me something about web3.js: getParsedTransaction doesn't call an RPC method called getParsedTransaction — it calls getTransaction with encoding jsonParsed.

Small detail, but it's the kind of thing you only learn by watching real requests.

**8/**
What I learned, summarized:

→ An Anchor instruction is just an 8-byte discriminator + borsh args — once you see that, "decoding" stops being magic
→ Inner instructions (CPI) live in meta.innerInstructions, and they're half the story of a transaction
→ Verify the built artifact, not just the tests
→ Honest limits beat fake demos: no Docker in my VM, no local validator — so I wrote that in the README instead of pretending

**9/**
Try it:

git clone https://github.com/artfudpro/solana-indexer
npm install && npm run build
npm run index -- --limit 5
npm start

Then: curl "http://localhost:3000/transactions?instruction=increment"

Full write-up + architecture in the README. Feedback welcome 🙏

#Solana #Superteam #BuildOnSolana
