# Blockchain settlement (AL-Core + chain + AL-Web)

**Jira:** ALG4-95 (local blockchain), ALG4-96 (LoanNote), ALG4-97 (AuditRegistry), ALG4-99 (final lending decision on-chain)
· **Authors:** Hlib (contracts, AL-Core ledger), Pavlo (verification, audit pack, AL-Web integration)

When a bank officer has approved or declined an application, they send the decision to the blockchain from the
Loan File ("Send decision to the blockchain"). AL-Core then:

1. builds the **decision snapshot** from stored data only (terms in cents and basis points, property, AI assessment
   with the valuation model version, the underwriter's outcome, reason, conditions and time) and hashes its canonical
   JSON with SHA-256;
2. writes a record into **AuditRegistry**: `Approved` or `Declined`, the hash, a salted reference to the officer;
3. for an approval, mints a **LoanNote** (ERC-721) to the bank's wallet with the terms and the same hash;
4. saves pointers to all of it in `loan_applications.chain` ([data-model.md](data-model.md#chain)).

After the bank has paid out the loan, the officer chooses "Mark as funded": AL-Core stores the payout details in
`loan_applications.funding`, writes a `Funded` record with the SHA-256 of their snapshot, moves the LoanNote token to
Funded and changes the application's status. AL-Core moves no money itself.

The loan's amount, rate and term are readable in LoanNote. No personal data is on-chain: the application is `keccak256(loanApplicationId)`, people are `keccak256(salt:uid)`,
documents are SHA-256 hashes. The contracts and how to deploy them: [chain/README.md](../../chain/README.md).

```mermaid
sequenceDiagram
  participant Web as AL-Web (bank officer)
  participant Core as AL-Core
  participant FS as Firestore
  participant Chain as AuditRegistry + LoanNote
  Web->>Core: POST /loan-applications/{id}/settlement
  Core->>FS: application, decision, AI assessment
  Core->>Chain: record(Approved, sha256(snapshot))
  Core->>Chain: mintLoan(bank, terms, sha256(snapshot))
  Core->>FS: chain = {tx hashes, record index, token ID, snapshot}
  Core-->>Web: 200 application with chain
  Web->>Core: GET .../settlement/verification
  Core->>Chain: getRecord(applicationRef, index)
  Core-->>Web: verified / changed / missing per record
```

## Endpoints

| method | path | who | answer |
|---|---|---|---|
| POST | `/api/v1/loan-applications/{id}/settlement` | the assigned bank officer | `LoanApplicationResponse` with `chain` |
| POST | `/api/v1/loan-applications/{id}/funding` | the assigned bank officer | `LoanApplicationResponse`, status `Funded` |
| GET | `/api/v1/loan-applications/{id}/settlement/verification` | anyone who may see the application | `SettlementVerificationResponse` |
| GET | `/api/v1/loan-applications/{id}` | as before | now includes `chain` (null until settled) |
| GET | `/health/dependencies` | anyone | now includes `blockchain`: node, chain ID, roles, balance |

**POST .../settlement** is safe to repeat (after a timeout, a double click): a record with the same event and hash is
not written twice and a note is not minted twice. Errors: `403` not a bank officer or not the assigned one, `404`,
`409` no decision yet / the AI assessment is not finished / the contract refused (e.g. an invalid transition), `502`
the transaction failed, `503` the ledger is not configured, the node cannot be reached, or AL-Core's wallet lacks a
role.

**POST .../funding** takes an optional `{"reference": "SEPA-1042"}`. It is safe to repeat: the payout details of the
first attempt are kept, so its on-chain record is reused. `409` if the application is not approved or the decision is
not on the blockchain yet, `502` / `503` as above (the status does not change then). Without a configured blockchain
only the status changes.

**GET .../settlement/verification** checks every record three ways:

| field | what it is |
|---|---|
| `onChainHash` | the hash stored in AuditRegistry (null if the record is not on this chain) |
| `storedHash` | SHA-256 of the snapshot text kept in Firestore |
| `currentHash` | for decisions and payouts: SHA-256 of the snapshot **rebuilt from the record as it is now** |
| `status` | `verified` (all three agree), `changed` (an edit after sealing: the decision, the terms, the assessment...), `missing` (not on the chain AL-Core is connected to, e.g. a restarted local chain) |

```json
{
  "settled": true, "verified": false, "checkedAt": "2026-12-03T19:58:40Z",
  "chainId": 31337, "network": "Local Hardhat chain (development)",
  "registryAddress": "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  "entries": [{
    "event": "approved", "recordIndex": 0, "txHash": "0xc8c2…d037", "blockNumber": 3,
    "recordedAt": "2026-12-03T19:58:21Z",
    "onChainHash": "0x7040…6cde", "storedHash": "0x7040…6cde", "currentHash": "0x33a2…12a6",
    "status": "changed"
  }]
}
```

## In AL-Web

The Loan File's "Blockchain record" has an **On the blockchain** part: the network, both contracts, the loan note,
each AuditRegistry record with its transaction and block, and the result of the verification (run when the page
opens and with "Verify on chain"). The assigned underwriter sees "Send decision to the blockchain" once a decision
exists (and "Send again" if the records are missing, e.g. after the local chain was restarted).

The 3D chain follows the real check: the underwriter-decision block shows its AuditRegistry record and transaction,
the Funded block shows the loan note, and if the record was changed after sealing, the decision block breaks with
"Changed after it was sealed". Screenshots and the rest of the visualisation: [docs/web/blockchain-ledger.md](../web/blockchain-ledger.md).

The audit pack carries the on-chain records and the exact snapshot text, so anyone can re-hash it
([audit-pack.md](audit-pack.md)).

## Running it

**Docker Compose:** nothing to configure. `docker compose up` starts `chain` (a Hardhat node, chain ID 31337, on
port 8545), the one-shot `chain-deploy` deploys both contracts and exports `deployment.31337.json` into a volume, and
AL-Core starts with Hardhat's dev account #1 as its wallet and #0 as the bank. The chain is in memory: every `up`
starts empty, like the Firebase emulators.

**Without Docker:** see `chain/README.md` (`npx hardhat node`, `npm run deploy:local`), then the `CHAIN_*` values in
`api/.env.example`.

| variable | meaning |
|---|---|
| `CHAIN_RPC_URL` | JSON-RPC node (local, docker `chain`, or an Amoy provider) |
| `CHAIN_DEPLOYMENT_FILE` | `deployment.<chainId>.json` from `chain/scripts/export-deployment.ts` (local) or `deploy-public.ts` (Amoy): addresses + ABIs |
| `CHAIN_OPERATOR_PRIVATE_KEY` | AL-Core's wallet: `RECORDER_ROLE` + `OPERATOR_ROLE`, pays for gas. **Secret** outside the local chain |
| `CHAIN_NOTE_HOLDER` | the bank's wallet that receives loan notes |
| `CHAIN_REF_SALT` | salt of the people references; **secret**, never change it once data is on a chain |
| `CHAIN_TX_TIMEOUT_SECONDS` | how long to wait for a transaction to be mined (default 120) |

Empty `CHAIN_DEPLOYMENT_FILE` or key: AL-Core still starts, settlement answers 503 and `/health/dependencies` shows
`"blockchain": {"configured": false}`.

## Tests

- `chain/`: `npx hardhat test` (31 tests for both contracts).
- `api/tests/blockchain/`: hashing, the ledger service and settlement on an in-memory fake of both contracts, the
  HTTP endpoints and configuration (`api_test.py`).
- `api/tests/blockchain/gateway_integration_test.py`: the web3.py gateway against the real contracts on a Hardhat
  node; skipped unless `CHAIN_IT_DEPLOYMENT_FILE` is set. CI runs it in the "Chain" job.
- `web/src/ledger/chain.test.js`, `stages.test.js`: the AL-Web helpers.

## Code

`api/src/blockchain/`: `hashing.py` (refs, canonical JSON, units), `gateway.py` (web3.py, signing, error decoding),
`service.py` (`LedgerService`: what is written at each lifecycle step, idempotent), `settlement.py` (snapshot,
settle, verify), `models.py`, `v1/router.py`, `dependencies.py`. AL-Web: `web/src/ledger/OnChain.jsx`, `chain.js`.
