// A made-up application for the Blockchain explorer page: the same shape AL-Core returns for
// GET /api/v1/loan-applications/{id}, so the explorer and the Loan File share one component.

const at = (iso) => new Date(iso).toISOString();

export const SAMPLE_APPLICATION = {
  loanApplicationId: 'demo-7f3c2a91',
  borrowerId: 'uid-borrower-demo',
  borrowerFullName: 'Bríd Borrower (demo)',
  brokerId: 'uid-broker-demo',
  bankOfficerId: 'uid-officer-demo',
  annualGrossIncome: 85000,
  annualDebtRepayments: 4000,
  deposit: 50000,
  loanAmount: 300000,
  termYears: 30,
  firstTimeBuyer: true,
  ltv: 0.8571,
  ltvGroup: 'from_80_to_90',
  propertySpec: {
    county: 'Cork',
    address: '12 Demo Terrace, Douglas',
    floorAreaM2: 110,
    bedrooms: 3,
    bathrooms: 2,
    propertyType: 'Semi-D',
    ber: 'B2',
    latitude: null,
    longitude: null,
    askingPrice: 350000,
  },
  status: 'Funded',
  statusHistory: [
    {status: 'Applied', changedById: 'uid-borrower-demo', changedAt: at('2026-11-02T09:14:00Z')},
    {status: 'AI Deliberated', changedById: 'system', changedAt: at('2026-11-02T09:16:41Z')},
    {status: 'Underwriter Approved', changedById: 'uid-officer-demo', changedAt: at('2026-11-05T14:30:12Z')},
    {status: 'Funded', changedById: 'system', changedAt: at('2026-11-19T11:02:55Z')},
  ],
  assessmentId: 'assessment-demo-1',
  riskTier: 'Medium',
  decision: {
    outcome: 'Approved',
    reason: 'Within LTI and stressed DTI limits; LTV 85.7% on the asking price.',
    conditions: ['Proof of deposit source', 'Final valuation report'],
    decidedBy: 'uid-officer-demo',
    decidedAt: at('2026-11-05T14:30:12Z'),
  },
  createdAt: at('2026-11-02T09:14:00Z'),
  updatedAt: at('2026-11-19T11:02:55Z'),
};

// What happens at each step of the explorer, in the app and on chain: short bullet points.
export const SAMPLE_STEPS = [
  {
    state: 'Applied',
    title: 'The borrower applies',
    app: ['Bríd applies in AL Mobile.', 'Full record stored in Firestore.'],
    chain: ['First block seals the record\'s SHA-256 fingerprint.', 'No names or income on-chain.'],
  },
  {
    state: 'AI Deliberated',
    title: 'The AI committee assesses it',
    app: ['AI checks affordability, value and ECB rates.', 'Medium risk, 80% approval chance.'],
    chain: ['New block carries the last block\'s hash.', 'Those hashes form the chain.'],
  },
  {
    state: 'Underwriter Approved',
    title: 'The underwriter decides',
    app: ['Approved with two conditions.', 'Saved with the application.'],
    chain: ['AL-Core writes the decision\'s SHA-256 to AuditRegistry.', 'The bank gets a LoanNote token with the amount, rate and term.', 'Anyone can prove it wasn\'t edited.'],
  },
  {
    state: 'Funded',
    title: 'The bank pays out',
    app: ['Funds released; mortgage starts.'],
    chain: ['LoanNote token: Funded.', 'Bank, broker and auditor share one tamper-proof record.'],
  },
];
