// What the Dashboard, the bell, the search, Analytics, Brokers and Documents show, worked out from the
// signed-in person's loan applications in AL-Core. Plain functions with no React or network code, so they
// can be tested with `node --test`.

import {isOpen} from '../assessment/assessment.js';

export const BROKER = 'mortgage_broker';
export const OFFICER = 'underwriting_bank_officer';

const DAY = 24 * 60 * 60 * 1000;
const UPDATE_DAYS = 14;

// "Bríd Borrower, Cork"
export const applicationLabel = application =>
  [application.borrowerFullName || 'Unknown borrower', application.propertySpec?.county].filter(Boolean).join(', ');

// --- status ------------------------------------------------------------------------------------

// AL-Core closes an application when it is declined and when the borrower withdraws it.
export const STATUS_GROUPS = [
  {key: 'applied', label: 'Applied', status: 'Applied'},
  {key: 'deliberated', label: 'AI deliberated', status: 'AI Deliberated'},
  {key: 'approved', label: 'Approved', status: 'Underwriter Approved'},
  {key: 'funded', label: 'Funded', status: 'Funded'},
  {key: 'declined', label: 'Declined', status: 'Closed'},
  {key: 'withdrawn', label: 'Withdrawn', status: 'Closed'},
];

export function statusGroup(application) {
  if (application.status === 'Closed') return application.decision?.outcome === 'Declined' ? 'declined' : 'withdrawn';
  return STATUS_GROUPS.find(group => group.status === application.status)?.key ?? 'applied';
}

export function statusCounts(applications) {
  return STATUS_GROUPS.map(group => ({...group, count: applications.filter(item => statusGroup(item) === group.key).length}));
}

// Average days from submission to the underwriter's decision; null when nothing is decided yet.
export function averageDecisionDays(applications) {
  const days = applications.filter(item => item.decision)
    .map(item => (Date.parse(item.decision.decidedAt) - Date.parse(item.createdAt)) / DAY);
  return days.length ? days.reduce((sum, value) => sum + value, 0) / days.length : null;
}

export function formatDays(days) {
  if (days == null) return '—';
  if (days < 1) return 'Under 1 day';
  const rounded = Math.round(days * 10) / 10;
  return `${rounded} day${rounded === 1 ? '' : 's'}`;
}

export const totalLoans = applications => applications.reduce((sum, item) => sum + (item.loanAmount || 0), 0);

// --- notifications -----------------------------------------------------------------------------

// The one thing this person has to do next on an application, or null while it waits for someone else.
export function nextStep(application, uid) {
  const open = isOpen(application);
  const notAssessed = application.status === 'Applied' && !application.assessmentId;
  if (application.brokerId === uid) {
    if (open && !application.bankOfficerId) return {title: 'Assign an underwriter', page: 'loan'};
    if (notAssessed) return {title: 'Run the AI assessment', page: 'loan'};
  }
  if (application.bankOfficerId === uid) {
    if (notAssessed) return {title: 'Run the AI assessment', page: 'loan'};
    if (application.status === 'AI Deliberated') return {title: 'Make the decision', page: 'decision'};
    if (application.status === 'Underwriter Approved') {
      return application.chain
        ? {title: 'Mark the loan as funded', page: 'decision'}
        : {title: 'Send the decision to the blockchain', page: 'decision'};
    }
  }
  return null;
}

// Newest first. `urgent` items need this person to do something; they light the bell.
export function notifications({applications = [], unclaimed = [], unclaimedTotal = unclaimed.length, conversations = [], uid, role, now = Date.now()}) {
  const todo = [];
  const updates = [];
  if (role === BROKER && unclaimedTotal > 0) {
    todo.push({
      id: 'unclaimed', tone: 'warn', urgent: true,
      title: `${unclaimedTotal} unclaimed application${unclaimedTotal === 1 ? '' : 's'}`,
      text: 'Claim one to start working on it.',
      at: unclaimed[0]?.createdAt, target: {page: 'pipeline', view: 'unclaimed'},
    });
  }
  for (const item of conversations.filter(conversation => conversation.unread)) {
    todo.push({
      id: `message-${item.id}`, tone: 'success', urgent: true,
      title: `New message from ${item.interlocutor?.fullName || 'your colleague'}`,
      text: item.lastMessagePreview || '', at: item.lastMessageAt, target: {page: 'messages', id: item.id},
    });
  }
  for (const item of applications) {
    const step = nextStep(item, uid);
    if (step) {
      todo.push({
        id: `step-${item.loanApplicationId}`, tone: 'danger', urgent: true, title: step.title,
        text: applicationLabel(item), at: item.updatedAt, target: {page: step.page, id: item.loanApplicationId},
      });
      continue;
    }
    // news for the other person on the application: the outcome, for two weeks
    const last = item.statusHistory?.at(-1);
    if (!last || last.changedById === uid || now - Date.parse(last.changedAt) > UPDATE_DAYS * DAY) continue;
    const group = statusGroup(item);
    if (!['approved', 'funded', 'declined', 'withdrawn'].includes(group)) continue;
    updates.push({
      id: `update-${item.loanApplicationId}`, tone: group === 'declined' || group === 'withdrawn' ? 'muted' : 'success', urgent: false,
      title: {approved: 'Loan approved', funded: 'Loan funded', declined: 'Loan declined', withdrawn: 'Application withdrawn'}[group],
      text: applicationLabel(item), at: last.changedAt, target: {page: 'loan', id: item.loanApplicationId},
    });
  }
  const newest = (a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0);
  return [...todo.sort(newest), ...updates.sort(newest)];
}

