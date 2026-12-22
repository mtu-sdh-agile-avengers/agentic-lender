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

The deployed demo (Azure) uses Amoy, because the local chain forgets everything on restart. The
`amoy` network in `hardhat.config.ts` takes its values from the Hardhat keystore or the
environment: `AMOY_RPC_URL`, `AMOY_ADMIN_KEY` (account 0, deploys) and `AMOY_CORE_KEY`
(account 1, AL-Core).

With Docker only (PowerShell; the `chain` service has Node.js and this folder mounted):

```powershell
# 1. two wallets; copy both keys into a password manager, nothing is saved
docker compose run --rm --no-deps chain sh -c "npm install --no-audit --no-fund && node scripts/new-wallets.mjs"

# 2. test POL for both addresses from a faucet: https://docs.polygon.technology/tools/gas/matic-faucet/
#    admin: 0.15 POL for the deployment; AL-Core: about 0.035 POL for every approved loan.
#    It must be test POL on Amoy: real POL on Polygon mainnet does not show up here

# 3. deploy (the keys are typed hidden, so they end up neither in the history nor on the screen)
function Read-Key($name) { [Net.NetworkCredential]::new("", (Read-Host $name -AsSecureString)).Password }
$env:AMOY_RPC_URL = "https://polygon-amoy-bor-rpc.publicnode.com"
$env:AMOY_ADMIN_KEY = Read-Key "admin private key"
$env:AMOY_CORE_KEY = Read-Key "AL-Core private key"
docker compose run --rm --no-deps -e AMOY_RPC_URL -e AMOY_ADMIN_KEY -e AMOY_CORE_KEY chain sh -c "npm install --no-audit --no-fund && npm run deploy:amoy"
Remove-Item Env:AMOY_ADMIN_KEY, Env:AMOY_CORE_KEY
```

With Node.js: `npx hardhat keystore set AMOY_RPC_URL` (and the two keys), then `npm run deploy:amoy`.

The script (`scripts/deploy-public.ts`) first shows both wallets and what the deployment costs, and
sends nothing if the admin wallet has too little. It can be run again: deployed contracts are reused.
Hardhat Ignition is only used locally. On Amoy it always offers 32 gwei, but the base fee is 30 and
validators want a tip of at least 25, so its transactions would never be mined. For a higher tip than
the default 26 gwei set `PRIORITY_FEE_GWEI` (and pass it with `-e`).

Commit `deployments/deployment.80002.json` (addresses and ABIs, no secrets): the Azure deploy builds
it into AL-Core. AL-Core then needs `CHAIN_RPC_URL`, `CHAIN_DEPLOYMENT_FILE`,
`CHAIN_OPERATOR_PRIVATE_KEY` (the AMOY_CORE_KEY wallet), `CHAIN_NOTE_HOLDER` (the admin address)
and `CHAIN_REF_SALT`; on Azure these come from GitHub (docs/deploy.md, "Blockchain").

A fresh deployment (delete the file first) has new addresses and makes the records in the old
contracts unverifiable, so avoid it once loans are settled.

### Polygon mainnet instead of Amoy

When no faucet gives test POL, the same script deploys to Polygon mainnet for a few cents of real POL
(December 2026: about 0.7 POL for the deployment, 0.1 POL for every approved loan). It shows the cost
and asks for a typed "yes". Records there are public and permanent, so use demo loans only.

```powershell
$env:POLYGON_RPC_URL = "https://polygon.drpc.org"
$env:POLYGON_ADMIN_KEY = Read-Key "admin private key"
$env:POLYGON_CORE_KEY = Read-Key "AL-Core private key"
docker compose run --rm --no-deps -e POLYGON_RPC_URL -e POLYGON_ADMIN_KEY -e POLYGON_CORE_KEY chain sh -c "npm install --no-audit --no-fund && npm run deploy:polygon"
Remove-Item Env:POLYGON_ADMIN_KEY, Env:POLYGON_CORE_KEY
```

The RPC must answer `null` for a transaction it does not know yet. PublicNode's mainnet RPC answers 403
instead, which breaks waiting for a transaction, both here and in AL-Core.

Then commit `deployments/deployment.137.json` and set `CHAIN_ID` to `137` (docs/deploy.md).

## Files

- `contracts/AuditRegistry.sol`, `contracts/LoanNote.sol`
- `test/AuditRegistry.ts`, `test/LoanNote.ts`: Mocha + ethers tests
- `ignition/modules/AgenticLender.ts`: deploys both, with account 0 as admin and account 1 as AL-Core
- `scripts/export-deployment.ts`: writes `deployment.<chainId>.json` for AL-Core (and AL-Web)
- `scripts/deploy-public.ts`: deploys both contracts to a public chain (Amoy or Polygon) and writes the same file
- `scripts/new-wallets.mjs`: creates the admin and AL-Core wallets for a public chain
