import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  canSettle, decisionRecord, explorerUrl, networkOf, settlementErrorMessage, verificationSummary,
} from './chain.js';

const TX = `0x${'ab'.repeat(32)}`;
const chain = {
  chainId: 31337,
  registryAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
  loanNoteAddress: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  applicationRef: `0x${'11'.repeat(32)}`,
  tokenId: 1,
  loanStatus: 'approved',
  auditEntries: [{event: 'approved', recordIndex: 0, docHash: `0x${'22'.repeat(32)}`, recordedAt: '2026-12-03T10:00:00Z', tx: {txHash: TX, blockNumber: 3, gasUsed: 1}}],
  loanTxs: [],
};

test('networks: local chain has no explorer, Amoy links to Polygonscan', () => {
  assert.equal(networkOf(31337).name, 'Local Hardhat chain');
  assert.equal(explorerUrl(31337, 'tx', TX), null);
  assert.equal(explorerUrl(137, 'tx', TX), `https://polygonscan.com/tx/${TX}`);
  assert.equal(explorerUrl(80002, 'tx', TX), `https://amoy.polygonscan.com/tx/${TX}`);
  assert.equal(explorerUrl(80002, 'token', chain.loanNoteAddress, 1), `https://amoy.polygonscan.com/token/${chain.loanNoteAddress}?a=1`);
  assert.equal(networkOf(5).name, 'Chain 5');
});

test('the decision record is the approved / declined one', () => {
  assert.equal(decisionRecord(chain).recordIndex, 0);
  assert.equal(decisionRecord({auditEntries: [{event: 'funded'}]}), null);
  assert.equal(decisionRecord(null), null);
});

test('only the assigned underwriter settles, once, after deciding', () => {
  const decided = {decision: {outcome: 'Approved'}, bankOfficerId: 'officer', chain: null};
  assert.equal(canSettle(decided, 'officer'), true);
  assert.equal(canSettle(decided, 'broker'), false);
  assert.equal(canSettle({...decided, decision: null}, 'officer'), false);
  assert.equal(canSettle({...decided, chain}, 'officer'), false);
});

test('verification summary', () => {
  assert.equal(verificationSummary(null), null);
  assert.equal(verificationSummary({settled: false, entries: []}).tone, 'idle');
  const ok = verificationSummary({settled: true, verified: true, chainId: 31337, entries: [{status: 'verified'}]});
  assert.equal(ok.tone, 'ok');
  assert.match(ok.text, /1 record in AuditRegistry matches/);
  assert.equal(verificationSummary({settled: true, verified: false, chainId: 31337, entries: [{status: 'changed'}]}).tone, 'bad');
  assert.equal(verificationSummary({settled: true, verified: false, chainId: 31337, entries: [{status: 'missing'}]}).tone, 'warn');
});

test('errors are explained', () => {
  assert.match(settlementErrorMessage({status: 503}), /blockchain is not available/);
  assert.equal(settlementErrorMessage({status: 409, detail: 'no underwriting decision yet'}), 'no underwriting decision yet');
});
