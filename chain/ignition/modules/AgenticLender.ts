import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/**
 * Deploys both Agentic Lender contracts.
 *
 * Accounts come from the network config (hardhat.config.ts):
 *   account 0: admin wallet. Pays for the deployment and manages roles.
 *   account 1: AL-Core wallet. Signs every lending transaction (RECORDER_ROLE + OPERATOR_ROLE).
 * Keeping them separate means a leaked AL-Core key can be revoked by the admin.
 */
export default buildModule("AgenticLenderModule", (m) => {
  const admin = m.getAccount(0);
  const operator = m.getAccount(1);

  const registry = m.contract("AuditRegistry", [admin, operator]);
  const loanNote = m.contract("LoanNote", [admin, operator]);

  return { registry, loanNote };
});