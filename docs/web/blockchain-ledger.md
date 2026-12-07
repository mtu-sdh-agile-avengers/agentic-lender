# Blockchain ledger (AL-Web)

**Jira:** ALG4-108 (custom feature); on-chain part with ALG4-95/96/97/99 · **Author:** Pavlo · **Status:** implemented

Shows how a loan application's data is stored on a blockchain and how it moves between
states, so brokers, underwriters and auditors can see why the record cannot be quietly changed.

![Ledger in the Loan File](../imgs/custom-feature/blockchain-ledger-loan-file.png)

## Where to find it

- **Loan File:** every application has a *Blockchain record* section, built from its real
  status history in AL-Core. **Replay history** seals the blocks again one by one.
- **Blockchain** (sidebar): the story of a sample application from submission to payout. Each
  step explains what happens in the app and what the chain keeps. **Play the story** runs it
  on its own, which works well in a presentation. **What if the underwriter declines?** shows
  the chain breaking at the decision; Retry brings the approved story back.

## The 3D chain

At the top of the record, each stage of the loan (application sealed, AI assessment,
underwriter decision, funded) is a glass block in a 3D scene, tied to the next by a glowing
beam. It is built with three.js through react-three-fiber.

![The 3D chain of a loan in progress](../imgs/custom-feature/blockchain-3d-chain.png)

- **Appear:** blocks rise one after another, beams grow between them, the camera moves in.
- **Idle:** blocks float slightly and energy particles run along live beams.
- **In progress:** the circuit lines inside the block light up from the centre and the
  connector spins. **Done:** a short glow and an impulse runs to the next block.
- **Hover:** the block lifts and tilts towards the cursor and shows what the stage means.
- **Click** (or Enter on its label): the camera focuses on the block and a details panel
  opens with the block's **seal** and its hashes (see below). Click again or press Esc to go
  back.
- **Chain break:** when a stage fails (declined, withdrawn, or a block rewritten in the
  tamper test) the beam in front of it glitches and turns red, snaps in the middle with
  sparks, the block shakes, cracks and settles, and everything after it goes dark, all in
  under two seconds. A message with **Retry** appears above it; when the stage recovers the
  halves fly back together.

![A block's details: its seal and the hashes that tie it to the block before](../imgs/custom-feature/blockchain-3d-detail.png)

![The chain breaks where the history was rewritten](../imgs/custom-feature/blockchain-3d-broken.png)

Animations run on the page's own clock, so leaving the section and scrolling back does not
replay them.

**Look.** The scene has two themes, set with the `theme` prop of `LedgerView` /
`BlockchainStages`: `forest` (default, deep brand green with glow) and `mist` (the site's
light surfaces, frosted glass, no glow). The colours live in `THEMES` in
`BlockchainScene.jsx` and in `.bs-root` / `.bs-root.theme-mist` in `stages.css`.

![The mist theme](../imgs/custom-feature/blockchain-3d-mist.png)

Performance and fallbacks: the 3D code (about 280 KB gzipped) is loaded only when the
section is about to scroll into view, rendering pauses while it is off screen, and the pixel
ratio is capped at 2. Without WebGL, and while the 3D code loads, a 2D version in CSS shows
the same stages, colours and statuses. With *reduce motion* on there is no floating, shaking,
flicker or particles. Phones get a vertical chain. Screen readers get a plain list of the
stages and their status, and the labels under the blocks are buttons (arrow keys move between
them).

## What it shows

1. **The 3D chain** above: one block per stage. Each block has a **seal drawn from its own
   SHA-256 hash**: the same hash always gives the same seal, a different hash a visibly
   different one. The details panel shows the block's seal, the fingerprint of the record (and
   of the decision, in the block that records it), the previous block's hash and its own.
   A declined stage shows the block that closed the loan, so the decline is sealed too.
2. **What the chain keeps:** the full record (names, income, amounts) stays in Firestore; the
   chain only keeps its fingerprint, shown as a seal next to the record's current seal.
3. **Try to change it:**
   - *Edit the record* (or *Add €1 to the loan*): the record's seal changes completely and
     about 60 of the 64 hex characters differ, so the change is obvious.
   - *Rewrite a block* (or *Back-date it*): the forger re-seals that block, but the next block
     still carries the old seal, so the chain snaps there. In that block's details the old
     *Previous* hash is crossed out.

![The record's seal before and after adding €1](../imgs/custom-feature/blockchain-ledger-seals.png)

![A rewritten block breaks the chain](../imgs/custom-feature/blockchain-ledger-tamper.png)

With *reduce motion* turned on in the system settings everything appears in its final state.

## On the real blockchain

The blocks of the 3D chain are sealed in the browser, one per status change. The underwriter's
decision itself is also written to the real contracts (AuditRegistry and LoanNote) when the
assigned underwriter clicks **Send decision to the blockchain** in the *On the blockchain* part of
the record. How AL-Core does it: [docs/api/blockchain.md](../api/blockchain.md).

![On the blockchain: contracts, loan note, the AuditRegistry record and its check](../imgs/custom-feature/blockchain-onchain-panel.png)

- It shows the network, both contracts, the loan note (token number and status) and every
  AuditRegistry record with its transaction and block. On Polygon Amoy the hashes link to
  Polygonscan; on the local chain there is no explorer.
- **Verify on chain** (also run when the page opens) asks AL-Core to compare the hash in
  AuditRegistry with the stored snapshot and with the record as it is now: *Matches the chain*,
  *Changed since it was sealed* or *Not found on this chain* (a restarted local chain; the
  underwriter can **Send again**).
- The underwriter-decision block's details show where it sits on the chain (record, block,
  transaction, hash); the Funded block shows the loan note.

![The decision block's details, anchored on the local chain](../imgs/custom-feature/blockchain-onchain-block.png)

- If the record was changed after the decision was sealed (for example the loan amount, edited
  directly in the database), the decision block breaks with *Changed after it was sealed* and the
  verdict above the record says so. Retry checks again.

![The record was changed after the decision was sealed](../imgs/custom-feature/blockchain-onchain-changed.png)

The *Try to change it* panel stays a local demonstration: it edits a copy in the browser and
never touches AL-Core or the chain.

## How it works

- `web/src/ledger/ledger.js`: canonical JSON (sorted keys) → SHA-256 with the browser's Web
  Crypto API; blocks, links and verification. Covered by `npm test` (Node's built-in test
  runner, also run in CI).
- `web/src/ledger/BlockchainStages.jsx` (wrapper: lazy loading, fallback, accessibility,
  details panel), `BlockchainScene.jsx` (the 3D scene), `stages.js` (stage statuses from the
  status history, the decision and the tamper test, and which block each stage shows).
- `web/src/ledger/LedgerView.jsx`: `LedgerView` (Loan File), `BlockchainExplorer` (page) and
  `Seal`, the generative seal (SVG: 36 ticks and 8 coloured segments from the hash).
- `web/src/ledger/sample.js`: the made-up application for the explorer.

- `web/src/ledger/OnChain.jsx`: *On the blockchain* (settle, verify, records) and the on-chain lines
  in the block details; `chain.js`: networks, explorer links, labels (covered by `chain.test.js`).

The browser blocks are a model of the history; the decision's hash is real on-chain data, read
and checked through AL-Core (`POST`/`GET .../settlement`). The record fingerprint in the browser is
computed the same way as on-chain hashes (canonical serialisation, then SHA-256).

Web Crypto needs a secure context: it works on `https://` (Azure) and on `localhost`.