// "just now", "5 min ago", "3 h ago", "2 days ago"
export function timeAgo(iso, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (Number.isNaN(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

// --- search ------------------------------------------------------------------------------------

// "Bríd" is found by "brid": accents and case do not matter.
const plain = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function matches(query, fields) {
  const text = plain(fields.filter(Boolean).join(' '));
  return plain(query).split(/\s+/).filter(Boolean).every(word => text.includes(word));
}

export const matchesApplication = (application, query) => matches(query, [
  application.loanApplicationId, application.borrowerFullName, application.status,
  application.propertySpec?.county, application.propertySpec?.address, application.propertySpec?.propertyType,
]);

export const personName = person => person?.fullName?.trim() || person?.email || 'Unknown';

export function searchWorkspace({applications = [], unclaimed = [], people = []}, query, limit = 8) {
  if (!query.trim()) return [];
  const loans = [...applications, ...unclaimed].filter(item => matchesApplication(item, query))
    .map(item => ({kind: 'loan', id: item.loanApplicationId, title: applicationLabel(item), application: item}));
  const found = people.filter(person => matches(query, [person.fullName, person.email]))
    .map(person => ({kind: 'person', id: person.uid, title: personName(person), person}));
  return [...loans, ...found].slice(0, limit);
}

// --- people ------------------------------------------------------------------------------------

// Brokers for an underwriter and underwriters for a broker, with the applications they share.
export function peopleSummary(people, applications, role) {
  const key = role === BROKER ? 'bankOfficerId' : 'brokerId';
  return people.map(person => {
    const shared = applications.filter(item => item[key] === person.uid);
    const decided = shared.filter(item => item.decision);
    return {
      ...person,
      applications: shared,
      open: shared.filter(isOpen).length,
      volume: totalLoans(shared),
      approvalRate: decided.length ? decided.filter(item => item.decision.outcome === 'Approved').length / decided.length : null,
    };
  });
}

// --- analytics ---------------------------------------------------------------------------------

const monthKey = date => `${date.getFullYear()}-${date.getMonth()}`;

// The last `count` calendar months, oldest first. Each event is counted in the month it happened in.
export function monthlyActivity(applications, count, now = new Date()) {
  const months = Array.from({length: count}, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth() - (count - 1 - index), 1);
    return {
      key: monthKey(start),
      label: start.toLocaleDateString('en-IE', {month: 'short'}),
      title: start.toLocaleDateString('en-IE', {month: 'long', year: 'numeric'}),
      received: 0, approved: 0, declined: 0, funded: 0, fundedAmount: 0,
    };
  });
  const at = iso => iso && months.find(month => month.key === monthKey(new Date(iso)));
  for (const item of applications) {
    const received = at(item.createdAt);
    if (received) received.received += 1;
    const decided = at(item.decision?.decidedAt);
    if (decided) decided[item.decision.outcome === 'Approved' ? 'approved' : 'declined'] += 1;
    const funded = at(item.funding?.fundedAt);
    if (funded) {
      funded.funded += 1;
      funded.fundedAmount += item.funding.amount;
    }
  }
  return months;
}

export function approvalRate({approved, declined}) {
  return approved + declined ? approved / (approved + declined) : null;
}

export const formatRate = rate => (rate == null ? '—' : `${Math.round(rate * 100)}%`);

export function riskCounts(applications) {
  return ['Low', 'Medium', 'High', null].map(tier => ({
    tier, label: tier || 'Not assessed', count: applications.filter(item => (item.riskTier ?? null) === tier).length,
  }));
}

// --- documents ---------------------------------------------------------------------------------

const euro = value => new Intl.NumberFormat('en-IE', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0}).format(value);
const date = iso => new Date(iso).toLocaleString('en-IE', {day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});

