// Dashboard, Brokers / Underwriters, Analytics, Documents and the guides, all on data from AL-Core.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft, BarChart3, Bell, ChevronRight, CircleCheckBig, Clock3, Download, FileText, LineChart, Search,
  ShieldCheck, Users, WalletCards, X,
} from 'lucide-react';
import {downloadAuditPack} from '../api.js';
import {auditPackBlocker, auditPackErrorMessage, auditPackFileName} from '../assessment/assessment.js';
import {Card, Hero, KeyValueGrid, MetricCard, euro, formatDate, riskPillClass, saveFile} from '../ui.jsx';
import {GUIDES} from './guides.js';
import {NoticeList} from './TopbarTools.jsx';
import {
  BROKER, STATUS_GROUPS, applicationSummary, approvalRate, averageDecisionDays, formatDays, formatRate, matchesApplication,
  monthlyActivity, peopleSummary, personName, riskCounts, statusCounts, statusGroup, totalLoans,
} from './workspace.js';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const initials = name => name.split(/[\s@.]+/).filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase();

// Loading and error states shared by the pages; null when there is data to show.
function WorkspaceState({workspace}) {
  if (workspace.error) {
    return <p className="auth-error" role="alert">{workspace.error} <button className="text-link" onClick={workspace.refresh}>Try again</button></p>;
  }
  return workspace.loading ? <Card><p className="sample-muted" role="status">Loading your applications...</p></Card> : null;
}

export function StatusPill({application}) {
  const group = statusGroup(application);
  return <span className={`pill ${group === 'declined' ? 'high' : group === 'approved' || group === 'funded' ? 'low' : 'neutral'}`}>
    {STATUS_GROUPS.find(item => item.key === group).label}</span>;
}

// --- Dashboard ---------------------------------------------------------------------------------

function StatusDonut({counts}) {
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  let sum = 0;
  const stops = counts.filter(item => item.count).map(item => {
    const from = sum / total * 100;
    sum += item.count;
    return `var(--status-${item.key}) ${from}% ${sum / total * 100}%`;
  });
  return <div className="donut-wrap"><div className="donut" aria-hidden="true" style={{'--donut-fill': total ? `conic-gradient(${stops.join(',')})` : 'var(--line)'}}>
    <div><strong>{total}</strong><span>{total === 1 ? 'Application' : 'Applications'}</span></div></div></div>;
}

const SHOWN_NOTICES = 4;

