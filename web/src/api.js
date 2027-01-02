// AL-Core REST client. Every request carries the signed-in user's Firebase ID token;
// AL-Core verifies it and answers from Firestore. The token is never stored by us.
import {getCurrentIdToken} from './authAPI.js';
import {MESSAGE_PAGE_SIZE} from './messages/messages.js';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' ? detail : `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

// Sends a request with the user's ID token. Throws ApiError when AL-Core is unreachable or
// answers with an error (its `detail` becomes the message); otherwise returns the response.
async function authorizedFetch(path, {method = 'GET', body, forceRefresh = false} = {}) {
  const token = await getCurrentIdToken(forceRefresh);
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && {'Content-Type': 'application/json'}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'AL-Core is unreachable. Is the API running?');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(response.status, data?.detail);
  }
  return response;
}

export async function apiRequest(path, options) {
  const response = await authorizedFetch(path, options);
  return response.status === 204 ? null : await response.json().catch(() => null);
}

// GET /api/v1/users/me: profile record (Firestore) + account data (token)
export function getMyProfile() {
  return apiRequest('/api/v1/users/me');
}

// GET /api/v1/loan-applications: the caller's applications, newest first, paginated.
// AL-Core limits the list by role: a broker sees applications they claimed (or, with
// unclaimedOnly, the shared pool nobody has claimed yet); an underwriter sees the ones
// assigned to them. Filters left empty are not sent.
export function listLoanApplications({page = 1, pageSize = 15, unclaimedOnly = false, status, riskTier, ltvGroup} = {}) {
  const params = new URLSearchParams({page: String(page), pageSize: String(pageSize)});
  if (unclaimedOnly) params.set('unclaimedOnly', 'true');
  if (status) params.set('status', status);
  if (riskTier) params.set('riskTier', riskTier);
  if (ltvGroup) params.set('ltvGroup', ltvGroup);
  return apiRequest(`/api/v1/loan-applications?${params}`);
}

// Every application that matches the filters, newest first (or the newest `maxPages` x 100).
export async function listAllLoanApplications({maxPages = Infinity, ...filters} = {}) {
  const pageSize = 100; // AL-Core's maximum
  const first = await listLoanApplications({...filters, page: 1, pageSize});
  const pages = Math.min(first.totalPages, maxPages);
  const rest = await Promise.all(Array.from({length: Math.max(0, pages - 1)},
    (_, index) => listLoanApplications({...filters, page: index + 2, pageSize})));
  return {items: [first, ...rest].flatMap(page => page.items), total: first.total};
}

// GET /api/v1/loan-applications/{id}: one application. AL-Core answers 404 when it does not
// exist and 403 when the caller may not see it (brokers may see unclaimed ones).
export function getLoanApplication(id) {
  return apiRequest(`/api/v1/loan-applications/${encodeURIComponent(id)}`);
}

const applicationPath = id => `/api/v1/loan-applications/${encodeURIComponent(id)}`;

// PUT / DELETE .../broker: a broker claims an unclaimed application, or returns it to the
// unclaimed pool (not allowed once an underwriter is assigned). Both answer with the application.
export function claimLoanApplication(id) {
  return apiRequest(`${applicationPath(id)}/broker`, {method: 'PUT'});
}
export function releaseLoanApplication(id) {
  return apiRequest(`${applicationPath(id)}/broker`, {method: 'DELETE'});
}

// GET /api/v1/users/bank-officers: the underwriters a broker can choose from, sorted by name
// ({uid, fullName, email}). PUT .../bank-officer assigns one; sending another one replaces them.
export function listUnderwriters() {
  return apiRequest('/api/v1/users/bank-officers');
}
// GET /api/v1/users/brokers: the brokers, for an underwriter ({uid, fullName, email, phone}).
export function listBrokers() {
  return apiRequest('/api/v1/users/brokers');
}
export function assignUnderwriter(id, bankOfficerId) {
  return apiRequest(`${applicationPath(id)}/bank-officer`, {method: 'PUT', body: {bankOfficerId}});
}
// DELETE .../bank-officer: the broker or the underwriter takes the underwriter off the application.
// An underwriter who does this can no longer open it.
export function removeUnderwriter(id) {
  return apiRequest(`${applicationPath(id)}/bank-officer`, {method: 'DELETE'});
}

// POST .../assessments: starts an AI committee run (assigned broker or underwriter only) and
// answers at once with status "queued"; if a run is already in progress, that run is returned.
export function requestAssessment(id) {
  return apiRequest(`${applicationPath(id)}/assessments`, {method: 'POST'});
}
// GET .../assessments/latest: the latest run. While it is queued or running, each call makes
// AL-Core check the AI engine once, so the page polls it. 404 means it was never assessed.
export function getLatestAssessment(id) {
  return apiRequest(`${applicationPath(id)}/assessments/latest`);
}

// POST .../decision: the assigned underwriter approves or declines an "AI Deliberated" application.
// outcome is "Approved" or "Declined"; a reason is required, conditions (for an approval) are optional.
// Answers with the application, now "Underwriter Approved" or "Closed".
export function makeDecision(id, {outcome, reason, conditions = []}) {
  return apiRequest(`${applicationPath(id)}/decision`, {method: 'POST', body: {outcome, reason, conditions}});
}

