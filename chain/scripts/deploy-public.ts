/**
 * Deploys AuditRegistry and LoanNote to a public chain and writes the deployment file for AL-Core.
 *
 *   npm run deploy:amoy       Polygon Amoy, the testnet (test POL from a faucet)
 *   npm run deploy:polygon    Polygon mainnet: real POL, asks for a typed "yes" before sending
 *
 * Accounts (hardhat.config.ts): 0 = admin (pays, manages roles), 1 = AL-Core (RECORDER + OPERATOR role).
 * Writes: deployments/deployment.<chainId>.json   addresses + ABIs, no secrets: commit it
 *
 * Why not Hardhat Ignition, like on the local chain: Ignition always offers 32 gwei on Amoy and
 * cannot be configured there. Amoy's base fee is 30 gwei and validators want a tip of at least 25,
 * so such a transaction would wait forever. This script pays base fee + tip (EIP-1559).
 *
 * Safe to run again: the address follows from the wallet and its nonce, so it is written down before
 * the transaction is sent, and a contract that made it to the chain is found and reused.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";

import { artifacts, network } from "hardhat";

const CONTRACTS = ["AuditRegistry", "LoanNote"] as const;
type ContractName = (typeof CONTRACTS)[number];
type Pending = Partial<Record<ContractName, { address: string; nonce: number }>>;

const EXPLORERS: Record<string, string> = {
  "137": "https://polygonscan.com",
  "80002": "https://amoy.polygonscan.com",
};
const REAL_MONEY = new Set(["137"]);
const TX_TIMEOUT_MS = 5 * 60 * 1000;

const { ethers } = await network.create();
const { provider } = ethers;
const chainId = (await provider.getNetwork()).chainId.toString();
const [admin, core] = await ethers.getSigners();
const pol = (wei: bigint) => `${Number(ethers.formatEther(wei)).toFixed(4)} POL`;

const outDir = process.env.EXPORT_DIR ?? "deployments";
const outFile = path.join(outDir, `deployment.${chainId}.json`);
const pendingFile = path.join(outDir, `pending.${chainId}.json`);
await mkdir(outDir, { recursive: true });

const readJson = async (file: string) => {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};
const fail = (message: string): never => {
  console.error(`\n${message}`);
  process.exit(1);
};
const hasCode = async (address: string) => (await provider.getCode(address)) !== "0x";
// A public RPC is many nodes: the one that answers next may be a few blocks behind.
const waitForCode = async (address: string) => {
  for (let attempt = 0; attempt < 15; attempt++) {
    if (await hasCode(address)) return true;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return false;
};

console.log(`Chain ${chainId}`);
console.log(`  admin    ${admin.address}  ${pol(await provider.getBalance(admin.address))}`);
console.log(`  AL-Core  ${core.address}  ${pol(await provider.getBalance(core.address))}`);
if (admin.address === core.address) {
  fail("The admin and AL-Core keys are the same: use two wallets (scripts/new-wallets.mjs)");
}

// ---- already done?
const existing = await readJson(outFile);
if (existing !== undefined) {
  for (const name of CONTRACTS) {
    if (!(await hasCode(existing.contracts[name].address))) {
      fail(`${outFile} exists, but ${name} is not on chain ${chainId}. Delete the file to deploy again.`);
    }
  }
  console.log(`\nAlready deployed (${outFile}). Nothing to do.`);
  process.exit(0);
}

// ---- what is left to deploy, and does the admin wallet have enough for all of it?
const pending: Pending = (await readJson(pendingFile)) ?? {};
for (const name of CONTRACTS) {
  const entry = pending[name];
  if (entry === undefined) continue;
  if (!(await hasCode(entry.address))) {
    console.log(`\n${name}: looking for the contract of an earlier run at ${entry.address}...`);
    if (!(await waitForCode(entry.address))) {
      delete pending[name]; // never sent, dropped or reverted: deploy it again
      continue;
    }
  }
  console.log(`\n${name} is already deployed at ${entry.address}`);
}

const todo = CONTRACTS.filter((name) => pending[name] === undefined);
if (todo.length > 0) {
  const baseFee = (await provider.getBlock("latest"))?.baseFeePerGas ?? 0n;
  const maxPriorityFeePerGas = ethers.parseUnits(process.env.PRIORITY_FEE_GWEI ?? "26", "gwei");
  // Room for a rising base fee; only what the block really costs is charged. Amoy's base fee hardly
  // moves and faucets are stingy, so the cap (which the wallet must hold) stays low there.
  const maxFeePerGas = (REAL_MONEY.has(chainId) ? baseFee * 2n : (baseFee * 11n) / 10n) + maxPriorityFeePerGas;

  const gasLimits = new Map<ContractName, bigint>();
  for (const name of todo) {
    const factory = await ethers.getContractFactory(name, admin);
    const tx = await factory.getDeployTransaction(admin.address, core.address);
    gasLimits.set(name, ((await provider.estimateGas({ ...tx, from: admin.address })) * 105n) / 100n);
  }
  const gas = [...gasLimits.values()].reduce((sum, limit) => sum + limit, 0n);
  const needed = gas * maxFeePerGas;
  const balance = await provider.getBalance(admin.address);
  console.log(`\nDeployment: ${gas} gas, about ${pol(gas * (baseFee + maxPriorityFeePerGas))} (at most ${pol(needed)})`);
  if (balance < needed) {
    fail(
      `The admin wallet ${admin.address} has ${pol(balance)} but needs ${pol(needed)}: ` +
        `${pol(needed - balance)} more. Nothing was sent.`,
    );
  }

  if (REAL_MONEY.has(chainId)) {
    console.log(`\nThis is Polygon MAINNET: it spends real POL, and the contracts stay public forever.`);
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question(`Type "yes" to deploy: `);
    prompt.close();
    if (answer.trim().toLowerCase() !== "yes") fail("Cancelled. Nothing was sent.");
  }

  let nonce = await provider.getTransactionCount(admin.address); // counted here, see waitForCode
  for (const name of todo) {
    const factory = await ethers.getContractFactory(name, admin);
    pending[name] = { address: ethers.getCreateAddress({ from: admin.address, nonce }), nonce };
    await writeFile(pendingFile, JSON.stringify(pending, null, 2) + "\n");
    const contract = await factory.deploy(admin.address, core.address, {
      nonce: nonce++,
      gasLimit: gasLimits.get(name),
      maxFeePerGas,
      maxPriorityFeePerGas,
    });
    const tx = contract.deploymentTransaction()!;
    console.log(`${name}: sent ${tx.hash}, waiting to be mined...`);
    await tx.wait(1, TX_TIMEOUT_MS);
  }
}

// ---- the file AL-Core reads
const contracts: Record<string, { address: string; abi: unknown[] }> = {};
for (const name of CONTRACTS) {
  const { address } = pending[name]!;
  if (!(await waitForCode(address))) fail(`${name}: no code at ${address}; run the script again`);
  contracts[name] = { address, abi: [...(await artifacts.readArtifact(name)).abi] };
}
await writeFile(outFile, JSON.stringify({ chainId: Number(chainId), contracts }, null, 2) + "\n");
await rm(pendingFile, { force: true });

const explorer = EXPLORERS[chainId];
console.log(`\nDone: ${outFile} (commit it)`);
for (const name of CONTRACTS) {
  const { address } = contracts[name];
  console.log(`  ${name.padEnd(14)} ${address}${explorer ? `  ${explorer}/address/${address}` : ""}`);
}
console.log(`\nGitHub, environment "production":`);
console.log(`  variable CHAIN_NOTE_HOLDER           ${admin.address}`);
console.log(`  secret   CHAIN_OPERATOR_PRIVATE_KEY  the key of ${core.address}`);
console.log(`  secret   CHAIN_REF_SALT              a new random value, never changed later`);
if ((await provider.getBalance(core.address)) === 0n) {
  console.log(`\nThe AL-Core wallet is empty: it needs ${REAL_MONEY.has(chainId) ? "" : "test "}POL on this chain to send decisions to the chain.`);
}