export function Dashboard({workspace, notices, role, name, onOpen}) {
  const [allNotices, setAllNotices] = useState(false);
  const counts = useMemo(() => statusCounts(workspace.applications), [workspace.applications]);
  const people = useMemo(() => peopleSummary(workspace.people, workspace.applications, role)
    .sort((a, b) => b.applications.length - a.applications.length), [workspace.people, workspace.applications, role]);
  const firstName = name?.trim().split(/\s+/)[0];
  const broker = role === BROKER;
  const state = <WorkspaceState workspace={workspace}/>;
  const ready = !workspace.loading && !workspace.error;
  return <>
    <Hero className="dashboard-hero" eyebrow={firstName && !firstName.includes('@') ? `Welcome back, ${firstName}` : 'Welcome back'} title="Dashboard / Origination Pipeline"
      subtitle="Here’s what’s happening with your loans, colleagues, and pipeline today."/>
    {(workspace.error || workspace.loading) && state}
    {ready && <section className="three-col-grid">
      <Card title="Notification Board" icon={Bell} action={notices.length > SHOWN_NOTICES ? (allNotices ? 'Show less' : `View all (${notices.length})`) : undefined}
        onAction={() => setAllNotices(!allNotices)}>
        {notices.length ? <NoticeList items={allNotices ? notices : notices.slice(0, SHOWN_NOTICES)} onOpen={onOpen}/>
          : <p className="sample-muted">Nothing needs your attention right now.</p>}
      </Card>
      <Card title="Application / Loan Status" icon={FileText} action="View pipeline" onAction={() => onOpen({page: 'pipeline'})}>
        <div className="loan-status-layout">
          <StatusDonut counts={counts}/>
          <div className="loan-status-legend" role="group" aria-label="Applications by status">
            {counts.map(item => <button className="loan-status-row" key={item.key} disabled={!item.count} onClick={() => onOpen({page: 'pipeline', status: item.key})}>
              <span className={`legend-dot status-${item.key}`}/><span>{item.label}</span><strong>{item.count}</strong></button>)}
          </div>
        </div>
        <div className="mini-stats">
          <div><strong>{euro(totalLoans(workspace.applications))}</strong><span>Requested in total</span></div>
          <div><strong>{formatDays(averageDecisionDays(workspace.applications))}</strong><span>Avg. time to decision</span></div>
        </div>
      </Card>
      <Card title={broker ? 'Underwriters' : 'Broker Status / Information'} icon={Users} action="View all" onAction={() => onOpen({page: 'people'})}>
        {people.slice(0, 5).map(person => <button className="broker-row person-row" key={person.uid} onClick={() => onOpen({page: 'people', id: person.uid})}>
          <div className="initials">{initials(personName(person))}</div>
          <div><strong>{personName(person)}</strong><span>{plural(person.applications.length, 'application')} with you</span></div>
          <span>{person.open ? `${person.open} open` : ''}</span></button>)}
        {!people.length && <p className="sample-muted">{broker ? 'There are no underwriters yet.' : 'There are no brokers yet.'}</p>}
      </Card>
    </section>}
    <Card className="content-card" title="Relevant Content" icon={FileText} action="View all resources" onAction={() => onOpen({page: 'resources'})}>
      <div className="content-grid">{GUIDES.map((guide, index) => <article className="resource" key={guide.id}>
        <div className={`resource-visual resource-visual-${index + 1}`} aria-hidden="true"/><span className="tag">{guide.tag}</span>
        <h3>{guide.title}</h3><p>{guide.summary}</p>
        <button className="text-link" onClick={() => onOpen({page: 'resources', id: guide.id})}>{guide.action} <ChevronRight size={15}/></button>
      </article>)}</div>
    </Card>
  </>;
}

// --- Guides ------------------------------------------------------------------------------------

export function Resources({guideId, onBack}) {
  const target = useRef(null);
  useEffect(() => { target.current?.scrollIntoView({block: 'start'}); target.current?.focus({preventScroll: true}); }, [guideId]);
  return <>
    <Hero eyebrow="Resources" title="Guides" subtitle="How lending works in Agentic Lender, step by step." compact/>
    <p><button className="secondary" onClick={onBack}><ArrowLeft size={16}/>Back to the dashboard</button></p>
    {GUIDES.map(guide => <article className="card guide" key={guide.id} tabIndex={-1} ref={guide.id === guideId ? target : undefined} aria-labelledby={`guide-${guide.id}`}>
      <span className="tag">{guide.tag}</span><h2 id={`guide-${guide.id}`}>{guide.title}</h2>
      <div className="guide-sections">{guide.sections.map(section => <section key={section.title}><h3>{section.title}</h3>
        <ul>{section.points.map(point => <li key={point}>{point}</li>)}</ul></section>)}</div>
    </article>)}
  </>;
}

// --- Brokers (for an underwriter) / Underwriters (for a broker) --------------------------------

