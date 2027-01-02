import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BROKER, OFFICER, applicationSummary, approvalRate, averageDecisionDays, documentCategory, fileSize, formatDays, formatRate, gapLabel, groupPage,
  monthlyActivity, nextStep, notifications, peopleSummary, priceVerdict, riskCounts, scenarioKey, scenarioLabel, scenarioRequest,
  searchWorkspace, statusCounts, statusGroup, timeAgo, valuationRequest,
} from './workspace.js';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const make = (id, fields = {}) => ({
  loanApplicationId: id, borrowerFullName: 'Bríd Borrower', brokerId: 'bro', bankOfficerId: 'off', status: 'Applied', assessmentId: null,
  loanAmount: 300000, deposit: 50000, termYears: 30, ltv: 0.857, annualGrossIncome: 85000, annualDebtRepayments: 2400, firstTimeBuyer: true,
  riskTier: null, decision: null, funding: null, chain: null,
  propertySpec: {county: 'Cork', address: '12 Main Street', propertyType: 'Semi-D', askingPrice: 350000, floorAreaM2: 110, bedrooms: 3, bathrooms: 2},
  createdAt: '2027-01-02T09:00:00Z', updatedAt: '2027-01-09T09:00:00Z',
  statusHistory: [{status: 'Applied', changedById: 'bor', changedAt: '2027-01-02T09:00:00Z'}], ...fields,
});
const approved = make('approved', {
  status: 'Underwriter Approved', assessmentId: 'a', riskTier: 'Low',
  decision: {outcome: 'Approved', reason: 'Affordable', conditions: ['Payslip'], decidedAt: '2027-01-06T09:00:00Z', decidedBy: 'off'},
  statusHistory: [{status: 'Underwriter Approved', changedById: 'off', changedAt: '2027-01-06T09:00:00Z'}],
});
const declined = make('declined', {
  status: 'Closed', assessmentId: 'a', riskTier: 'High',
  decision: {outcome: 'Declined', reason: 'DTI', conditions: [], decidedAt: '2027-01-04T09:00:00Z', decidedBy: 'off'},
  statusHistory: [{status: 'Closed', changedById: 'off', changedAt: '2027-01-04T09:00:00Z'}],
});
const withdrawn = make('withdrawn', {status: 'Closed', statusHistory: [{status: 'Closed', changedById: 'bor', changedAt: '2026-11-01T09:00:00Z'}]});

test('a closed application is declined or withdrawn', () => {
  assert.equal(statusGroup(declined), 'declined');
  assert.equal(statusGroup(withdrawn), 'withdrawn');
  const counts = Object.fromEntries(statusCounts([approved, declined, withdrawn, make('x')]).map(item => [item.key, item.count]));
  assert.deepEqual(counts, {applied: 1, deliberated: 0, approved: 1, funded: 0, declined: 1, withdrawn: 1});
});

test('closed applications are paged as declined or as withdrawn, never both', () => {
  const closed = [declined, withdrawn, make('d2', {...declined, loanApplicationId: 'd2'}), make('d3', {...declined, loanApplicationId: 'd3'})];
  const ids = page => page.items.map(item => item.loanApplicationId);
  const first = groupPage(closed, 'declined', 1, 2);
  assert.deepEqual(ids(first), ['declined', 'd2']);
  assert.deepEqual([first.total, first.totalPages, first.hasPrevious, first.hasNext], [3, 2, false, true]);
  const last = groupPage(closed, 'declined', 2, 2);
  assert.deepEqual(ids(last), ['d3']);
  assert.deepEqual([last.page, last.hasPrevious, last.hasNext], [2, true, false]);
  assert.deepEqual(ids(groupPage(closed, 'withdrawn', 1, 2)), ['withdrawn']);
  assert.deepEqual(ids(groupPage(closed, 'declined', 9, 2)), ['d3']); // a page that no longer exists
  assert.deepEqual(groupPage([declined], 'withdrawn', 1, 2), {items: [], page: 1, total: 0, totalPages: 0, hasPrevious: false, hasNext: false});
});

test('the average time to a decision ignores undecided applications', () => {
  assert.equal(averageDecisionDays([approved, declined, make('x')]), 3);
  assert.equal(averageDecisionDays([make('x')]), null);
  assert.equal(formatDays(null), '—');
  assert.equal(formatDays(0.2), 'Under 1 day');
  assert.equal(formatDays(1), '1 day');
  assert.equal(formatDays(3.26), '3.3 days');
});

