/**
 * Writes the deployed contract addresses and ABIs into one JSON file for AL-Core (and AL-Web).
 *
 *   npx hardhat run scripts/export-deployment.ts --network localhost
 *
 * Reads:  ignition/deployments/chain-<chainId>/deployed_addresses.json  (written by Ignition)
 *         artifacts/contracts/<Name>.sol/<Name>.json                    (written by compile)
 * Writes: $EXPORT_DIR/deployment.<chainId>.json                        (default: ./deployments)
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { network } from "hardhat";

const MODULE_ID = "AgenticLenderModule";
const CONTRACTS = ["AuditRegistry", "LoanNote"] as const;

// In early Hardhat 3 releases this function was called network.connect().
const { ethers } = await network.create();
const { chainId } = await ethers.provider.getNetwork();

const deployedPath = path.join("ignition", "deployments", `chain-${chainId}`, "deployed_addresses.json");
const deployed: Record<string, string> = JSON.parse(await readFile(deployedPath, "utf8"));

const contracts: Record<string, { address: string; abi: unknown[] }> = {};
for (const name of CONTRACTS) {
  const address = deployed[`${MODULE_ID}#${name}`];
  if (address === undefined) {
    throw new Error(`${name} is not in ${deployedPath}; run the Ignition deployment first`);
  }

  // sanity check: there must be code at the address on the connected chain
  if ((await ethers.provider.getCode(address)) === "0x") {
    throw new Error(`No contract code at ${address} on chain ${chainId}; redeploy with --reset`);
  }

  const artifactPath = path.join("artifacts", "contracts", `${name}.sol`, `${name}.json`);
  const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
  contracts[name] = { address, abi: artifact.abi };
}

const outDir = process.env.EXPORT_DIR ?? "deployments";
await mkdir(outDir, { recursive: true });

const outFile = path.join(outDir, `deployment.${chainId}.json`);
await writeFile(outFile, JSON.stringify({ chainId: Number(chainId), contracts }, null, 2) + "\n");

console.log(`Deployment for chain ${chainId} exported to ${outFile}`);
for (const [name, { address }] of Object.entries(contracts)) {
  console.log(`  ${name.padEnd(14)} ${address}`);
}