export function People({workspace, role, selectedId, onSelect, onOpen}) {
  const [query, setQuery] = useState('');
  const broker = role === BROKER;
  const word = broker ? 'underwriter' : 'broker';
  const people = useMemo(() => peopleSummary(workspace.people, workspace.applications, role), [workspace.people, workspace.applications, role]);
  const rows = people.filter(person => `${person.fullName || ''} ${person.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = people.find(person => person.uid === selectedId);
  const working = people.filter(person => person.applications.length);
  const detail = useRef(null);
  useEffect(() => { if (selected) detail.current?.scrollIntoView({block: 'nearest'}); }, [selected?.uid]);
  const hero = <Hero eyebrow="People" title={broker ? 'Underwriters' : 'Brokers'} compact
    subtitle={broker ? 'The underwriters you can assign, and the applications you share.' : 'The brokers who send you applications, and how those applications went.'}/>;
  if (workspace.loading || workspace.error) return <>{hero}<WorkspaceState workspace={workspace}/></>;
  return <>
    {hero}
    <div className="four-col-grid sample-metrics">
      <MetricCard icon={Users} label={broker ? 'Underwriters' : 'Brokers'} value={people.length} delta={`${working.length} working with you`}/>
      <MetricCard icon={FileText} label="Shared applications" value={working.reduce((sum, person) => sum + person.applications.length, 0)} delta={`${working.reduce((sum, person) => sum + person.open, 0)} still open`}/>
      <MetricCard icon={WalletCards} label="Requested loans" value={euro(working.reduce((sum, person) => sum + person.volume, 0))} delta="In shared applications"/>
      <MetricCard icon={CircleCheckBig} label="Approval rate" delta="Of decided applications" value={formatRate(approvalRate({
        approved: workspace.applications.filter(item => item.decision?.outcome === 'Approved').length,
        declined: workspace.applications.filter(item => item.decision?.outcome === 'Declined').length}))}/>
    </div>
    <Card title={broker ? 'Underwriter directory' : 'Broker directory'} icon={Users}>
      <div className="toolbar sample-toolbar"><div className="search small"><Search size={17}/><input aria-label={`Search ${word}s`} placeholder={`Search ${word}s by name or email`} value={query} onChange={event => setQuery(event.target.value)}/></div>
        <span className="sample-count" aria-live="polite">{plural(rows.length, word)}</span></div>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Applications with you</th><th>Open</th><th>Requested loans</th><th>Approval rate</th></tr></thead><tbody>
        {rows.map(person => <tr key={person.uid}><td><button className="text-link" aria-expanded={person.uid === selectedId} onClick={() => onSelect(person.uid === selectedId ? null : person.uid)}>{personName(person)}</button></td>
          <td>{person.email}</td><td>{person.applications.length}</td><td>{person.open}</td><td>{euro(person.volume)}</td><td>{formatRate(person.approvalRate)}</td></tr>)}
        {!rows.length && <tr><td colSpan={6} className="empty">{people.length ? `No ${word}s match your search.` : `There are no ${word}s yet.`}</td></tr>}
      </tbody></table></div>
    </Card>
    {selected && <section className="sample-detail" ref={detail} aria-label={`${personName(selected)}, details`}>
      <header><h2>{personName(selected)}</h2><button className="icon-btn" aria-label="Close details" onClick={() => onSelect(null)}><X size={18}/></button></header>
      <KeyValueGrid data={[
        ['Email', <a href={`mailto:${selected.email}`}>{selected.email}</a>],
        ...(broker ? [] : [['Phone', selected.phone ? <a href={`tel:${selected.phone}`}>{selected.phone}</a> : 'Not provided']]),
        ['Applications with you', selected.applications.length], ['Approval rate', formatRate(selected.approvalRate)],
      ]}/>
      {selected.applications.length > 0 && <ApplicationTable applications={selected.applications} onOpen={onOpen}/>}
    </section>}
  </>;
}

function ApplicationTable({applications, onOpen}) {
  return <div className="table-wrap"><table><thead><tr><th>Application</th><th>Borrower</th><th>County</th><th>Loan amount</th><th>Risk</th><th>Status</th><th>Submitted</th></tr></thead><tbody>
    {applications.map(item => <tr key={item.loanApplicationId}><td><button className="text-link" onClick={() => onOpen({page: 'loan', id: item.loanApplicationId})}>{item.loanApplicationId.slice(0, 8)}</button></td>
      <td>{item.borrowerFullName || 'Unknown borrower'}</td><td>{item.propertySpec.county}</td><td>{euro(item.loanAmount)}</td>
      <td><span className={riskPillClass(item.riskTier)}>{item.riskTier || 'Not assessed'}</span></td><td><StatusPill application={item}/></td><td>{formatDate(item.createdAt)}</td></tr>)}
  </tbody></table></div>;
}

// --- Analytics ---------------------------------------------------------------------------------

const PERIODS = [3, 6, 12];

export function Analytics({workspace}) {
  const [period, setPeriod] = useState(6);
  const [hovered, setHovered] = useState(null);
  const {applications} = workspace;
  const months = useMemo(() => monthlyActivity(applications, period), [applications, period]);
  const sum = key => months.reduce((total, month) => total + month[key], 0);
  const totals = {received: sum('received'), approved: sum('approved'), declined: sum('declined'), funded: sum('funded'), fundedAmount: sum('fundedAmount')};
  const max = Math.max(1, ...months.flatMap(month => [month.received, month.approved]));
  const risks = riskCounts(applications);
  const hero = <Hero eyebrow="Your portfolio" title="Analytics" subtitle="Application trends, decisions, and risk across the applications assigned to you." compact/>;
  if (workspace.loading || workspace.error) return <>{hero}<WorkspaceState workspace={workspace}/></>;
  return <>
    {hero}
    <div className="sample-period"><span>Reporting period: {months[0].title} to {months.at(-1).title}</span><div className="sample-segments" role="group" aria-label="Reporting period">
      {PERIODS.map(value => <button key={value} aria-pressed={period === value} onClick={() => setPeriod(value)}>Last {value} months</button>)}</div></div>
    <div className="four-col-grid sample-metrics">
      <MetricCard icon={FileText} label="Applications received" value={totals.received} delta="Submitted in this period"/>
      <MetricCard icon={CircleCheckBig} label="Applications approved" value={totals.approved} delta={totals.approved + totals.declined ? `${formatRate(approvalRate(totals))} approval rate` : 'No decisions in this period'}/>
      <MetricCard icon={WalletCards} label="Total funded" value={euro(totals.fundedAmount)} delta={plural(totals.funded, 'loan') + ' paid out'}/>
      <MetricCard icon={Clock3} label="Avg. time to decision" value={formatDays(averageDecisionDays(applications))} delta="All your applications"/>
    </div>
    <section className="two-col-grid sample-analytics">
      <Card title="Application activity" icon={BarChart3}>
        <div className="chart-legend"><span><i className="legend green"/>Received</span><span><i className="legend sage"/>Approved</span></div>
        <div className="month-chart" role="img" aria-label={months.map(month => `${month.title}: ${month.received} received, ${month.approved} approved`).join('; ')}>
          {months.map(month => <div className="month-column" key={month.key} onMouseEnter={() => setHovered(month.key)} onMouseLeave={() => setHovered(null)}>
            <div className="month-bars">
              {[['received', month.received], ['approved', month.approved]].map(([kind, value]) => <div className={`month-bar ${kind}`} key={kind} style={{height: `${value / max * 100}%`}}/>)}
            </div>
            <span>{month.label}</span>
            {hovered === month.key && <div className="chart-tip" role="presentation"><strong>{month.title}</strong><span>{month.received} received</span><span>{month.approved} approved</span><span>{month.declined} declined</span></div>}
          </div>)}
        </div>
      </Card>
      <Card title="Portfolio risk" icon={ShieldCheck}>
        <p className="sample-muted">Risk tiers of all {applications.length} of your applications, from the latest AI assessment.</p>
        <ul className="sample-risk-list">{risks.map(risk => <li key={risk.label}><span className={riskPillClass(risk.tier)}>{risk.label}</span>
          <div className="sample-risk-track"><span className={`risk-${risk.tier || 'none'}`} style={{width: `${applications.length ? risk.count / applications.length * 100 : 0}%`}}/></div><strong>{risk.count}</strong></li>)}</ul>
      </Card>
    </section>
    <Card title="Monthly performance" icon={LineChart}><div className="table-wrap"><table><thead><tr><th>Month</th><th>Received</th><th>Approved</th><th>Declined</th><th>Approval rate</th><th>Funded</th></tr></thead><tbody>
      {[...months].reverse().map(month => <tr key={month.key}><td>{month.title}</td><td>{month.received}</td><td>{month.approved}</td><td>{month.declined}</td><td>{formatRate(approvalRate(month))}</td><td>{euro(month.fundedAmount)}</td></tr>)}
    </tbody></table></div></Card>
    {workspace.total > applications.length && <p className="sample-muted">Based on your newest {applications.length} of {workspace.total} applications.</p>}
  </>;
}

// --- Documents ---------------------------------------------------------------------------------

export function Documents({workspace, currentUid, names, onOpen}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const {applications} = workspace;
  const rows = applications.filter(item => (!status || statusGroup(item) === status) && (!query.trim() || matchesApplication(item, query)));
  const packs = applications.filter(item => !auditPackBlocker(item, currentUid));

  async function pack(application, format) {
    setBusy(`${application.loanApplicationId}-${format}`); setError('');
    try {
      saveFile(await downloadAuditPack(application.loanApplicationId, format), auditPackFileName(application.loanApplicationId, format));
    } catch (failure) {
      setError(auditPackErrorMessage(failure));
    } finally {
      setBusy('');
    }
  }
  function summary(application) {
    saveFile(new Blob([applicationSummary(application, {names})], {type: 'text/plain;charset=utf-8'}), `application-${application.loanApplicationId.slice(0, 8)}.txt`);
  }

  const hero = <Hero eyebrow="Records" title="Documents" subtitle="Application summaries and audit packs, ready to download." compact/>;
  if (workspace.loading || workspace.error) return <>{hero}<WorkspaceState workspace={workspace}/></>;
  return <>
    {hero}
    <div className="four-col-grid sample-metrics">
      <MetricCard icon={FileText} label="Application summaries" value={applications.length} delta="One for every application"/>
      <MetricCard icon={ShieldCheck} label="Audit packs" value={packs.length} delta="PDF and CSV, after the decision"/>
      <MetricCard icon={CircleCheckBig} label="On the blockchain" value={applications.filter(item => item.chain).length} delta="Decisions with an on-chain record"/>
      <MetricCard icon={Clock3} label="Waiting for a decision" value={applications.filter(item => ['applied', 'deliberated'].includes(statusGroup(item))).length} delta="No audit pack yet"/>
    </div>
    <Card title="Document library" icon={FileText}>
      <div className="toolbar sample-toolbar"><div className="search small"><Search size={17}/><input aria-label="Search documents" placeholder="Search by borrower, county or ID" value={query} onChange={event => setQuery(event.target.value)}/></div>
        <select aria-label="Status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{STATUS_GROUPS.map(group => <option key={group.key} value={group.key}>{group.label}</option>)}</select>
        <span className="sample-count" aria-live="polite">{plural(rows.length, 'application')}</span></div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="table-wrap"><table><thead><tr><th>Application</th><th>Borrower</th><th>Status</th><th>Updated</th><th>Summary</th><th>Audit pack</th></tr></thead><tbody>
        {rows.map(item => {
          const blocker = auditPackBlocker(item, currentUid);
          const id = item.loanApplicationId;
          return <tr key={id}><td><button className="text-link" onClick={() => onOpen({page: 'loan', id})}>{id.slice(0, 8)}</button></td>
            <td>{item.borrowerFullName || 'Unknown borrower'}<small className="sample-table-subtext">{item.propertySpec.county}</small></td>
            <td><StatusPill application={item}/></td><td>{formatDate(item.updatedAt)}</td>
            <td><button className="text-link" aria-label={`Download the summary of ${id.slice(0, 8)}`} onClick={() => summary(item)}><Download size={15}/>TXT</button></td>
            <td>{blocker ? <span className="sample-muted">{item.decision ? 'Underwriter only' : 'After the decision'}</span>
              : ['pdf', 'csv'].map(format => <button className="text-link" key={format} disabled={Boolean(busy)} aria-label={`Download the audit pack of ${id.slice(0, 8)} as ${format.toUpperCase()}`} onClick={() => pack(item, format)}>
                <Download size={15}/>{busy === `${id}-${format}` ? 'Preparing...' : format.toUpperCase()}</button>)}</td></tr>;
        })}
        {!rows.length && <tr><td colSpan={6} className="empty">{applications.length ? 'No applications match.' : 'You have no applications yet.'}</td></tr>}
      </tbody></table></div>
    </Card>
  </>;
}
