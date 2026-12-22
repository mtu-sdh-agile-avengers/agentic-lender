import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],

  solidity: {
    profiles: {
      // tests and local development: fast compilation, readable stack traces
      default: {
        version: "0.8.34",
      },

      // used by deployments to real networks; same code, smaller and cheaper bytecode
      production: {
        version: "0.8.34",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },

  // `npx hardhat test` needs no entry here: it runs on an in-process simulated chain.
  networks: {
    // `npx hardhat node` on this machine; uses the node's 20 pre-funded dev accounts
    localhost: {
      type: "http",
      url: "http://127.0.0.1:8545",
    },

    // the `chain` service inside docker compose (used by the `chain-deploy` service)
    docker: {
      type: "http",
      url: "http://chain:8545",
    },

    // Polygon Amoy testnet. Values come from the Hardhat keystore or environment variables
    // and are only asked for when this network is used.
    //   account 0: admin wallet (deploys, manages roles)
    //   account 1: AL-Core wallet (gets RECORDER_ROLE and OPERATOR_ROLE)
    amoy: {
      type: "http",
      chainId: 80002,
      url: configVariable("AMOY_RPC_URL"),
      accounts: [configVariable("AMOY_ADMIN_KEY"), configVariable("AMOY_CORE_KEY")],
    },

    // Polygon mainnet: real POL (cents) and permanent, public records. Same two accounts.
    polygon: {
      type: "http",
      chainId: 137,
      url: configVariable("POLYGON_RPC_URL"),
      accounts: [configVariable("POLYGON_ADMIN_KEY"), configVariable("POLYGON_CORE_KEY")],
    },
  },
});
