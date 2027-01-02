import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canClaim, canRelease, canAssignUnderwriter, canRemoveUnderwriter, underwriterName, canRunAssessment, isRunning, decisionTone, tallyVotes, agentLabel, providerLabel,
  affordabilityRows, collateralRows, riskRows, riskFactors, breachedLimits,
  canDecide, decisionBlocker, suggestedDecision, conditionList, MAX_CONDITIONS, decisionErrorMessage, canFund, fundingErrorMessage,
  auditPackBlocker, auditPackFileName, auditPackErrorMessage,
} from './assessment.js';

const BROKER = 'broker-uid';
const OFFICER = 'officer-uid';
const unclaimed = {status: 'Applied', brokerId: null, bankOfficerId: null};
const claimed = {status: 'Applied', brokerId: BROKER, bankOfficerId: null};

test('only a broker can claim an open, unclaimed application', () => {
  assert.equal(canClaim(unclaimed, 'mortgage_broker'), true);
  assert.equal(canClaim(unclaimed, 'underwriting_bank_officer'), false);
  assert.equal(canClaim(claimed, 'mortgage_broker'), false);
  assert.equal(canClaim({...unclaimed, status: 'Closed'}, 'mortgage_broker'), false);
});

test('the claiming broker can release it until an underwriter is assigned', () => {
  assert.equal(canRelease(claimed, BROKER), true);
  assert.equal(canRelease(claimed, 'another-broker'), false);
  assert.equal(canRelease({...claimed, bankOfficerId: OFFICER}, BROKER), false);
  assert.equal(canRelease({...claimed, status: 'Underwriter Approved'}, BROKER), false);
});

test('the claiming broker assigns the underwriter, and can change them until the decision', () => {
  assert.equal(canAssignUnderwriter(claimed, BROKER), true);
  assert.equal(canAssignUnderwriter({...claimed, status: 'AI Deliberated', bankOfficerId: OFFICER}, BROKER), true);
  assert.equal(canAssignUnderwriter({...claimed, status: 'Underwriter Approved', bankOfficerId: OFFICER}, BROKER), false);
  assert.equal(canAssignUnderwriter(claimed, 'another-broker'), false);
  assert.equal(canAssignUnderwriter({...claimed, bankOfficerId: OFFICER}, OFFICER), false);
  assert.equal(canAssignUnderwriter(unclaimed, undefined), false);
});

test('the broker or the underwriter can remove the underwriter until the decision', () => {
  const assigned = {...claimed, bankOfficerId: OFFICER};
  for (const uid of [BROKER, OFFICER]) {
    assert.equal(canRemoveUnderwriter(assigned, uid), true);
    assert.equal(canRemoveUnderwriter({...assigned, status: 'AI Deliberated'}, uid), true);
    for (const status of ['Underwriter Approved', 'Funded', 'Closed']) assert.equal(canRemoveUnderwriter({...assigned, status}, uid), false);
  }
  assert.equal(canRemoveUnderwriter(assigned, 'someone-else'), false);
  assert.equal(canRemoveUnderwriter(claimed, BROKER), false); // nobody to remove
  assert.equal(canRemoveUnderwriter(unclaimed, null), false);
});

test('an underwriter without a name is shown by email', () => {
  assert.equal(underwriterName({fullName: 'Orla Officer', email: 'orla@bank.example'}), 'Orla Officer');
  assert.equal(underwriterName({fullName: null, email: 'orla@bank.example'}), 'orla@bank.example');
});

test('only the assigned broker or underwriter can run the AI committee, while the application is open', () => {
  const assigned = {...claimed, bankOfficerId: OFFICER};
  assert.equal(canRunAssessment(assigned, BROKER), true);
  assert.equal(canRunAssessment(assigned, OFFICER), true);
  assert.equal(canRunAssessment({...assigned, status: 'AI Deliberated'}, OFFICER), true);
  assert.equal(canRunAssessment(unclaimed, BROKER), false);
  assert.equal(canRunAssessment({...assigned, status: 'Closed'}, BROKER), false);
  assert.equal(canRunAssessment(assigned, undefined), false);
});

