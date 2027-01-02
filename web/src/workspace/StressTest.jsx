// Macro Stress-Testing Simulator: runs a scenario over the person's applications in AL-Core
// (POST /api/v1/stress-tests) and shows who could no longer repay or would owe more than the home is worth.
import React, {useEffect, useRef, useState} from 'react';
import {Clock3, FileText, Gauge, Home, LineChart, Play, ShieldCheck, TrendingUp, WalletCards} from 'lucide-react';
import {getStressTest, listStressTests, runStressTest} from '../api.js';
import {Card, Hero, MetricCard, euro, formatDateTime} from '../ui.jsx';
import {CUSTOM_SCENARIO, SCENARIOS, scenarioKey, scenarioLabel, scenarioRequest, stressErrorMessage} from './workspace.js';

const MEASURES = {
  dti: {label: 'Debt-to-income', base: 'baseDtiPercent', stressed: 'stressedDtiPercent', limitLabel: limit => `Limit ${limit}%`},
  ltv: {label: 'Loan-to-value', base: 'baseLtvPercent', stressed: 'stressedLtvPercent', limitLabel: () => 'Loan equals the home’s value'},
};
const CHART_ROWS = 12;
const share = (count, total) => (total ? `${Math.round(count / total * 100)}% of the portfolio` : 'No applications');

function StressChart({run}) {
  const [measure, setMeasure] = useState('dti');
  const {base, stressed, label, limitLabel} = MEASURES[measure];
  const limit = measure === 'dti' ? run.dtiLimitPercent : 100;
  const rows = [...run.results].sort((a, b) => b[stressed] - a[stressed]).slice(0, CHART_ROWS);
  const max = Math.max(limit * 1.15, ...rows.map(row => Math.max(row[base], row[stressed])));
  return <>
    <div className="sample-period stress-measure">
      <div className="chart-legend"><span><i className="legend green"/>Today</span><span><i className="legend sage"/>Under stress</span><span><i className="legend limit"/>{limitLabel(limit)}</span></div>
      <div className="sample-segments" role="group" aria-label="Measure">{Object.entries(MEASURES).map(([key, item]) => <button key={key} aria-pressed={measure === key} onClick={() => setMeasure(key)}>{item.label}</button>)}</div>
    </div>
    <ul className="stress-chart" aria-label={`${label} today and under stress`} style={{'--limit': `${limit / max * 100}%`}}>
      {rows.map(row => <li key={row.loanApplicationId} title={`${row.borrowerFullName || 'Unknown borrower'}: ${label} ${row[base]}% today, ${row[stressed]}% under stress`}>
        <span>{row.borrowerFullName || 'Unknown borrower'}<small>{row.loanApplicationId.slice(0, 8)}</small></span>
        <div className="stress-bars"><div className="stress-bar base" style={{width: `${row[base] / max * 100}%`}}/><div className="stress-bar stressed" style={{width: `${row[stressed] / max * 100}%`}}/></div>
        <strong>{row[stressed]}%</strong></li>)}
    </ul>
    {run.results.length > CHART_ROWS && <p className="sample-muted">The {CHART_ROWS} most affected of {run.results.length} applications. All of them are in the table below.</p>}
  </>;
}

function Result({run, onOpen}) {
  const {summary, results} = run;
  const total = summary.applicationsTested;
  const affected = results.filter(row => !row.affordable || row.negativeEquity).length;
  return <>
    <div className="four-col-grid sample-metrics stress-metrics">
      <MetricCard icon={ShieldCheck} label="Can no longer repay" value={summary.notAffordableCount} delta={share(summary.notAffordableCount, total)}/>
      <MetricCard icon={Home} label="Negative equity" value={summary.negativeEquityCount} delta={share(summary.negativeEquityCount, total)}/>
      <MetricCard icon={WalletCards} label="Loans at risk" value={euro(summary.exposureAtRisk)} delta={`${affected} of ${total} application${total === 1 ? '' : 's'}`}/>
      <MetricCard icon={TrendingUp} label="Extra repayments" value={euro(results.reduce((sum, row) => sum + row.stressedRepayment - row.baseRepayment, 0))} delta="Per month, all borrowers together"/>
    </div>
    <Card title="Portfolio Performance Under Stress Scenario" icon={LineChart}>
      <p className="sample-muted">{scenarioLabel(run)}. Calculated from a {run.baseRatePercent}% interest rate on {formatDateTime(run.createdAt)}.</p>
      <StressChart run={run}/>
    </Card>
    <Card title="Affected applications" icon={FileText}><div className="table-wrap"><table><thead><tr><th>Application</th><th>Borrower</th><th>Loan amount</th><th>Repayment per month</th><th>Debt-to-income</th><th>Loan-to-value</th><th>Result</th></tr></thead><tbody>
      {[...results].sort((a, b) => (a.affordable - b.affordable) || (b.negativeEquity - a.negativeEquity) || b.stressedDtiPercent - a.stressedDtiPercent).map(row => <tr key={row.loanApplicationId}>
        <td><button className="text-link" onClick={() => onOpen({page: 'loan', id: row.loanApplicationId})}>{row.loanApplicationId.slice(0, 8)}</button></td>
        <td>{row.borrowerFullName || 'Unknown borrower'}</td><td>{euro(row.loanAmount)}</td>
        <td>{euro(row.baseRepayment)} → {euro(row.stressedRepayment)}</td><td>{row.baseDtiPercent}% → {row.stressedDtiPercent}%</td><td>{row.baseLtvPercent}% → {row.stressedLtvPercent}%</td>
        <td className="stress-result">{!row.affordable && <span className="pill high">Cannot repay</span>}{row.negativeEquity && <span className="pill medium">Negative equity</span>}{row.affordable && !row.negativeEquity && <span className="pill low">Holds</span>}</td></tr>)}
    </tbody></table></div></Card>
  </>;
}