test('the next step follows the application through both roles', () => {
  const title = (application, uid) => nextStep(application, uid)?.title ?? null;
  assert.equal(title(make('1', {bankOfficerId: null}), 'bro'), 'Assign an underwriter');
  assert.equal(title(make('1'), 'bro'), 'Run the AI assessment');
  assert.equal(title(make('1', {assessmentId: 'a'}), 'bro'), null); // the committee is at work
  assert.equal(title(make('1', {status: 'AI Deliberated', assessmentId: 'a'}), 'bro'), null);
  assert.equal(title(make('1', {status: 'AI Deliberated', assessmentId: 'a'}), 'off'), 'Make the decision');
  assert.equal(title(approved, 'off'), 'Send the decision to the blockchain');
  assert.equal(title({...approved, chain: {}}, 'off'), 'Mark the loan as funded');
  assert.equal(title({...approved, status: 'Funded', chain: {}}, 'off'), null);
  assert.equal(title(declined, 'off'), null);
  assert.equal(title(approved, 'bro'), null);
});

test('a broker sees unclaimed applications, next steps, messages and recent outcomes', () => {
  const items = notifications({
    applications: [make('todo', {bankOfficerId: null}), approved, withdrawn], unclaimed: [make('free', {brokerId: null})], unclaimedTotal: 3,
    conversations: [{id: 'c1', unread: true, interlocutor: {fullName: 'Orla Officer'}, lastMessagePreview: 'Hi', lastMessageAt: '2027-01-10T11:00:00Z'}, {id: 'c2', unread: false}],
    uid: 'bro', role: BROKER, now: NOW,
  });
  assert.deepEqual(items.map(item => item.title), ['New message from Orla Officer', 'Assign an underwriter', '3 unclaimed applications', 'Loan approved']);
  assert.deepEqual(items.map(item => item.urgent), [true, true, true, false]); // the withdrawal is too old to show
  assert.deepEqual(items[2].target, {page: 'pipeline', view: 'unclaimed'});
});

test('people are not told about their own actions, and officers not about unclaimed applications', () => {
  assert.deepEqual(notifications({applications: [declined], unclaimedTotal: 5, uid: 'off', role: OFFICER, now: NOW}), []);
});

test('time ago', () => {
  const ago = minutes => timeAgo(new Date(NOW - minutes * 60000).toISOString(), NOW);
  assert.deepEqual([0, 5, 180, 24 * 60, 5 * 24 * 60].map(ago), ['just now', '5 min ago', '3 h ago', '1 day ago', '5 days ago']);
  assert.equal(timeAgo(undefined, NOW), '');
});

test('search ignores accents and case, needs every word, and finds people', () => {
  const workspace = {applications: [make('abc123')], unclaimed: [make('free', {brokerId: null, propertySpec: {county: 'Galway'}})], people: [{uid: 'off', fullName: 'Orla Officer', email: 'orla@bank.ie'}]};
  const ids = query => searchWorkspace(workspace, query).map(result => result.id);
  assert.deepEqual(ids('brid'), ['abc123', 'free']);
  assert.deepEqual(ids('BRID cork'), ['abc123']);
  assert.deepEqual(ids('abc1'), ['abc123']);
  assert.deepEqual(ids('main street'), ['abc123']);
  assert.deepEqual(ids('orla@'), ['off']);
  assert.deepEqual(ids('nobody'), []);
  assert.deepEqual(ids('  '), []);
});

test('people with the applications they share', () => {
  const people = [{uid: 'off', fullName: 'Orla'}, {uid: 'new', fullName: 'Nora'}];
  const [orla, nora] = peopleSummary(people, [make('1'), approved, declined], BROKER);
  assert.equal(orla.applications.length, 3);
  assert.equal(orla.open, 1);
  assert.equal(orla.volume, 900000);
  assert.equal(orla.approvalRate, 0.5);
  assert.equal(nora.applications.length, 0);
  assert.equal(nora.approvalRate, null);
  assert.equal(peopleSummary([{uid: 'bro'}], [make('1')], OFFICER)[0].applications.length, 1);
});

test('monthly activity counts each event in its own month', () => {
  const funded = {...approved, status: 'Funded', funding: {amount: 300000, fundedAt: '2027-01-08T09:00:00Z'}, createdAt: '2026-12-20T09:00:00Z'};
  const months = monthlyActivity([funded, declined, make('old', {createdAt: '2026-01-05T09:00:00Z'})], 3, new Date(2027, 0, 10));
  assert.deepEqual(months.map(month => [month.received, month.approved, month.declined, month.fundedAmount]), [[0, 0, 0, 0], [1, 0, 0, 0], [1, 1, 1, 300000]]);
  assert.equal(months[0].title, 'November 2026');
  assert.equal(formatRate(approvalRate(months[2])), '50%');
  assert.equal(formatRate(approvalRate(months[0])), '—');
});

test('risk tiers include applications without an assessment', () => {
  assert.deepEqual(riskCounts([approved, declined, make('x')]).map(item => item.count), [1, 0, 1, 1]);
});