// A plain text summary of one application, from what AL-Core returned.
export function applicationSummary(application, {names = {}, now = new Date()} = {}) {
  const property = application.propertySpec;
  const person = (uid, nobody) => (uid ? names[uid] || 'Assigned' : nobody);
  const lines = [
    'Application summary',
    `Application ${application.loanApplicationId}`,
    `Created ${date(now.toISOString())}`,
    '',
    `Status: ${application.status}`,
    `Risk tier: ${application.riskTier || 'Not assessed'}`,
    `Borrower: ${application.borrowerFullName || 'Unknown borrower'}`,
    `Broker: ${person(application.brokerId, 'Unclaimed')}`,
    `Underwriter: ${person(application.bankOfficerId, 'Not assigned')}`,
    '',
    `Loan amount: ${euro(application.loanAmount)}`,
    `Deposit: ${euro(application.deposit)}`,
    `Term: ${application.termYears} years`,
    `Loan-to-value: ${Math.round(application.ltv * 100)}%`,
    `Annual gross income: ${euro(application.annualGrossIncome)}`,
    `Annual debt repayments: ${euro(application.annualDebtRepayments)}`,
    `First-time buyer: ${application.firstTimeBuyer ? 'Yes' : 'No'}`,
    '',
    `Property: ${[property.propertyType, property.address, property.county].filter(Boolean).join(', ')}`,
    `Asking price: ${euro(property.askingPrice)}`,
    `Floor area: ${property.floorAreaM2} m², ${property.bedrooms} bedrooms, ${property.bathrooms} bathrooms`,
    '',
    'Status history:',
    ...application.statusHistory.map(change => `  ${date(change.changedAt)}  ${change.status}`),
  ];
  if (application.decision) {
    lines.push('', `Decision: ${application.decision.outcome}`, `Reason: ${application.decision.reason}`,
      ...application.decision.conditions.map(condition => `  Condition: ${condition}`));
  }
  if (application.funding) {
    lines.push('', `Funded: ${euro(application.funding.amount)} on ${date(application.funding.fundedAt)}`
      + (application.funding.reference ? ` (reference ${application.funding.reference})` : ''));
  }
  return `${lines.join('\n')}\n`;
}

const DOCUMENT_CATEGORIES = {payslip: 'Payslip', bank_statement: 'Bank statement', id_document: 'Identity document', property: 'Property'};
export const documentCategory = category => DOCUMENT_CATEGORIES[category]
  || (category ? category.replace(/_/g, ' ').replace(/^./, letter => letter.toUpperCase()) : 'Other');

export function fileSize(bytes) {
  if (bytes == null) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// --- stress testing (POST /api/v1/stress-tests) ------------------------------------------------

export const SCENARIOS = [
  {key: 'recession', label: 'Recession', rate: 2, price: -20},
  {key: 'severe', label: 'Severe recession', rate: 3, price: -40},
  {key: 'rates', label: 'Rate rise only', rate: 2, price: 0},
  {key: 'prices', label: 'House price fall only', rate: 0, price: -20},
];
export const CUSTOM_SCENARIO = 'custom';

export const scenarioKey = ({rate, price}) =>
  SCENARIOS.find(item => item.rate === Number(rate) && item.price === Number(price))?.key ?? CUSTOM_SCENARIO;

// The form works in percentage points, AL-Core in basis points. Same limits as AL-Core.
export function scenarioRequest({rate, price}) {
  const [points, percent] = [rate, price].map(value => (String(value).trim() === '' ? NaN : Number(value)));
  if (!Number.isFinite(points) || (points !== 0 && (points < 1 || points > 3))) {
    return {error: 'The interest rate change must be 0, or between 1 and 3 percentage points.'};
  }
  if (!Number.isFinite(percent) || percent < -60 || percent > 0) {
    return {error: 'The home price change must be between -60% and 0%.'};
  }
  if (points === 0 && percent === 0) return {error: 'Change the interest rate, the home prices, or both.'};
  return {body: {rateShockBps: Math.round(points * 100), priceChangePercent: percent}};
}

export const scenarioLabel = ({rateShockBps, priceChangePercent}) => [
  rateShockBps ? `Rates +${rateShockBps / 100} pts` : 'Rates unchanged',
  priceChangePercent ? `home prices ${priceChangePercent}%` : 'home prices unchanged',
].join(', ');

export function stressErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 404: case 409: case 422: return 'There are no applications to test yet. Claimed or assigned applications that are not closed are included.';
    case 429: return 'Too many simulations. Please wait a minute and try again.';
    default: return 'The simulation did not run. Please try again.';
  }
}