export function StressTest({onOpen}) {
  const [form, setForm] = useState({rate: SCENARIOS[0].rate, price: SCENARIOS[0].price});
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [run, setRun] = useState(null);
  const [history, setHistory] = useState([]);
  const mounted = useRef(true);
  const loadHistory = () => listStressTests().then(items => { if (mounted.current) setHistory(items || []); }).catch(() => {});
  useEffect(() => { mounted.current = true; loadHistory(); return () => { mounted.current = false; }; }, []);

  async function load(kind, request) {
    setPending(kind); setError('');
    try {
      const result = await request();
      if (mounted.current) setRun(result);
    } catch (failure) {
      if (mounted.current) setError(stressErrorMessage(failure));
    } finally {
      if (mounted.current) setPending('');
    }
  }
  async function simulate(event) {
    event.preventDefault();
    const {body, error: problem} = scenarioRequest(form);
    if (problem) { setError(problem); return; }
    await load('run', () => runStressTest(body));
    loadHistory();
  }
  const key = scenarioKey(form);
  return <>
    <Hero eyebrow="Stress testing" title="Macro Stress-Testing Simulator" subtitle="See what higher interest rates and falling home prices would do to your applications." compact/>
    <Card title="Scenario Controls" icon={Gauge}>
      <form className="control-grid" onSubmit={simulate} noValidate>
        <label>Economic scenario<select value={key} onChange={event => { const next = SCENARIOS.find(item => item.key === event.target.value); if (next) setForm({rate: next.rate, price: next.price}); }}>
          {SCENARIOS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}{key === CUSTOM_SCENARIO && <option value={CUSTOM_SCENARIO}>Custom</option>}</select></label>
        <label>Interest rate change (percentage points)<input type="number" min="0" max="3" step="0.25" value={form.rate} onChange={event => setForm({...form, rate: event.target.value})}/></label>
        <label>Home price change (%)<input type="number" min="-60" max="0" step="5" value={form.price} onChange={event => setForm({...form, price: event.target.value})}/></label>
        <button type="submit" className="primary" disabled={Boolean(pending)}><Play size={17}/>{pending === 'run' ? 'Running...' : 'Run simulation'}</button>
      </form>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </Card>
    <div role="status" aria-live="polite" className="visually-hidden">{run ? `Simulation ready: ${run.summary.notAffordableCount} can no longer repay, ${run.summary.negativeEquityCount} in negative equity.` : ''}</div>
    {run ? <Result run={run} onOpen={onOpen}/> : <Card><p className="sample-muted">Choose a scenario and run the simulation. It tests every application of yours that is not closed.</p></Card>}
    {history.length > 0 && <Card title="Previous simulations" icon={Clock3}><ul className="stress-history">{history.map(item => <li key={item.stressTestId}>
      <button aria-current={run?.stressTestId === item.stressTestId} disabled={Boolean(pending)} onClick={() => load(item.stressTestId, () => getStressTest(item.stressTestId))}>
        <strong>{scenarioLabel(item)}</strong><span>{item.summary.notAffordableCount} cannot repay · {item.summary.negativeEquityCount} in negative equity · {euro(item.summary.exposureAtRisk)} at risk</span>
        <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time></button></li>)}</ul></Card>}
  </>;
}