// GET .../audit-pack: the decided application's audit pack as a PDF or CSV file (assigned underwriter
// only; 409 before the decision). The file itself carries the record's SHA-256 fingerprint.
export async function downloadAuditPack(id, format = 'pdf') {
  const response = await authorizedFetch(`${applicationPath(id)}/audit-pack?format=${encodeURIComponent(format)}`);
  return response.blob();
}

// POST .../settlement: the assigned underwriter sends the decision to the blockchain (an
// AuditRegistry record and, for an approval, a LoanNote token). Safe to repeat. Answers with the
// application, whose `chain` now points at the transactions.
export function settleLoanApplication(id) {
  return apiRequest(`${applicationPath(id)}/settlement`, {method: 'POST'});
}
// POST .../funding: the assigned underwriter records that the bank paid out the loan; the application
// becomes "Funded", on the blockchain too. Safe to repeat. `reference` (the bank's) is optional.
export function fundLoanApplication(id, reference) {
  return apiRequest(`${applicationPath(id)}/funding`, {method: 'POST', body: reference ? {reference} : {}});
}
// GET .../settlement/verification: AL-Core re-hashes the record and asks AuditRegistry whether
// it still matches. Anyone who may see the application.
export function getSettlementVerification(id) {
  return apiRequest(`${applicationPath(id)}/settlement/verification`);
}

// Stress tests over the caller's applications that are not closed, or only over `loanApplicationIds`.
// AL-Core saves every run; the list has the totals, a single run also has the result for each application.
export function runStressTest({rateShockBps, priceChangePercent, loanApplicationIds}) {
  return apiRequest('/api/v1/stress-tests', {method: 'POST', body: {rateShockBps, priceChangePercent, loanApplicationIds}});
}
export function listStressTests() {
  return apiRequest('/api/v1/stress-tests?limit=10');
}
export function getStressTest(id) {
  return apiRequest(`/api/v1/stress-tests/${encodeURIComponent(id)}`);
}

// POST /api/v1/valuations: what the AI valuation model expects a property to sell for. With an `askingPrice`
// the answer also says how far that price is from the estimate. Nothing is saved.
export function requestValuation(property) {
  return apiRequest('/api/v1/valuations', {method: 'POST', body: property});
}

// Conversations (ALG4-105). A borrower starts one from AL Mobile with their broker or underwriter;
// the broker and the underwriter of an application also message each other (kind "staff", which
// the borrower is not part of). Reading a conversation's messages marks it read.
export const MAX_MESSAGE_LENGTH = 2000;
const conversationPath = id => `/api/v1/conversations/${encodeURIComponent(id)}`;
export function listConversations() {
  return apiRequest('/api/v1/conversations?limit=100');
}
// POST /api/v1/conversations as the application's broker or underwriter: opens (or returns) their
// conversation with the other one. 409 until both are assigned.
export function openStaffConversation(applicationId) {
  return apiRequest('/api/v1/conversations', {method: 'POST', body: {loanApplicationId: applicationId}});
}
// GET .../messages: the latest messages, oldest first, or the ones up to and including the time `before`.
// That time can contain a "+", so it has to be encoded.
export function listMessages(conversationId, before) {
  const params = new URLSearchParams({limit: String(MESSAGE_PAGE_SIZE), ...(before && {before})});
  return apiRequest(`${conversationPath(conversationId)}/messages?${params}`);
}
export function sendMessage(conversationId, text) {
  return apiRequest(`${conversationPath(conversationId)}/messages`, {method: 'POST', body: {text}});
}

// Errors from claim, release, assigning or removing an underwriter, starting an assessment, and opening or sending a message.
export function actionErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 403: return 'Only the broker or underwriter assigned to this application can do this.';
    case 404: return 'This application was not found, or you no longer have access to it.';
    case 409: return 'This application changed in the meantime (for example, another broker claimed it). Reload it and try again.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    case 503: return 'The AI engine is not available right now. Please try again in a minute.';
    default: return 'That did not work. Please try again.';
  }
}

export const RISK_TIERS = ['Low', 'Medium', 'High'];
export const LTV_GROUPS = {
  up_to_60: 'Up to 60%',
  from_60_to_80: '60–80%',
  from_80_to_90: '80–90%',
  over_90: 'Over 90%',
};

export function loanErrorMessage(error, fallback = 'Loan applications could not be loaded. Please try again.') {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 403: return 'Your account does not have access to loan applications.';
    case 404: return 'This application was not found, or you no longer have access to it.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    default: return fallback;
  }
}

// Opening one application: a removed underwriter gets 403, for example from a link in an old conversation.
export const applicationErrorMessage = error => (error?.status === 403
  ? 'You do not have access to this application. Only its broker and its underwriter can open it.'
  : loanErrorMessage(error, 'The application could not be loaded. Please try again.'));

export const ROLE_LABELS = {
  retail_borrower: 'Borrower',
  mortgage_broker: 'Mortgage Broker',
  underwriting_bank_officer: 'Underwriter',
};

export function roleLabel(role) {
  return ROLE_LABELS[role] || 'No role assigned';
}

export function profileErrorMessage(error) {
  switch (error?.status) {
    case 0: return error.message;
    case 401: return 'Your session could not be verified. Please sign in again.';
    case 404: return 'No profile exists for this account yet. Contact your administrator.';
    case 429: return 'Too many requests. Please wait a moment and try again.';
    default: return 'Something went wrong. Please try again.';
  }
}