test('scenarios: presets, limits and basis points', () => {
  assert.equal(scenarioKey({rate: '2', price: '-20'}), 'recession');
  assert.equal(scenarioKey({rate: 1.5, price: -20}), 'custom');
  assert.deepEqual(scenarioRequest({rate: '1.25', price: '-10'}).body, {rateShockBps: 125, priceChangePercent: -10});
  assert.deepEqual(scenarioRequest({rate: 0, price: -20}).body, {rateShockBps: 0, priceChangePercent: -20});
  for (const form of [{rate: 0.5, price: 0}, {rate: 4, price: 0}, {rate: 2, price: 5}, {rate: 2, price: -61}, {rate: 0, price: 0}, {rate: '', price: -20}]) {
    assert.ok(scenarioRequest(form).error, JSON.stringify(form));
  }
  assert.equal(scenarioLabel({rateShockBps: 200, priceChangePercent: -20}), 'Rates +2 pts, home prices -20%');
  assert.equal(scenarioLabel({rateShockBps: 0, priceChangePercent: -20}), 'Rates unchanged, home prices -20%');
});

test('a scenario runs on every open application or only on the selected ones', () => {
  const scenario = {rate: 2, price: -20};
  assert.ok(!('loanApplicationIds' in scenarioRequest(scenario).body));
  assert.deepEqual(scenarioRequest({...scenario, selected: ['a', 'b']}).body.loanApplicationIds, ['a', 'b']);
  assert.ok(scenarioRequest({...scenario, selected: []}).error);
  assert.ok(scenarioRequest({...scenario, selected: Array.from({length: 301}, (_, index) => `${index}`)}).error);
  assert.ok(scenarioRequest({rate: 9, price: -20, selected: ['a']}).error);
});

test('a valuation request has numbers and leaves out what is unknown', () => {
  const form = {county: 'Cork', propertyType: 'Semi-D', floorArea: '110', bedrooms: '3', bathrooms: '2', ber: 'B2', askingPrice: '€350,000'};
  assert.deepEqual(valuationRequest(form).body,
    {county: 'Cork', floorAreaM2: 110, bedrooms: 3, bathrooms: 2, propertyType: 'Semi-D', ber: 'B2', askingPrice: 350000});
  const {body} = valuationRequest({...form, bathrooms: '0', ber: '', askingPrice: ' '});
  assert.deepEqual(body, {county: 'Cork', floorAreaM2: 110, bedrooms: 3, bathrooms: 0, propertyType: 'Semi-D'});
  for (const wrong of [{county: ''}, {propertyType: ''}, {floorArea: ''}, {floorArea: '19'}, {floorArea: '601'}, {bedrooms: '0'}, {bedrooms: '2.5'},
    {bedrooms: '11'}, {bathrooms: ''}, {bathrooms: '11'}, {askingPrice: '0'}, {askingPrice: '-5'}, {askingPrice: 'about 300k'}]) {
    assert.ok(valuationRequest({...form, ...wrong}).error, JSON.stringify(wrong));
  }
});

test('an asking price gets the same verdict as in the mobile app', () => {
  assert.equal(priceVerdict({gapPercent: 12, overvalued: true}), 'Looks overpriced');
  assert.equal(priceVerdict({gapPercent: 8, overvalued: false}), 'Fairly priced');
  assert.equal(priceVerdict({gapPercent: -5, overvalued: false}), 'Fairly priced');
  assert.equal(priceVerdict({gapPercent: -6, overvalued: false}), 'Good value');
  assert.deepEqual([12.3, -5.9, 0].map(gapLabel), ['12.3% above the estimate', '5.9% below the estimate', 'the same as the estimate']);
});

test('the application summary has the decision, the payout and the names', () => {
  const text = applicationSummary({...approved, funding: {amount: 300000, reference: 'SEPA-1', fundedAt: '2027-01-08T09:00:00Z'}}, {names: {off: 'Orla Officer'}});
  for (const part of ['Borrower: Bríd Borrower', 'Underwriter: Orla Officer', 'Broker: Assigned', 'Loan-to-value: 86%', 'Decision: Approved', 'Condition: Payslip', 'reference SEPA-1']) assert.ok(text.includes(part), part);
  assert.ok(!applicationSummary(make('x')).includes('Decision:'));
});

test('document details', () => {
  assert.equal(documentCategory('bank_statement'), 'Bank statement');
  assert.equal(documentCategory('tax_form'), 'Tax form');
  assert.equal(documentCategory(null), 'Other');
  assert.deepEqual([null, 500, 2048, 3 * 1024 * 1024].map(fileSize), ['Unknown size', '500 B', '2 KB', '3.0 MB']);
});
