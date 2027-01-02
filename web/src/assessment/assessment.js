// Rules and formatting for the lending flow (claim -> run assessment -> audit -> decision -> audit pack).
// Plain functions with no React or network code, so they can be tested with `node --test`.

export const OPEN_STATUSES = ['Applied', 'AI Deliberated'];
const BROKER_ROLE = 'mortgage_broker';

export const isOpen = application => OPEN_STATUSES.includes(application?.status);

// AL-Core lets any broker claim an open application nobody has claimed yet.
export function canClaim(application, role) {
  return role === BROKER_ROLE && !application?.brokerId && isOpen(application);
}

// The claiming broker may return it to the pool, but not once an underwriter is assigned.
export function canRelease(application, uid) {
  return Boolean(uid) && application?.brokerId === uid && !application?.bankOfficerId && isOpen(application);
}

// The claiming broker chooses the underwriter (and may change them) until the decision is made.
export function canAssignUnderwriter(application, uid) {
  return Boolean(uid) && application?.brokerId === uid && isOpen(application);
}

// Until the decision is made, the broker or the underwriter may take the underwriter off the application.
export function canRemoveUnderwriter(application, uid) {
  return Boolean(uid && application?.bankOfficerId) && isOpen(application)
    && (application.brokerId === uid || application.bankOfficerId === uid);
}

// "Orla Officer", or the email address of an underwriter without a name.
export const underwriterName = underwriter => underwriter?.fullName?.trim() || underwriter?.email || 'Underwriter';

// Only the assigned broker or underwriter may start the AI committee, while the application is open.
export function canRunAssessment(application, uid) {
  return Boolean(uid) && (application?.brokerId === uid || application?.bankOfficerId === uid) && isOpen(application);
}

export const isRunning = assessment => assessment?.status === 'queued' || assessment?.status === 'running';

// The assigned underwriter decides once the AI committee has deliberated (AL-Core enforces the same).
export function canDecide(application, uid) {
  return Boolean(uid) && application?.bankOfficerId === uid && application?.status === 'AI Deliberated' && !application?.decision;
}

// Why the decision form is not shown, or '' when it can be (or the decision is already made).
export function decisionBlocker(application, uid) {
  if (application?.decision) return '';
  if (!isOpen(application)) return 'This application is closed, so no decision can be made.';
  if (!application?.bankOfficerId) return 'No underwriter is assigned yet. The broker assigns one first.';
  if (application.bankOfficerId !== uid) return 'Only the underwriter assigned to this application can make the decision.';
  if (application.status !== 'AI Deliberated') return 'The AI committee has to assess the application first.';
  return '';
}

// After the decision is on the blockchain, the underwriter records that the bank paid out the loan.
export function canFund(application, uid) {
  return Boolean(uid) && application?.bankOfficerId === uid && application?.status === 'Underwriter Approved';
}

export function fundingErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 403: return 'Only the underwriter assigned to this application can mark it as funded.';
    case 404: return 'This application was not found, or you no longer have access to it.';
    case 409: return typeof error.detail === 'string' ? `${error.detail}.` : 'This loan cannot be funded yet.';
    case 422: return 'The transfer reference can have up to 140 characters.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    case 502: return 'The blockchain transaction failed, so the loan is not marked as funded. Please try again.';
    case 503: return 'The blockchain is not available right now, so the loan is not marked as funded. Please try again.';
    default: return 'The loan could not be marked as funded. Please try again.';
  }
}

// A starting point for the underwriter's form: the AI's verdict, or the risk tier when the models
// gave no verdict ("Unavailable" / "Error"). `basis` says which one was used.
export function suggestedDecision(verdict, riskTier) {
  if (verdict?.decision === 'Decline') return {outcome: 'Declined', conditions: [], basis: 'verdict'};
  if (verdict?.decision === 'Approve' || verdict?.decision === 'Conditionally Approve') {
    return {outcome: 'Approved', conditions: [...(verdict.conditions || [])], basis: 'verdict'};
  }
  if (riskTier) return {outcome: riskTier === 'High' ? 'Declined' : 'Approved', conditions: [], basis: 'risk'};
  return {outcome: 'Approved', conditions: [], basis: 'none'};
}

// The underwriter's conditions, one per line in the form; AL-Core accepts up to 20.
export const MAX_CONDITIONS = 20;
export function conditionList(text) {
  return String(text || '').split('\n').map(line => line.trim()).filter(Boolean).slice(0, MAX_CONDITIONS);
}

export function decisionErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 403: return 'Only the underwriter assigned to this application can make the decision.';
    case 404: return 'This application was not found, or you no longer have access to it.';
    case 409: return 'This application is no longer waiting for a decision. Reload it to see its current status.';
    case 422: return 'Check the reason (up to 1000 characters) and the conditions (up to 20), then try again.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    default: return 'The decision could not be recorded. Please try again.';
  }
}