test('a run counts as in progress only while queued or running', () => {
  assert.equal(isRunning({status: 'queued'}), true);
  assert.equal(isRunning({status: 'running'}), true);
  assert.equal(isRunning({status: 'done'}), false);
  assert.equal(isRunning({status: 'failed'}), false);
  assert.equal(isRunning(null), false);
});

test('decisions map to pill colours and votes are tallied, unanswered as Unavailable', () => {
  assert.equal(decisionTone('Approve'), 'low');
  assert.equal(decisionTone('Conditionally Approve'), 'medium');
  assert.equal(decisionTone('Decline'), 'high');
  assert.equal(decisionTone('Unavailable'), 'neutral');
  assert.deepEqual(
    tallyVotes([{decision: 'Approve'}, {decision: 'Approve'}, {decision: null}, {decision: 'Decline'}]),
    {Approve: 2, Unavailable: 1, Decline: 1},
  );
});

test('agent names read as words, with known agents given friendly labels', () => {
  assert.equal(agentLabel('auto_decline'), 'Automatic decline');
  assert.equal(agentLabel('valuation'), 'Valuation agent');
  assert.equal(agentLabel('credit_history'), 'Credit history');
  assert.equal(agentLabel(undefined), 'Unknown');
  assert.equal(providerLabel('groq'), 'Groq');
  assert.equal(providerLabel('Ollama'), 'Ollama (local)');
  assert.equal(providerLabel('mistral_large'), 'Mistral large');
});

test('figures are formatted, and missing figures are left out', () => {
  assert.deepEqual(
    affordabilityRows({monthly_repayment: 1513, dti_percent: 31.2, lti_multiple: 3.69}).map(([label]) => label),
    ['Monthly repayment', 'Debt-to-income', 'Loan-to-income'],
  );
  assert.deepEqual(affordabilityRows({dti_percent: 0}), [['Debt-to-income', '0%']]);
  const collateral = Object.fromEntries(collateralRows({estimate: 400000, asking_price: 420000, gap_percent: 5, overvalued: false, ltv_percent: 84, ltv_basis: 'model estimate'}));
  assert.equal(collateral['Price vs valuation'], '+5%');
  assert.equal(collateral['Overvalued'], 'No');
  assert.equal(collateral['LTV'], '84% (on model estimate)');
  assert.deepEqual(riskRows({tier: 'Medium', score: 42, approval_chance_percent: 61}),
    [['Risk tier', 'Medium'], ['Risk score', '42 / 100'], ['Approval chance', '61%']]);
  assert.deepEqual(affordabilityRows(null), []);
  assert.deepEqual(collateralRows(undefined), []);
});

test('risk factors and broken limits are listed once', () => {
  assert.deepEqual(riskFactors({factors: [
    {factor: 'dti', label: 'Debt-to-income', value: 31.2, unit: '%', points: 12, max_points: 25},
    {factor: 'lti', label: 'Loan-to-income', value: 3.7, unit: 'x', points: 10, max_points: 25},
    {factor: 'income_headroom', label: 'Income left after repayments', value: 3449, unit: 'EUR/month', points: 0, max_points: 10},
  ]}), [
    {label: 'Debt-to-income', value: '31.2%', points: '12 / 25'},
    {label: 'Loan-to-income', value: '3.7 x', points: '10 / 25'},
    {label: 'Income left after repayments', value: '3,449 EUR/month', points: '0 / 10'},
  ]);
  assert.deepEqual(breachedLimits({
    affordability: {breaches: ['LTI above 4x']},
    collateral: {breaches: ['LTV above 90%']},
    risk: {hard_breaches: ['LTI above 4x']},
  }), ['LTI above 4x', 'LTV above 90%']);
  assert.deepEqual(breachedLimits({}), []);
});

const ready = {status: 'AI Deliberated', brokerId: BROKER, bankOfficerId: OFFICER, decision: null};
const approved = {...ready, status: 'Underwriter Approved', decision: {outcome: 'Approved', reason: 'Sound', conditions: []}};

