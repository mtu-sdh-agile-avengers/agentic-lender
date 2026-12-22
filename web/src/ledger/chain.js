// What AL-Core wrote on the real blockchain for an application (ALG4-95/96/97/99).
// `application.chain` comes from GET /api/v1/loan-applications/{id} once the bank officer has
// sent the decision to the blockchain (POST .../settlement); GET .../settlement/verification
// checks it against the AuditRegistry contract. Pure functions, covered by chain.test.js.

export const NETWORKS = {
  31337: {name: 'Local Hardhat chain', short: 'Local chain', explorer: null},
  137: {name: 'Polygon', short: 'Polygon', explorer: 'https://polygonscan.com'},
  80002: {name: 'Polygon Amoy testnet', short: 'Polygon Amoy', explorer: 'https://amoy.polygonscan.com'},
};

export function networkOf(chainId) {
  return NETWORKS[chainId] ?? {name: `Chain ${chainId}`, short: `Chain ${chainId}`, explorer: null};
}

/** Link to a transaction, address or loan-note token on the network's explorer; null on a local chain. */
export function explorerUrl(chainId, kind, value, tokenId) {
  const {explorer} = networkOf(chainId);
  if (!explorer || !value) return null;
  if (kind === 'tx') return `${explorer}/tx/${value}`;
  if (kind === 'address') return `${explorer}/address/${value}`;
  if (kind === 'token') return `${explorer}/token/${value}?a=${tokenId}`;
  return null;
}

export const EVENT_LABELS = {
  approved: 'Approved',
  conditionally_approved: 'Conditionally approved',
  declined: 'Declined',
  funded: 'Funded',
  cancelled: 'Cancelled',
  closed: 'Closed',
};

export const LOAN_NOTE_LABELS = {
  approved: 'Issued to the bank, not funded yet',
  funded: 'Funded',
  closed: 'Closed (repaid)',
  cancelled: 'Cancelled before funding',
};

const DECISION_EVENTS = ['approved', 'conditionally_approved', 'declined'];

/** The audit record of the underwriting decision, or null if it is not on-chain. */
export function decisionRecord(chain) {
  return chain?.auditEntries?.find((entry) => DECISION_EVENTS.includes(entry.event)) ?? null;
}

/** May this user send the application's decision to the blockchain now? Mirrors AL-Core's rules. */
export function canSettle(application, uid) {
  return Boolean(application?.decision && uid && application.bankOfficerId === uid && !decisionRecord(application.chain));
}

export const CHECK_LABELS = {
  verified: 'Matches the chain',
  changed: 'Changed since it was sealed',
  missing: 'Not found on this chain',
};

/** One line for the result of GET .../settlement/verification. */
export function verificationSummary(result) {
  if (!result) return null;
  if (!result.settled) return {tone: 'idle', text: 'Nothing has been sent to the blockchain for this application yet.'};
  const changed = result.entries.filter((entry) => entry.status === 'changed').length;
  const missing = result.entries.filter((entry) => entry.status === 'missing').length;
  if (result.verified) {
    const n = result.entries.length;
    return {tone: 'ok', text: `Verified on ${networkOf(result.chainId).short}: ${n} record${n === 1 ? '' : 's'} in AuditRegistry match${n === 1 ? 'es' : ''} the record in AL-Core.`};
  }
  if (changed) return {tone: 'bad', text: `${changed} record${changed === 1 ? ' was' : 's were'} changed after being sealed: ${changed === 1 ? 'its' : 'their'} hash no longer matches AuditRegistry.`};
  if (missing) return {tone: 'warn', text: `${missing} record${missing === 1 ? ' is' : 's are'} not on the chain AL-Core is connected to (was the local chain restarted?).`};
  return {tone: 'bad', text: 'The record could not be verified.'};
}

/** Error text for settling and verifying. */
export function settlementErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 403: return 'Only the underwriter assigned to this application can send it to the blockchain.';
    case 404: return 'This application was not found, or you no longer have access to it.';
    case 409: return typeof error.detail === 'string' ? error.detail : 'The application is not ready to be settled yet.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    case 502: return 'The blockchain transaction failed. Please try again.';
    case 503: return 'The blockchain is not available right now. Is the local chain running?';
    default: return 'That did not work. Please try again.';
  }
}