// The audit pack (PDF or CSV) is for the assigned underwriter, once the application is decided.
// Why it cannot be downloaded, or '' when it can.
export function auditPackBlocker(application, uid) {
  if (!application?.decision) return 'Available once the underwriter has approved or declined the application.';
  if (!uid || application.bankOfficerId !== uid) return 'Only the underwriter assigned to this application can download it.';
  return '';
}

// The name AL-Core gives the file (its Content-Disposition header is not readable from another origin).
export const auditPackFileName = (applicationId, format) => `audit-pack-${applicationId}.${format}`;

export function auditPackErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 403: return 'Only the underwriter assigned to this application can download the audit pack.';
    case 404: return 'This application was not found, or you no longer have access to it.';
    case 409: return 'The audit pack is available once the decision has been made.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    default: return 'The audit pack could not be downloaded. Please try again.';
  }
}

// Pill colour for an AI decision ("low" is green, "medium" amber, "high" red).
export function decisionTone(decision) {
  switch (decision) {
    case 'Approve': return 'low';
    case 'Conditionally Approve': return 'medium';
    case 'Decline': return 'high';
    default: return 'neutral';
  }
}

// Votes per decision, e.g. {Approve: 2, Decline: 1}; a model that gave no answer counts as "Unavailable".
export function tallyVotes(votes = []) {
  const tally = {};
  for (const vote of votes) {
    const decision = vote.decision || 'Unavailable';
    tally[decision] = (tally[decision] || 0) + 1;
  }
  return tally;
}

const AGENT_LABELS = {
  auto_decline: 'Automatic decline',
  affordability: 'Affordability agent',
  valuation: 'Valuation agent',
  market: 'Market agent',
  risk: 'Risk agent',
  strategist: 'Strategist',
};
export function agentLabel(agent) {
  if (AGENT_LABELS[agent]) return AGENT_LABELS[agent];
  const words = String(agent || 'unknown').replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The committee's language models, e.g. "groq" -> "Groq", "ollama" -> "Ollama (local)".
const PROVIDER_LABELS = {groq: 'Groq', gemini: 'Gemini', ollama: 'Ollama (local)'};
export function providerLabel(provider) {
  const key = String(provider || '').toLowerCase();
  return PROVIDER_LABELS[key] || agentLabel(provider);
}

const euro = value => new Intl.NumberFormat('en-IE', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0}).format(value);
const known = value => value !== undefined && value !== null;
const signed = value => `${value > 0 ? '+' : ''}${value}%`;
// [label, value] pairs for a figure that is present; missing figures are left out.
const rows = pairs => pairs.filter(([, value, present]) => present).map(([label, value]) => [label, value()]);

// The AI engine's figures keep its own snake_case keys (AL-Core passes them through unchanged).
export function affordabilityRows(a) {
  if (!a) return [];
  return rows([
    ['Monthly repayment', () => euro(a.monthly_repayment), known(a.monthly_repayment)],
    ['Stressed repayment', () => euro(a.stressed_repayment), known(a.stressed_repayment)],
    ['Debt-to-income', () => `${a.dti_percent}%`, known(a.dti_percent)],
    ['Loan-to-income', () => `${a.lti_multiple}×`, known(a.lti_multiple)],
    ['Disposable income (yearly)', () => euro(a.disposable_annual), known(a.disposable_annual)],
  ]);
}

export function collateralRows(c) {
  if (!c) return [];
  return rows([
    ['Model valuation', () => euro(c.estimate), known(c.estimate)],
    ['Asking price', () => euro(c.asking_price), known(c.asking_price)],
    ['Price vs valuation', () => signed(c.gap_percent), known(c.gap_percent)],
    ['Overvalued', () => (c.overvalued ? 'Yes' : 'No'), known(c.overvalued)],
    ['LTV', () => `${c.ltv_percent}%${c.ltv_basis ? ` (on ${c.ltv_basis})` : ''}`, known(c.ltv_percent)],
  ]);
}

export function riskRows(r) {
  if (!r) return [];
  return rows([
    ['Risk tier', () => r.tier, known(r.tier)],
    ['Risk score', () => `${r.score} / 100`, known(r.score)],
    ['Approval chance', () => `${r.approval_chance_percent}%`, known(r.approval_chance_percent)],
  ]);
}

// One line per risk factor, e.g. {label: 'Debt-to-income', value: '31.2%', points: '12 / 25'}.
const number = value => (typeof value === 'number' ? value.toLocaleString('en-IE', {maximumFractionDigits: 2}) : value);
export function riskFactors(r) {
  return (r?.factors || []).map(f => ({
    label: f.label || agentLabel(f.factor),
    value: f.unit === '%' ? `${number(f.value)}%` : `${number(f.value)}${f.unit ? ` ${f.unit}` : ''}`,
    points: `${number(f.points)} / ${number(f.max_points)}`,
  }));
}

// Every lending limit the run found broken, without duplicates.
export function breachedLimits(assessment) {
  const all = [
    ...(assessment?.affordability?.breaches || []),
    ...(assessment?.collateral?.breaches || []),
    ...(assessment?.risk?.hard_breaches || []),
  ];
  return [...new Set(all)];
}
