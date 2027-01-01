// "Relevant content" on the Dashboard. The figures are the ones the AI engine applies
// (ai/app/agents/tools.py, ai/app/llm/consensus.py); change them together.
export const GUIDES = [
  {
    id: 'limits', tag: 'Guide', title: 'Lending limits the AI checks', summary: 'The hard limits that decline an application without a vote.', action: 'Read more',
    sections: [
      {title: 'Hard limits', points: [
        'Loan-to-income: up to 4 times gross yearly income for first-time buyers, 3.5 times for everyone else.',
        'Debt-to-income: up to 40% of gross income, with repayments calculated 2 percentage points above the current rate.',
        'Loan-to-value: up to 90%. The lower of the asking price and the model valuation counts.',
      ]},
      {title: 'When a limit is broken', points: [
        'The application is declined automatically and the AI models are not asked.',
        'The underwriter still makes the final decision and can see which limit was broken in the AI audit.',
      ]},
    ],
  },
  {
    id: 'checklist', tag: 'Process', title: 'From application to payout', summary: 'The steps of one application and who takes them.', action: 'View the steps',
    sections: [
      {title: 'Broker', points: ['Claim the application in the Loan Pipeline.', 'Assign an underwriter in the loan file.', 'Run the AI assessment.']},
      {title: 'Underwriter', points: [
        'Read the AI audit, then approve or decline with a reason.',
        'Send the decision to the blockchain.',
        'Mark the loan as funded once the bank has paid it out.',
        'Download the audit pack for the records.',
      ]},
    ],
  },
  {
    id: 'committee', tag: 'AI', title: 'How the AI committee votes', summary: 'Who is on the committee and how a verdict is reached.', action: 'See how it works',
    sections: [
      {title: 'The agents', points: [
        'Affordability, valuation and risk are calculated by fixed rules, so the same application always gives the same figures.',
        'The market agent adds European Central Bank interest rates.',
        'Several language models then vote on the result: approve, approve with conditions, or decline.',
      ]},
      {title: 'The verdict', points: [
        'The majority wins. A tie goes to the more careful verdict.',
        'A model that does not answer has no vote.',
        'The verdict is a recommendation. The underwriter decides.',
      ]},
    ],
  },
  {
    id: 'blockchain', tag: 'Blockchain', title: 'What goes on the blockchain', summary: 'What anyone can see there, and what never leaves AL-Core.', action: 'Read more',
    sections: [
      {title: 'On-chain', points: [
        'The SHA-256 fingerprint of the decision and of the payout.',
        'For an approved loan, a token with the amount, the interest rate and the term.',
        'People only as salted hashes, so nobody can look them up.',
      ]},
      {title: 'Never on-chain', points: ['Names, contact details, income, the address and the reasons for the decision.']},
    ],
  },
];
