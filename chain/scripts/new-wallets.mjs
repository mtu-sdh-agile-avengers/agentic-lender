/**
 * Creates the two wallets a public chain (Polygon Amoy) needs and prints their keys.
 *
 *   node scripts/new-wallets.mjs
 *   docker compose run --rm --no-deps chain node scripts/new-wallets.mjs   (no Node.js on the machine)
 *
 * admin    deploys the contracts, manages roles, receives the loan notes (CHAIN_NOTE_HOLDER)
 * AL-Core  signs every lending transaction and pays its gas (CHAIN_OPERATOR_PRIVATE_KEY)
 *
 * Nothing is saved: copy the keys somewhere safe (a password manager) right away. Use these
 * wallets for the testnet only, never for real money.
 */
import { Wallet } from "ethers";

const wallets = [
  ["admin", "AMOY_ADMIN_KEY", "address -> CHAIN_NOTE_HOLDER variable"],
  ["AL-Core", "AMOY_CORE_KEY", "key -> CHAIN_OPERATOR_PRIVATE_KEY secret"],
];

for (const [name, keyVariable, use] of wallets) {
  const wallet = Wallet.createRandom();
  console.log(`${name} wallet (${use})`);
  console.log(`  address      ${wallet.address}`);
  console.log(`  private key  ${wallet.privateKey}   (${keyVariable})`);
  console.log();
}

console.log("Fund both addresses with test POL from a faucet, then deploy: chain/README.md, Polygon Amoy.");
