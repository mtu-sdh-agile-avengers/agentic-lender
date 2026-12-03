# chain: Agentic Lender smart contracts

Hardhat 3 project with the two contracts AL-Core writes to when a bank officer settles an
underwriting decision (ALG4-95, ALG4-96, ALG4-97, ALG4-99). AL-Core talks to them through
`api/src/blockchain/`; AL-Web shows the result in the Loan File's "Blockchain record". The whole
flow is described in [docs/api/blockchain.md](../docs/api/blockchain.md).

| Contract | What it keeps | Who writes |
|---|---|---|
| `AuditRegistry` | Per application, an append-only list of records: event (Approved, Declined, Funded, ...), the SHA-256 of the decision snapshot, a salted reference to the officer, block time. `verify()` answers whether a hash is the one recorded. | `RECORDER_ROLE` (AL-Core) |
| `LoanNote` | One ERC-721 token per approved loan, issued to the bank: terms in integer units (cents, basis points, months), the audit hash of the approval, and the status (Approved, Funded, Closed, Cancelled). | `OPERATOR_ROLE` (AL-Core) |

No personal data goes on-chain: applications are referenced by `keccak256(applicationId)`,
people by `keccak256(salt:uid)`, documents by their SHA-256. Both contracts use OpenZeppelin 5
`AccessControl`; the admin wallet (deployer) can grant and revoke the AL-Core wallet's roles.

## Commands

Node 22.10 or newer.

```bash
npm ci
npx hardhat test                 # 31 tests on an in-process chain, nothing to start
npx hardhat node                 # local chain on 127.0.0.1:8545 with 20 funded dev accounts
npm run deploy:local             # in a second terminal: deploy both contracts, then export
                                 # deployments/deployment.31337.json (addresses + ABIs) for AL-Core
```

`deploy:local` runs Ignition with `--reset`, because a restarted `hardhat node` is an empty chain.
To run it without questions (scripts, CI): `HARDHAT_IGNITION_CONFIRM_RESET=false HARDHAT_IGNITION_CONFIRM_DEPLOYMENT=false`.

With Docker nothing has to be run by hand: `docker compose up` starts the `chain` service
(this folder, `hardhat node`), then the one-shot `chain-deploy` deploys and exports into a volume
that AL-Core reads. The local chain is in memory, so every `up` starts from an empty chain.

Accounts on the local chain (publicly known keys, worthless anywhere else):

| Account | Role | Address |
|---|---|---|
| #0 | admin (deployer) and the bank's wallet that receives loan notes | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` |
| #1 | AL-Core: `RECORDER_ROLE` + `OPERATOR_ROLE`, pays for gas | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` |

## Polygon Amoy (public testnet)

The `amoy` network in `hardhat.config.ts` takes its values from the Hardhat keystore or the
environment: `AMOY_RPC_URL`, `AMOY_ADMIN_KEY` (account 0, deploys) and `AMOY_CORE_KEY`
(account 1, AL-Core). Both wallets need test POL from a faucet.

```bash
npx hardhat keystore set AMOY_RPC_URL      # and AMOY_ADMIN_KEY, AMOY_CORE_KEY
npx hardhat ignition deploy ignition/modules/AgenticLender.ts --network amoy
npx hardhat run scripts/export-deployment.ts --network amoy     # deployments/deployment.80002.json
```

Then give AL-Core `CHAIN_RPC_URL`, `CHAIN_DEPLOYMENT_FILE`, `CHAIN_OPERATOR_PRIVATE_KEY` (the
AMOY_CORE_KEY wallet), `CHAIN_NOTE_HOLDER` and `CHAIN_REF_SALT`. Unlike the local files,
`ignition/deployments/chain-80002/` and `deployments/deployment.80002.json` should be committed:
they are the record of what was deployed where.

## Files

- `contracts/AuditRegistry.sol`, `contracts/LoanNote.sol`
- `test/AuditRegistry.ts`, `test/LoanNote.ts`: Mocha + ethers tests
- `ignition/modules/AgenticLender.ts`: deploys both, with account 0 as admin and account 1 as AL-Core
- `scripts/export-deployment.ts`: writes `deployment.<chainId>.json` for AL-Core (and AL-Web)