test('only the assigned underwriter decides, and only after the AI committee', () => {
  assert.equal(canDecide(ready, OFFICER), true);
  assert.equal(canDecide(ready, BROKER), false);
  assert.equal(canDecide(ready, undefined), false);
  assert.equal(canDecide({...ready, status: 'Applied'}, OFFICER), false);
  assert.equal(canDecide(approved, OFFICER), false);
  assert.equal(decisionBlocker(ready, OFFICER), '');
  assert.match(decisionBlocker(ready, BROKER), /underwriter assigned/);
  assert.match(decisionBlocker({...ready, status: 'Applied'}, OFFICER), /AI committee/);
  assert.match(decisionBlocker({...ready, bankOfficerId: null}, BROKER), /No underwriter/);
  assert.match(decisionBlocker({...ready, status: 'Closed'}, OFFICER), /closed/);
  assert.equal(decisionBlocker(approved, BROKER), '');
});

test('the form starts from the AI verdict, or the risk tier when the models gave none', () => {
  assert.deepEqual(suggestedDecision({decision: 'Conditionally Approve', conditions: ['Payslips']}, 'Medium'),
    {outcome: 'Approved', conditions: ['Payslips'], basis: 'verdict'});
  assert.deepEqual(suggestedDecision({decision: 'Decline', conditions: ['x']}, 'Low'), {outcome: 'Declined', conditions: [], basis: 'verdict'});
  assert.equal(suggestedDecision({decision: 'Unavailable'}, 'High').outcome, 'Declined');
  assert.equal(suggestedDecision({decision: 'Error'}, 'Low').outcome, 'Approved');
  assert.equal(suggestedDecision({decision: 'Unavailable'}, 'High').basis, 'risk');
  assert.deepEqual(suggestedDecision(null, null), {outcome: 'Approved', conditions: [], basis: 'none'});
});

test('conditions are one per line, trimmed, without blanks, at most 20', () => {
  assert.deepEqual(conditionList(' Payslips \n\n  Bank statements\n'), ['Payslips', 'Bank statements']);
  assert.deepEqual(conditionList(''), []);
  assert.equal(conditionList(Array.from({length: 25}, (_, i) => `Item ${i}`).join('\n')).length, MAX_CONDITIONS);
});

test('only the assigned underwriter downloads the audit pack, once decided', () => {
  assert.equal(auditPackBlocker(approved, OFFICER), '');
  assert.match(auditPackBlocker(ready, OFFICER), /approved or declined/);
  assert.match(auditPackBlocker(approved, BROKER), /underwriter assigned/);
  assert.match(auditPackBlocker(approved, undefined), /underwriter assigned/);
  assert.equal(auditPackFileName('app-1', 'pdf'), 'audit-pack-app-1.pdf');
  assert.equal(auditPackFileName('app-1', 'csv'), 'audit-pack-app-1.csv');
});

test('decision and audit pack errors explain what to do', () => {
  assert.match(decisionErrorMessage({status: 409}), /no longer waiting/);
  assert.match(decisionErrorMessage({status: 403}), /assigned/);
  assert.equal(decisionErrorMessage({status: 0, message: 'AL-Core is unreachable.'}), 'AL-Core is unreachable.');
  assert.match(auditPackErrorMessage({status: 409}), /decision/);
  assert.match(auditPackErrorMessage({status: 500}), /could not be downloaded/);
});

test('only the assigned underwriter funds, and only an approved loan', () => {
  const approved = {...claimed, bankOfficerId: OFFICER, status: 'Underwriter Approved'};
  assert.equal(canFund(approved, OFFICER), true);
  assert.equal(canFund(approved, BROKER), false);
  assert.equal(canFund(approved, undefined), false);
  for (const status of ['Applied', 'AI Deliberated', 'Funded', 'Closed']) assert.equal(canFund({...approved, status}, OFFICER), false);
});

test('a refused payout says why', () => {
  assert.equal(fundingErrorMessage({status: 409, detail: 'Send the decision to the blockchain before marking the loan as funded'}), 'Send the decision to the blockchain before marking the loan as funded.');
  assert.match(fundingErrorMessage({status: 503}), /not marked as funded/);
});
