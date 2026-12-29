// World metadata, module gates, skills and careers. Mission lists are imported by content/index.js.
export const WORLDS = [
  { id: 1, name: 'Crypto Foundations', blurb: 'What it is, how it is valued and why prices move.', requires: [], needs: '' },
  { id: 2, name: 'Wallets & Blockchain', blurb: 'Keys, transactions and reading the chain.', requires: ['w1-05'], needs: 'Complete World 1, level 5' },
  { id: 3, name: 'Spot Trading Academy', blurb: 'Orders, sizing, stops and discipline.', requires: ['w1-09'], needs: 'Beat the World 1 boss' },
  { id: 4, name: 'Futures & Risk', blurb: 'Leverage, margin and surviving both.', requires: ['w3-10'], needs: 'Beat the World 3 boss' },
  { id: 5, name: 'Portfolio & Investing', blurb: 'Allocation, DCA, staking and long horizons.', requires: ['w3-05'], needs: 'Complete World 3, level 5' },
  { id: 6, name: 'Market Analysis', blurb: 'Charts, tokenomics and evidence.', requires: ['w3-04'], needs: 'Complete World 3, level 4' },
  { id: 7, name: 'DeFi & Web3', blurb: 'Pools, loans, contracts and their failure modes.', requires: ['w2-09', 'w3-05', 'w8-04'], needs: 'Beat World 2, reach World 3 level 5 and World 8 level 4' },
  { id: 8, name: 'Security & Investigations', blurb: 'Scams, tracing and incident response.', requires: ['w2-03'], needs: 'Complete World 2, level 3' },
  { id: 9, name: 'Automation & Quant', blurb: 'Rules, backtests and honest evidence.', requires: ['w6-04', 'w3-10'], needs: 'Beat World 3 and complete World 6, level 4' },
  { id: 10, name: 'Professional Mastery', blurb: 'Capstones that certify what you can do.', requires: [], needs: 'Each capstone has its own requirements' },
];
export const SKILLS = {
  foundations: 'Crypto Foundations', wallets: 'Wallet Operations', onchain: 'Blockchain Investigation', spot: 'Spot Trading', execution: 'Order Execution', risk: 'Risk Management', futures: 'Futures & Leverage', portfolio: 'Portfolio Management', behaviour: 'Behavioural Discipline',
  ta: 'Technical Analysis', research: 'Project Research', defi: 'DeFi Fundamentals', contracts: 'Smart Contract Risk', security: 'Scam & Wallet Security', incident: 'Incident Response', strategy: 'Strategy & Backtesting',
};
/** Server-enforced gates for the open tools. Any listed mission passing unlocks the tool. */
export const GATES = {
  spot: { mission: 'w1-01', label: 'Complete "Your first $10,000" to trade on your main account' }, futures: { mission: 'w4-04', label: 'Complete "First futures position" (World 4) to use futures' },
  staking: { mission: 'w5-06', label: 'Complete "Yield has a source" (World 5) to stake' }, transfer: { mission: 'w2-04', label: 'Complete "Send your first transaction" (World 2) to use transfers' },
  automation: { mission: 'w9-03', label: 'Complete "Your first backtest" (World 9) to run paper automation' }, defi: { mission: 'w8-04', label: 'Complete "The airdrop that takes" (World 8) to open the DeFi Lab' },
};
export const CAREERS = [
  { id: 'trader', name: 'Crypto Trader', blurb: 'Executes and manages risk across spot and futures.', missions: ['w3-05', 'w3-08', 'w3-10', 'w4-05', 'w4-08', 'w4-10'], skills: { spot: 3, risk: 3, futures: 2, execution: 3 }, capstone: 'w10-01' },
  { id: 'portfolio', name: 'Crypto Portfolio Manager', blurb: 'Allocates, rebalances and reports within limits.', missions: ['w5-03', 'w5-05', 'w5-07', 'w5-09'], skills: { portfolio: 3, risk: 2, behaviour: 2 }, capstone: 'w10-02' },
  { id: 'analyst', name: 'Blockchain Analyst', blurb: 'Traces activity and separates fact from inference.', missions: ['w2-07', 'w2-09', 'w8-05', 'w8-07'], skills: { onchain: 3, research: 2 }, capstone: 'w10-03' },
  { id: 'developer', name: 'Blockchain Developer', blurb: 'Reads, reviews and hardens smart contracts.', missions: ['w7-03', 'w7-06', 'w7-07', 'w7-09'], skills: { contracts: 3, defi: 2 }, capstone: 'w10-04' },
  { id: 'security', name: 'Crypto Security Analyst', blurb: 'Recognises threats and runs incidents.', missions: ['w8-03', 'w8-04', 'w8-05', 'w8-08', 'w8-10'], skills: { security: 3, incident: 2, wallets: 2 }, capstone: 'w10-05' },
  { id: 'defi', name: 'DeFi Researcher', blurb: 'Rates protocols by evidence and control.', missions: ['w7-02', 'w7-04', 'w7-05', 'w7-08', 'w7-09'], skills: { defi: 3, contracts: 2, research: 2 }, capstone: 'w10-06' },
  { id: 'research', name: 'Market Research Analyst', blurb: 'Joins fundamentals, charts and sentiment.', missions: ['w6-02', 'w6-05', 'w6-06', 'w6-09'], skills: { research: 3, ta: 3 }, capstone: 'w10-07' },
];
/** Specialist security badges: practical assessments only, two stars or better. */
export const SPECIALISMS = [
  { id: 'scam-hunter', name: 'Scam Hunter', missions: ['w8-02', 'w8-03', 'w8-05', 'w8-09'] }, { id: 'wallet-specialist', name: 'Wallet Security Specialist', missions: ['w2-02', 'w2-08', 'w2-09', 'w8-04'] }, { id: 'investigator', name: 'Blockchain Investigator', missions: ['w2-07', 'w8-05', 'w8-07', 'w8-10'] },
  { id: 'contract-analyst', name: 'Smart Contract Risk Analyst', missions: ['w7-03', 'w7-06', 'w7-09'] }, { id: 'responder', name: 'Incident Response Trainee', missions: ['w8-07', 'w8-08', 'w8-10'] },
];
export const LEVEL_NAMES = ['', 'Exposure', 'Practised', 'Competent', 'Consistent'];
