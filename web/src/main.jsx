import React, {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  Home, FileText, Users, BarChart3, Settings, LogOut, Leaf, ChevronRight, AlertTriangle,
  Building2, ShieldCheck, BrainCircuit, Download, Link2, Play, UserRoundCheck, UserRoundX, Gauge, Menu, Clock3,
  ArrowRight, ArrowLeft, CircleCheckBig, CircleX, ClipboardCheck, Sparkles, WalletCards, Save,
  RotateCcw, Blocks, MessageSquare, Send, Gavel, Mail
} from 'lucide-react';
import './styles.css';
import './aero.css';
import {authConfigurationError} from './firebase.js';
import {Hero, Card, KeyValueGrid, euro, formatPercent, formatDate, formatDateTime, riskPillClass, saveFile} from './ui.jsx';
import {BROKER, STATUS_GROUPS, documentCategory, fileSize, groupPage, notifications, personName} from './workspace/workspace.js';
import {useWorkspace} from './workspace/useWorkspace.js';
import {GlobalSearch, NotificationBell} from './workspace/TopbarTools.jsx';
import {Dashboard, Resources, People, Analytics, Documents, StatusPill} from './workspace/pages.jsx';
import {StressTest} from './workspace/StressTest.jsx';
import {Valuation} from './workspace/Valuation.jsx';
import {LedgerView, BlockchainExplorer} from './ledger/LedgerView.jsx';
import {OnChainPanel, useOnChainCheck} from './ledger/OnChain.jsx';
import {signIn, observeSession, logoutUser, resetPassword} from './authAPI.js';
import {authErrorMessage} from './authErrors.js';
import {getMyProfile, profileErrorMessage, roleLabel, listLoanApplications, listAllLoanApplications, getLoanApplication, loanErrorMessage, RISK_TIERS, LTV_GROUPS,
  applicationErrorMessage, claimLoanApplication, releaseLoanApplication, listUnderwriters, assignUnderwriter, removeUnderwriter,
  requestAssessment, getLatestAssessment, actionErrorMessage,
  makeDecision, fundLoanApplication, downloadAuditPack,
  listConversations, openStaffConversation, listMessages, sendMessage, MAX_MESSAGE_LENGTH} from './api.js';
import {STAFF, addLatest, addOlder, canMessageColleague, colleagueLabel, otherPerson, visibleConversations, unreadCount} from './messages/messages.js';
import {VineLoader, useAuditAnimation, rememberStartedRun} from './assessment/VineLoader.jsx';
import {useReducedMotion} from './reducedMotion.js';
import {canClaim, canRelease, canAssignUnderwriter, canRemoveUnderwriter, underwriterName, canRunAssessment, isRunning, decisionTone, tallyVotes, agentLabel, providerLabel,
  affordabilityRows, collateralRows, riskRows, riskFactors, breachedLimits,
  canDecide, decisionBlocker, suggestedDecision, conditionList, MAX_CONDITIONS, decisionErrorMessage, canFund, fundingErrorMessage,
  auditPackBlocker, auditPackFileName, auditPackErrorMessage} from './assessment/assessment.js';




const navItems = [
  ['dashboard','Dashboard',Home],
  ['pipeline','Loan Pipeline',FileText],
  ['people','Brokers',Users],
  ['analytics','Analytics',BarChart3],
  ['documents','Documents',FileText],
];

// ALG4-68: AL-Web is for brokers and bank officers; borrowers use AL Mobile.
const OVERVIEW_PAGES=['dashboard','people','analytics','documents','stress'];
const BORROWER_ROLE='retail_borrower';
const BORROWER_PORTAL_MESSAGE='This portal is for brokers and bank officers. Borrowers sign in on the AL Mobile app.';

function App(){
  const [session,setSession]=useState({user:null,loading:!authConfigurationError,error:''});
  const [profile,setProfile]=useState({data:null,loading:false,error:''});
  const [profileKey,setProfileKey]=useState(0); // "Try again" repeats the profile request
  // Kept apart from session.error, which the session observer clears on sign-out.
  const [portalNotice,setPortalNotice]=useState('');
  const [loggingOut,setLoggingOut]=useState(false);
  const [logoutError,setLogoutError]=useState('');
  const [preferences,setPreferences]=useState(loadPreferences);
  useEffect(()=>{
    document.documentElement.dataset.density=preferences.density;
    document.documentElement.dataset.reduceMotion=String(preferences.reduceMotion);
  },[preferences.density,preferences.reduceMotion]);
  const [chosenPage,setPage] = useState('dashboard');
  // The role decides what every page shows, so without a profile the error takes the page's place.
  const page=profile.error?'profile-error':chosenPage;
  const [mobileOpen,setMobileOpen] = useState(false);
  // Kept here so "Back to pipeline" returns to the same tab, filters and page.
  const [pipelineQuery,setPipelineQuery] = useState(DEFAULT_PIPELINE_QUERY);
  const [loanId,setLoanId] = useState(null);
  // The conversation open on the Messages page; a loan file can choose it ("Message the underwriter").
  const [conversationId,setConversationId] = useState(null);
  const [personId,setPersonId] = useState(null);
  const [guideId,setGuideId] = useState(null);

  useEffect(()=>{
    if(authConfigurationError) return;
    let version=0;
    const unsubscribe=observeSession(async user=>{
      const current=++version;
      setSession({user:null,loading:true,error:''});
      try {
        // Validate restoration before showing the workspace; never store the token ourselves.
        if(user) await user.getIdToken();
        if(current!==version) return;
        setSession({user,loading:false,error:''});
        setPage('dashboard');
        setMobileOpen(false);
        setPipelineQuery(DEFAULT_PIPELINE_QUERY);
        setLoanId(null);
        setConversationId(null);
        setPersonId(null);
      } catch(error) {
        if(current===version) setSession({user:null,loading:false,error:authErrorMessage(error)});
      }
    },error=>{
      version++;
      setSession({user:null,loading:false,error:authErrorMessage(error)});
    });
    return ()=>{version++;unsubscribe();};
  },[]);

  // The profile shown in the workspace comes from AL-Core (GET /api/v1/users/me), not from local data.
  useEffect(()=>{
    if(!session.user){setProfile({data:null,loading:false,error:''});return;}
    let cancelled=false;
    // after "Try again" the message stays until the answer is in
    setProfile(current=>({data:null,loading:true,error:current.error}));
    getMyProfile()
      .then(data=>{
        if(cancelled) return;
        setProfile({data,loading:false,error:''});
        if(data?.role===BORROWER_ROLE){
          setPortalNotice(BORROWER_PORTAL_MESSAGE);
          logoutUser().catch(error=>setLogoutError(authErrorMessage(error)));
        }
      })
      .catch(error=>{if(!cancelled) setProfile({data:null,loading:false,error:profileErrorMessage(error)});});
    return ()=>{cancelled=true;};
  },[session.user,profileKey]);

  const [conversations,setConversations]=useInbox(Boolean(profile.data)&&profile.data.role!==BORROWER_ROLE,page);
  const role=profile.data?.role;
  const workspace=useWorkspace(role);
  const notices=useMemo(()=>notifications({...workspace,conversations,uid:session.user?.uid,role}),
    [workspace.applications,workspace.unclaimed,workspace.unclaimedTotal,conversations,session.user,role]);
  const names=useMemo(()=>Object.fromEntries(workspace.people.map(person=>[person.uid,personName(person)])),[workspace.people]);
  // the overview pages start from fresh data; the last one stays visible while it loads
  useEffect(()=>{if(OVERVIEW_PAGES.includes(page)) workspace.refresh();},[page,workspace.refresh]);

  // Opens a page on a given application, conversation, person, guide or pipeline filter (`status`: a key of STATUS_GROUPS).
  function open({page:next,id,view,status}){
    if(['loan','decision','audit'].includes(next)) setLoanId(id);
    if(next==='messages') setConversationId(id);
    if(next==='people') setPersonId(id??null);
    if(next==='resources') setGuideId(id??null);
    if(next==='pipeline') setPipelineQuery({...DEFAULT_PIPELINE_QUERY,view:view||'mine',filters:{...DEFAULT_PIPELINE_QUERY.filters,status:status||''}});
    setPage(next);
    window.scrollTo(0,0);
  }

  async function handleLogout(){
    if(loggingOut) return;
    setLoggingOut(true);setLogoutError('');
    try {await logoutUser();}
    catch(error){setLogoutError(authErrorMessage(error));}
    finally {setLoggingOut(false);}
  }

  if(session.loading) return <div className="auth-loading" role="status"><Leaf size={28}/><span>Restoring your session...</span></div>;
  if(!session.user) return <Login sessionError={session.error} portalNotice={portalNotice} onSignInStart={()=>setPortalNotice('')}/>;
  // Never show the workspace to a borrower while their sign-out is in progress.
  if(profile.data?.role===BORROWER_ROLE) return <div className="auth-loading" role="status"><Leaf size={28}/>{logoutError
    ?<><span>Could not sign out. {logoutError}</span><button className="secondary" onClick={handleLogout} disabled={loggingOut}>Try again</button></>
    :<span>Signing out...</span>}</div>;

  return <div className="app-shell">
    <Sidebar page={chosenPage} setPage={setPage} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} onLogout={handleLogout} loggingOut={loggingOut}
      unreadMessages={unreadCount(conversations)} role={role}/>
    <div className="main-shell">
      <Topbar setMobileOpen={setMobileOpen} workspace={workspace} notices={notices} role={role} onOpen={open} problem={profile.error||workspace.error}
        name={profile.data?.fullName||session.user.displayName||session.user.email||'Signed-in user'}
        subtitle={profile.loading?'Loading profile...':profile.data?roleLabel(profile.data.role):'Signed in'}/>
      <main key={page} id="main-content" className="page-wrap">
        {logoutError&&<p className="auth-error" role="alert">Could not sign out. {logoutError}</p>}
        {page==='profile-error' && <Card className="page-problem" title="Your profile could not be loaded" icon={UserRoundCheck}><div className="empty" role="alert"><p>{profile.error}</p>
          <div className="settings-action-buttons"><button className="secondary" disabled={profile.loading} onClick={()=>setProfileKey(key=>key+1)}>
            <RotateCcw size={16}/>{profile.loading?'Trying again...':'Try again'}</button></div></div></Card>}
        {page==='dashboard' && <Dashboard workspace={workspace} notices={notices} role={role} name={profile.data?.fullName} onOpen={open}/>}
        {page==='pipeline' && <Pipeline role={profile.data?.role} query={pipelineQuery} setQuery={setPipelineQuery}
          onOpenApplication={id=>{setLoanId(id);setPage('loan');}}/>}
        {page==='loan' && <LoanFile key={loanId} applicationId={loanId} currentUid={session.user.uid} role={role} names={names} onChanged={workspace.refresh}
          onBack={()=>setPage('pipeline')} onLeft={()=>{setLoanId(null);setPage('pipeline');}}
          onOpenAudit={()=>setPage('audit')} onOpenSettlement={()=>setPage('decision')}
          onOpenConversation={id=>{setConversationId(id);setPage('messages');}}/>}
        {page==='audit' && <AuditPage key={loanId} applicationId={loanId} currentUid={session.user.uid}
          onOpenFile={()=>setPage('loan')} onOpenPipeline={()=>setPage('pipeline')}/>}
        {page==='messages' && <MessagesPage selectedId={conversationId} onSelect={setConversationId} onInbox={setConversations}
          onOpenApplication={id=>{setLoanId(id);setPage('loan');}}/>}
        {page==='stress' && <StressTest workspace={workspace} onOpen={open}/>}
        {page==='valuation' && <Valuation/>}
        {page==='decision' && <SettlementPage key={loanId} applicationId={loanId} currentUid={session.user.uid} onChanged={workspace.refresh}
          onOpenFile={()=>setPage('loan')} onOpenAudit={()=>setPage('audit')} onOpenPipeline={()=>setPage('pipeline')}/>}
        {page==='ledger' && <BlockchainExplorer Hero={Hero}/>}
        {page==='people' && <People workspace={workspace} role={role} selectedId={personId} onSelect={setPersonId} onOpen={open}/>}
        {page==='analytics' && <Analytics workspace={workspace}/>}
        {page==='documents' && <Documents workspace={workspace} currentUid={session.user.uid} names={names} onOpen={open}/>}
        {page==='resources' && <Resources guideId={guideId} onBack={()=>setPage('dashboard')}/>}
        {page==='settings' && <SettingsPage preferences={preferences} onSave={setPreferences} profile={profile.data}/>}
      </main>
    </div>
  </div>
}

function Sidebar({page,setPage,mobileOpen,setMobileOpen,onLogout,loggingOut,unreadMessages,role}){
  return <>
    <aside className={`sidebar ${mobileOpen?'open':''}`} aria-label="Primary navigation">
      <div className="brand"><Leaf size={25}/><span>Agentic Lender</span></div>
      <nav>
        {navItems.map(([id,label,Icon])=><button key={id} className={page===id?'active':''} onClick={()=>{setPage(id);setMobileOpen(false)}}><Icon size={19}/><span>{id==='people'&&role===BROKER?'Underwriters':label}</span></button>)}
        <button className={page==='messages'?'active':''} onClick={()=>{setPage('messages');setMobileOpen(false)}}><MessageSquare size={19}/><span>Messages</span>
          {unreadMessages>0&&<span className="nav-badge">{unreadMessages}<span className="visually-hidden"> unread</span></span>}</button>
        <button className={page==='audit'?'active':''} onClick={()=>{setPage('audit');setMobileOpen(false)}}><BrainCircuit size={19}/>AI Audit</button>
        <button className={page==='stress'?'active':''} onClick={()=>{setPage('stress');setMobileOpen(false)}}><Gauge size={19}/>Stress Testing</button>
        <button className={page==='valuation'?'active':''} onClick={()=>{setPage('valuation');setMobileOpen(false)}}><Building2 size={19}/>Valuation</button>
        <button className={page==='decision'?'active':''} onClick={()=>{setPage('decision');setMobileOpen(false)}}><Link2 size={19}/>Settlement</button>
        <button className={page==='ledger'?'active':''} onClick={()=>{setPage('ledger');setMobileOpen(false)}}><Blocks size={19}/>Blockchain</button>
        <button className={page==='settings'?'active':''} onClick={()=>{setPage('settings');setMobileOpen(false)}}><Settings size={19}/><span>Settings</span></button>
      </nav>
      <div className="sidebar-quote">“Clear lending.<br/>Stronger outcomes.”</div>
      <button className="logout" onClick={onLogout} disabled={loggingOut}><LogOut size={19}/>{loggingOut?'Signing out...':'Logout'}</button>
    </aside>
    {mobileOpen && <button className="backdrop" aria-label="Close menu" onClick={()=>setMobileOpen(false)}/>} 
  </>
}

function Topbar({setMobileOpen,name,subtitle,workspace,notices,role,onOpen,problem}){
  return <header className="topbar">
    <button className="icon-btn mobile-only" aria-label="Open menu" onClick={()=>setMobileOpen(true)}><Menu/></button>
    <GlobalSearch workspace={workspace} role={role} onOpen={onOpen} problem={problem}/>
    <div className="top-actions"><NotificationBell items={notices} loading={workspace.loading} problem={problem} onOpen={onOpen} onShow={workspace.refresh}/><div className="avatar" aria-hidden="true">{name.split(/\s+/).filter(Boolean).map(part=>part[0]).slice(0,2).join('')}</div><div className="user-meta"><strong>{name}</strong><span>{subtitle}</span></div></div>
  </header>
}

function Login({sessionError,portalNotice,onSignInStart}){
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [pending,setPending]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  async function handleSubmit(event){
    event.preventDefault();
    if(pending||authConfigurationError) return;
    setPending('signin');setError('');setNotice('');onSignInStart();
    try {await signIn(email,password);}
    catch(error){setError(authErrorMessage(error));}
    finally {setPassword('');setPending('');}
  }
  async function handleReset(event){
    const input=event.currentTarget.form.elements.email;
    if(!input.reportValidity()||pending||authConfigurationError) return;
    setPending('reset');setError('');setNotice('');
    try {await resetPassword(email);setNotice('If an account exists for this email, password reset instructions have been sent.');}
    catch(error){setError(authErrorMessage(error));}
    finally {setPending('');}
  }
  return <div className="login-page">
    <form className="login-card" aria-labelledby="login-title" onSubmit={handleSubmit} aria-busy={!!pending}>
      <div className="login-brand"><Leaf/><span>Agentic Lender</span></div>
      <div className="eyebrow">Welcome back</div>
      <h1 id="login-title">Sign in to<br/><em>Agentic Lender</em></h1>
      <p>Intelligent lending. Cleaner decisions.</p>
      <label>Email<input name="email" type="email" autoComplete="username" required placeholder="you@company.com" value={email} onChange={e=>setEmail(e.target.value)} disabled={!!pending}/></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required placeholder="Enter your password" value={password} onChange={e=>setPassword(e.target.value)} disabled={!!pending}/></label>
      {(authConfigurationError||error||sessionError||portalNotice)&&<p className="auth-error" role="alert">{authConfigurationError||error||sessionError||portalNotice}</p>}
      {notice&&<p className="auth-notice" role="status">{notice}</p>}
      <button type="submit" className="primary wide" disabled={!!pending||!!authConfigurationError}>{pending==='signin'?'Signing in...':'Sign in'} <ArrowRight size={18}/></button>
      <button type="button" className="text-link" onClick={handleReset} disabled={!!pending||!!authConfigurationError}>{pending==='reset'?'Sending reset instructions...':'Forgot password?'}</button>
    </form>
    <aside className="login-art" aria-label="Brand statement">
      <div className="leaf-blob blob-a"/><div className="leaf-blob blob-b"/><div className="leaf-blob blob-c"/>
      <div className="login-art-copy"><span className="eyebrow">The future of lending</span><h2>Capital for a<br/><em>stronger tomorrow.</em></h2><p>Built for thoughtful underwriting, transparent decisions, and durable outcomes.</p></div>
    </aside>
  </div>
}

// Real loan applications from AL-Core (GET /api/v1/loan-applications).
const PIPELINE_PAGE_SIZE=15;
const DEFAULT_PIPELINE_QUERY={view:'mine',filters:{status:'',riskTier:'',ltvGroup:''},pageNumber:1};

// Declined and withdrawn applications are both "Closed" in AL-Core, which cannot filter by the decision:
// every closed one is loaded and the two are told apart here.
async function loadPipelinePage({status,page,...filters}){
  const group=STATUS_GROUPS.find(item=>item.key===status);
  if(group?.status!=='Closed') return listLoanApplications({...filters,status:group?.status,page,pageSize:PIPELINE_PAGE_SIZE});
  const closed=await listAllLoanApplications({...filters,status:'Closed'});
  return groupPage(closed.items,status,page,PIPELINE_PAGE_SIZE);
}

function Pipeline({role,query,setQuery,onOpenApplication}){
  const isBroker=role==='mortgage_broker';
  const {view,filters,pageNumber}=query;
  const [reloadKey,setReloadKey]=useState(0);
  const [result,setResult]=useState({loading:true,error:'',data:null});
  const unclaimedOnly=isBroker&&view==='unclaimed';

  useEffect(()=>{
    let cancelled=false;
    setResult(current=>({...current,loading:true,error:''}));
    loadPipelinePage({page:pageNumber,unclaimedOnly,...filters})
      .then(data=>{if(!cancelled) setResult({loading:false,error:'',data});})
      .catch(error=>{if(!cancelled) setResult({loading:false,error:loanErrorMessage(error),data:null});});
    return ()=>{cancelled=true;};
  },[pageNumber,unclaimedOnly,filters,reloadKey]);

  function changeFilter(key,value){setQuery(q=>({...q,filters:{...q.filters,[key]:value},pageNumber:1}));}
  function changeView(next){setQuery(q=>({...q,view:next,pageNumber:1}));}
  function setPageNumber(update){setQuery(q=>({...q,pageNumber:update(q.pageNumber)}));}
  const rows=result.data?.items||[];
  const filtered=Object.values(filters).some(Boolean);
  const emptyMessage=filtered?'No applications match these filters.'
    :unclaimedOnly?'There are no unclaimed applications right now.'
    :isBroker?'You have not claimed any applications yet. Check the unclaimed applications.'
    :'No applications are assigned to you yet.';

  return <>
    <Hero eyebrow="Pipeline" title="Origination Pipeline" subtitle="Review, filter, and progress mortgage applications." compact/>
    <Card>
      <div className="toolbar sample-toolbar">
        {isBroker&&<div className="sample-segments" role="group" aria-label="Which applications">
          {[['mine','My applications'],['unclaimed','Unclaimed']].map(([value,label])=><button key={value} aria-pressed={view===value} onClick={()=>changeView(value)}>{label}</button>)}
        </div>}
        <select aria-label="Status" value={filters.status} onChange={e=>changeFilter('status',e.target.value)}><option value="">All statuses</option>{STATUS_GROUPS.map(group=><option key={group.key} value={group.key}>{group.label}</option>)}</select>
        <select aria-label="Risk" value={filters.riskTier} onChange={e=>changeFilter('riskTier',e.target.value)}><option value="">All risk tiers</option>{RISK_TIERS.map(r=><option key={r}>{r}</option>)}</select>
        <select aria-label="LTV" value={filters.ltvGroup} onChange={e=>changeFilter('ltvGroup',e.target.value)}><option value="">All LTV</option>{Object.entries(LTV_GROUPS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
        <span className="sample-count" aria-live="polite">{result.data?`${result.data.total} application${result.data.total===1?'':'s'}`:''}</span>
      </div>
      {result.error
        ?<div className="empty" role="alert"><p>{result.error}</p><button className="secondary" onClick={()=>setReloadKey(key=>key+1)}><RotateCcw size={16}/>Try again</button></div>
        :<div className="table-wrap" aria-busy={result.loading}><table><thead><tr><th>Application</th><th>Borrower</th><th>Property</th><th>Loan amount</th><th>LTV</th><th>Risk</th><th>Status</th><th>Submitted</th></tr></thead><tbody>
          {rows.map(r=><tr key={r.loanApplicationId} tabIndex="0" aria-label={`Open application ${r.loanApplicationId.slice(0,8)}`}
            onClick={()=>onOpenApplication(r.loanApplicationId)}
            onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onOpenApplication(r.loanApplicationId);}}}>
            <td title={r.loanApplicationId}>{r.loanApplicationId.slice(0,8)}</td>
            <td>{r.borrowerFullName||'Unknown borrower'}</td>
            <td>{r.propertySpec.county}<small className="sample-table-subtext">{r.propertySpec.propertyType}</small></td>
            <td>{euro(r.loanAmount)}</td>
            <td>{formatPercent(r.ltv)}</td>
            <td><span className={riskPillClass(r.riskTier)}>{r.riskTier||'Not assessed'}</span></td>
            <td><StatusPill application={r}/></td>
            <td>{formatDate(r.createdAt)}</td>
          </tr>)}
          {!rows.length&&<tr><td colSpan={8} className="empty">{result.loading?'Loading applications...':emptyMessage}</td></tr>}
        </tbody></table></div>}
      {result.data?.totalPages>1&&<div className="settings-action-buttons pipeline-pages">
        <button className="secondary" disabled={!result.data.hasPrevious||result.loading} onClick={()=>setPageNumber(n=>n-1)}>Previous</button>
        <span className="sample-count">Page {result.data.page} of {result.data.totalPages}</span>
        <button className="secondary" disabled={!result.data.hasNext||result.loading} onClick={()=>setPageNumber(n=>n+1)}>Next</button>
      </div>}
    </Card>
  </>
}

// One loan application from AL-Core (GET /api/v1/loan-applications/{id}).
function LoanFile({applicationId,currentUid,role,names={},onChanged,onBack,onLeft,onOpenAudit,onOpenSettlement,onOpenConversation}){
  const [reloadKey,setReloadKey]=useState(0);
  const [result,setResult]=useState({loading:Boolean(applicationId),error:'',data:null});
  const [action,setAction]=useState({pending:'',error:''});
  const [leaving,setLeaving]=useState(false); // the underwriter is asked before they remove themself

  useEffect(()=>{
    if(!applicationId) return;
    let cancelled=false;
    setResult({loading:true,error:'',data:null});
    getLoanApplication(applicationId)
      .then(data=>{if(!cancelled) setResult({loading:false,error:'',data});})
      .catch(error=>{if(!cancelled) setResult({loading:false,error:applicationErrorMessage(error),data:null});});
    return ()=>{cancelled=true;};
  },[applicationId,reloadKey]);

  // Re-reads the application without a loading screen, e.g. when an AI run moves it to "AI Deliberated".
  function refreshApplication(){
    return getLoanApplication(applicationId).then(data=>setResult(current=>({...current,data}))).catch(()=>{});
  }
  const assessment=useLatestAssessment(applicationId,refreshApplication,result.data?.assessmentId);

  // Claim, return, assign or remove an underwriter: AL-Core answers with the updated application.
  async function runAction(kind,request){
    setAction({pending:kind,error:''});
    try {
      const updated=await request(applicationId);
      // the answer has no borrower contacts or documents: keep the ones already loaded
      setResult(current=>({...current,data:{...current.data,...updated}}));
      setAction({pending:'',error:''});
      onChanged?.();
    } catch(error){
      setAction({pending:'',error:actionErrorMessage(error)});
    }
  }

  // An underwriter who removes themself can no longer open the application, so they go back to the pipeline.
  async function leave(){
    setAction({pending:'remove',error:''});
    try {
      await removeUnderwriter(applicationId);
      onChanged?.();
      onLeft();
    } catch(error){
      setAction({pending:'',error:actionErrorMessage(error)});
    }
  }

  // Opens (or reuses) the conversation with the other assignee, then shows it on the Messages page.
  async function messageColleague(){
    setAction({pending:'message',error:''});
    try {
      const conversation=await openStaffConversation(applicationId);
      setAction({pending:'',error:''});
      onOpenConversation(conversation.id);
    } catch(error){
      setAction({pending:'',error:actionErrorMessage(error)});
    }
  }

  const backButton=<button className="secondary" onClick={onBack}><ArrowLeft size={16}/>Back to pipeline</button>;
  const hero=<Hero eyebrow="Loan review" title="Loan File / Collateral Assessment" subtitle="Review loan details, borrower finances, property data, and the application's progress." compact/>;
  if(!applicationId||result.loading||result.error) return <>
    {hero}
    <Card><div className="empty" role={result.error?'alert':'status'}>
      <p>{!applicationId?'Choose an application in the Loan Pipeline to see its details.':result.loading?'Loading application...':result.error}</p>
      <div className="settings-action-buttons">{backButton}{result.error&&<button className="secondary" onClick={()=>setReloadKey(key=>key+1)}><RotateCcw size={16}/>Try again</button>}</div>
    </div></Card>
  </>;

  const a=result.data;
  const p=a.propertySpec;
  const underwriting=a.bankOfficerId===currentUid;
  // AL-Core returns user IDs; the names of the people on the other side come from the directory.
  const assignee=(uid,nobody)=>!uid?nobody:uid===currentUid?'You':names[uid]||'Assigned';
  const actor=uid=>uid==='system'?'System':uid===currentUid?'You':uid===a.borrowerId?'Borrower':names[uid]||(uid===a.brokerId?'Broker':uid===a.bankOfficerId?'Underwriter':'Team member');
  return <>
    {hero}
    <div className="loan-header card">
      <div><strong title={a.loanApplicationId}>{a.loanApplicationId.slice(0,8)}</strong><span>{[p.address,p.county].filter(Boolean).join(', ')}</span></div>
      <span className="pill neutral">{a.status}</span>
      <div className="loan-header-actions">{backButton}</div>
    </div>
    <section className="two-col-grid">
      <Card title="Loan Details / Borrower Info" icon={FileText}><KeyValueGrid data={[
        ['Borrower',a.borrowerFullName||'Unknown borrower'],
        ['Loan amount',euro(a.loanAmount)],
        ['Deposit',euro(a.deposit)],
        ['LTV',`${formatPercent(a.ltv)} (${LTV_GROUPS[a.ltvGroup]||a.ltvGroup})`],
        ['Term',`${a.termYears} years`],
        ['First-time buyer',a.firstTimeBuyer?'Yes':'No'],
        ['Annual gross income',euro(a.annualGrossIncome)],
        ['Annual debt repayments',euro(a.annualDebtRepayments)],
      ]}/></Card>
      <Card title="Property Information" icon={Building2}><KeyValueGrid data={[
        ['Property type',p.propertyType],
        ['County',p.county],
        ['Address',p.address||'Not provided'],
        ['Asking price',euro(p.askingPrice)],
        ['Floor area',`${p.floorAreaM2} m²`],
        ['Bedrooms / bathrooms',`${p.bedrooms} / ${p.bathrooms}`],
        ['BER rating',p.ber||'Not provided'],
      ]}/></Card>
      <Card title="AI Assessment" icon={BrainCircuit}>
        <AssessmentSummary application={a} uid={currentUid} assessment={assessment} onOpenAudit={onOpenAudit}/>
      </Card>
      <Card title="Assignment / Decision" icon={UserRoundCheck}>
        <KeyValueGrid data={[
          ['Broker',assignee(a.brokerId,'Unclaimed')],
          ['Underwriter',assignee(a.bankOfficerId,'Not assigned')],
          ['Decision',a.decision?`${a.decision.outcome} (${formatDate(a.decision.decidedAt)})`:'No decision yet'],
          ['Last updated',formatDateTime(a.updatedAt)],
          ...(a.funding?[['Funded',`${euro(a.funding.amount)} (${formatDate(a.funding.fundedAt)})`]]:[]),
        ]}/>
        {a.decision&&<div className="callout"><strong>Reason</strong><p>{a.decision.reason}</p>
          {a.decision.conditions.length>0&&<ul>{a.decision.conditions.map(condition=><li key={condition}>{condition}</li>)}</ul>}</div>}
        {(canClaim(a,role)||canRelease(a,currentUid)||canMessageColleague(a,currentUid)||underwriting)&&<div className="settings-action-buttons card-actions">
          {canClaim(a,role)&&<button className="primary" disabled={!!action.pending} onClick={()=>runAction('claim',claimLoanApplication)}>
            <UserRoundCheck size={16}/>{action.pending==='claim'?'Claiming...':'Claim application'}</button>}
          {canRelease(a,currentUid)&&<button className="secondary" disabled={!!action.pending} onClick={()=>runAction('release',releaseLoanApplication)}>
            <RotateCcw size={16}/>{action.pending==='release'?'Returning...':'Return to unclaimed'}</button>}
          {underwriting&&<button className={canDecide(a,currentUid)?'primary':'secondary'} onClick={onOpenSettlement}>
            <Gavel size={16}/>{canDecide(a,currentUid)?'Make the decision':'Decision & settlement'}</button>}
          {canMessageColleague(a,currentUid)&&<button className="secondary" disabled={!!action.pending} onClick={messageColleague}>
            <MessageSquare size={16}/>{action.pending==='message'?'Opening...':`Message the ${colleagueLabel(a,currentUid)}`}</button>}
          {canRemoveUnderwriter(a,currentUid)&&(underwriting
            ?<button className="secondary" disabled={!!action.pending} aria-expanded={leaving} onClick={()=>setLeaving(!leaving)}><UserRoundX size={16}/>Remove me as underwriter</button>
            :<button className="secondary" disabled={!!action.pending} onClick={()=>runAction('remove',removeUnderwriter)}>
              <UserRoundX size={16}/>{action.pending==='remove'?'Removing...':'Remove underwriter'}</button>)}
        </div>}
        {leaving&&canRemoveUnderwriter(a,currentUid)&&<div className="callout" role="group" aria-label="Remove me as underwriter">
          <strong>Remove yourself from this application?</strong><p>You will no longer be able to open it. Its broker can assign an underwriter again.</p>
          <div className="settings-action-buttons"><button className="primary" disabled={!!action.pending} onClick={leave}>{action.pending==='remove'?'Removing...':'Yes, remove me'}</button>
            <button className="secondary" autoFocus disabled={!!action.pending} onClick={()=>setLeaving(false)}>Cancel</button></div>
        </div>}
        {canAssignUnderwriter(a,currentUid)&&<AssignUnderwriter application={a} pending={action.pending}
          onAssign={underwriterId=>runAction('assign',id=>assignUnderwriter(id,underwriterId))}/>}
        {action.error&&<p className="auth-error" role="alert">{action.error}</p>}
      </Card>
    </section>
    <section className="two-col-grid">
      <Card title="Borrower contact" icon={Mail}>
        {a.borrower?.email||a.borrower?.phone?<KeyValueGrid data={[
          ['Name',a.borrower.fullName||a.borrowerFullName||'Unknown borrower'],
          ['Email',a.borrower.email?<a href={`mailto:${a.borrower.email}`}>{a.borrower.email}</a>:'Not provided'],
          ['Phone',a.borrower.phone?<a href={`tel:${a.borrower.phone}`}>{a.borrower.phone}</a>:'Not provided'],
        ]}/>:<p className="sample-muted">The borrower has not added contact details.</p>}
      </Card>
      <Card title="Attached documents" icon={FileText}>
        {a.documents?.length?<ul className="document-list">{a.documents.map(item=><li key={item.documentId}>
          <strong>{item.name}</strong><span>{[documentCategory(item.category),fileSize(item.sizeBytes),item.uploadedAt&&formatDate(item.uploadedAt)].filter(Boolean).join(' · ')}</span>
        </li>)}</ul>:<p className="sample-muted">No documents are attached to this application.</p>}
      </Card>
    </section>
    <Card title="Status history" icon={Clock3}>
      <ol className="timeline status-history">{a.statusHistory.map((change,index)=><li key={index}>
        <time dateTime={change.changedAt}>{formatDateTime(change.changedAt)}</time><strong>{change.status}</strong><span>by {actor(change.changedById)}</span>
      </li>)}</ol>
    </Card>
    <LedgerView application={a} currentUid={currentUid} onSettled={refreshApplication}/>
  </>;
}

// The broker chooses who underwrites the application (ALG4-123). Without one nobody can decide it.
function AssignUnderwriter({application,pending,onAssign}){
  const assigned=application.bankOfficerId||'';
  const [reloadKey,setReloadKey]=useState(0);
  const [list,setList]=useState({loading:true,error:'',items:[]});
  const [chosen,setChosen]=useState(assigned);
  const fieldId=useId();
  useEffect(()=>{
    let cancelled=false;
    setList(current=>({...current,loading:true,error:''}));
    listUnderwriters()
      .then(items=>{if(!cancelled) setList({loading:false,error:'',items:items||[]});})
      .catch(error=>{if(!cancelled) setList({loading:false,error:loanErrorMessage(error,'The underwriters could not be loaded. Please try again.'),items:[]});});
    return ()=>{cancelled=true;};
  },[reloadKey]);
  useEffect(()=>{setChosen(assigned);},[assigned]);

  if(list.error) return <p className="auth-error" role="alert">{list.error} <button className="text-link" onClick={()=>setReloadKey(key=>key+1)}>Try again</button></p>;
  if(!list.loading&&!list.items.length) return <p className="sample-muted">There are no underwriters to assign yet.</p>;
  return <form className="assign-underwriter" onSubmit={event=>{event.preventDefault();onAssign(chosen);}}>
    <label htmlFor={fieldId}>{assigned?'Change underwriter':'Choose an underwriter'}</label>
    <div>
      <select id={fieldId} required value={chosen} disabled={list.loading||!!pending} onChange={event=>setChosen(event.target.value)}>
        <option value="">{list.loading?'Loading underwriters...':'Select...'}</option>
        {list.items.map(item=><option key={item.uid} value={item.uid}>{underwriterName(item)}</option>)}
      </select>
      <button type="submit" className={assigned?'secondary':'primary'} disabled={!chosen||chosen===assigned||!!pending}>
        <UserRoundCheck size={16}/>{pending==='assign'?'Assigning...':'Assign'}</button>
    </div>
  </form>;
}

// Latest AI committee run for an application (GET .../assessments/latest). While it is queued or
// running, the page asks again every few seconds: AL-Core checks the AI engine on each request.
// onFinished runs once a run this page watched completes (the application's status has changed).
const ASSESSMENT_POLL_MS=3000;
// expectedRunId: the run the application itself names (its assessmentId), when known.
function useLatestAssessment(applicationId,onFinished,expectedRunId){
  const [state,setState]=useState({loading:Boolean(applicationId),error:'',data:null});
  const [starting,setStarting]=useState(false);
  const [startError,setStartError]=useState('');
  // a run being started here, from the click until its outcome is loaded: {from: the run shown before it}
  const [launch,setLaunch]=useState(null);
  const requestOpen=useRef(false);
  const [pollKey,setPollKey]=useState(0);
  const lastStatus=useRef(null);
  const onFinishedRef=useRef(onFinished);
  onFinishedRef.current=onFinished;
  const expectedRef=useRef(expectedRunId);
  expectedRef.current=expectedRunId;

  useEffect(()=>{
    if(!applicationId) return;
    let cancelled=false;
    let timer;
    let missing=0;
    async function check(){
      try {
        const data=await getLatestAssessment(applicationId);
        if(cancelled) return;
        const wasRunning=isRunning({status:lastStatus.current});
        lastStatus.current=data.status;
        setState({loading:false,error:'',data});
        if(!requestOpen.current) setLaunch(null);
        if(isRunning(data)) timer=setTimeout(check,ASSESSMENT_POLL_MS);
        else if(wasRunning) onFinishedRef.current?.(data);
      } catch(error){
        if(cancelled) return;
        if(error?.status===404){
          // AL-Core links a new run to the application a moment before it saves the run, so an
          // application can name a run that is not readable yet: ask again shortly.
          if(expectedRef.current&&missing<5){missing++;timer=setTimeout(check,800);return;}
          setState({loading:false,error:'',data:null}); // otherwise: never assessed
        }
        else setState(current=>({...current,loading:false,error:loanErrorMessage(error,'The AI assessment could not be loaded. Please try again.')}));
        if(!requestOpen.current) setLaunch(null);
      }
    }
    check();
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[applicationId,pollKey]);

  // the application names a run other than the one shown (it was started a moment ago): load it
  useEffect(()=>{
    if(expectedRunId&&!state.loading&&state.data?.assessmentId!==expectedRunId) setPollKey(key=>key+1);
  },[expectedRunId]); // only when the application's run changes, not on every state change

  async function start(){
    if(starting) return;
    requestOpen.current=true;
    setStarting(true);setStartError('');setLaunch({from:state.data?.assessmentId??null});
    try {
      const data=await requestAssessment(applicationId);
      rememberStartedRun(data.assessmentId); // the audit page plays its animation even if the run ends before it opens
      lastStatus.current=data.status;
      setState({loading:false,error:'',data});
      setLaunch(null);
    } catch(error){
      setStartError(actionErrorMessage(error)); // a run the AI engine refused is saved as failed: the reload below loads it
    } finally {
      requestOpen.current=false;
      setStarting(false);
      setPollKey(key=>key+1);
    }
  }
  return {...state,starting,startError,launch,start,reload:()=>setPollKey(key=>key+1)};
}

function AssessmentRunButton({application,uid,assessment}){
  if(!canRunAssessment(application,uid)||assessment.loading||isRunning(assessment.data)) return null;
  return <button className="primary" disabled={assessment.starting} onClick={assessment.start}>
    <Play size={16}/>{assessment.starting?'Starting...':assessment.data?'Run again':'Run AI assessment'}</button>;
}

// The AI Assessment card on the Loan File.
function AssessmentSummary({application,uid,assessment,onOpenAudit}){
  const run=assessment.data;
  const verdict=run?.decision?.decision;
  const chance=run?.risk?.approval_chance_percent;
  const message=assessment.loading?'Checking for an AI assessment...'
    :isRunning(run)?'The AI committee is deliberating. This updates automatically.'
    :run?.status==='failed'?'The last AI run failed. The AI audit has the technical details.'
    :run?.status==='done'?`Finished ${formatDateTime(run.finishedAt)}${chance!=null?` · approval chance ${chance}%`:''}.`
    :canRunAssessment(application,uid)?'Not assessed yet. Run the AI committee to get a recommendation, risk tier and reasoning.'
    :'Not assessed yet. The assigned broker or underwriter can run the AI committee.';
  return <>
    <div className="assessment-status">
      <span className={riskPillClass(application.riskTier)}>{application.riskTier?`${application.riskTier} risk`:'Not assessed'}</span>
      {verdict&&<span className={`pill ${decisionTone(verdict)}`}>AI: {verdict}</span>}
      {isRunning(run)&&<span className="pill neutral"><Clock3 size={13}/>Deliberating</span>}
    </div>
    <p className="sample-muted" role="status">{message}</p>
    <div className="settings-action-buttons card-actions">
      <AssessmentRunButton application={application} uid={uid} assessment={assessment}/>
      {run&&<button className="secondary" onClick={onOpenAudit}><BrainCircuit size={16}/>Open AI audit</button>}
    </div>
    {assessment.startError&&<p className="auth-error" role="alert">{assessment.startError}</p>}
    {assessment.error&&<p className="auth-error" role="alert">{assessment.error}</p>}
  </>;
}

function FigureGrid({rows}){
  return rows.length?<KeyValueGrid data={rows}/>:<p className="sample-muted">Not available for this run.</p>;
}

// AI Audit & Deliberation Console for the application chosen in the Pipeline.
function AuditPage({applicationId,currentUid,onOpenFile,onOpenPipeline}){
  const [reloadKey,setReloadKey]=useState(0);
  const [app,setApp]=useState({loading:Boolean(applicationId),error:'',data:null});
  useEffect(()=>{
    if(!applicationId) return;
    let cancelled=false;
    setApp({loading:true,error:'',data:null});
    getLoanApplication(applicationId)
      .then(data=>{if(!cancelled) setApp({loading:false,error:'',data});})
      .catch(error=>{if(!cancelled) setApp({loading:false,error:applicationErrorMessage(error),data:null});});
    return ()=>{cancelled=true;};
  },[applicationId,reloadKey]);
  function refreshApplication(){
    getLoanApplication(applicationId).then(data=>setApp(current=>({...current,data}))).catch(()=>{});
  }
  const assessment=useLatestAssessment(applicationId,refreshApplication,app.data?.assessmentId);
  // vines grow while the committee works, then bloom (or wilt) before the results show
  const reducedMotion=useReducedMotion();
  const animation=useAuditAnimation(assessment.loading?undefined:(assessment.data?.status??null),reducedMotion,assessment.data?.assessmentId,assessment.launch);
  const bloomed=useRef(false);
  useEffect(()=>{
    if(animation.phase==='blooming') bloomed.current=true;
    else if(animation.phase==='growing') bloomed.current=false;
    // refresh the header's status once the outcome is known (also for a run that ended before the page opened)
    if(animation.phase==='blooming'||animation.phase==='wilting') refreshApplication();
  },[animation.phase]);

  const hero=<Hero eyebrow="AI audit" title="AL-AI Audit & Deliberation Console" subtitle="Multi-agent analysis, reasoning, and final recommendation for transparent decisions." compact/>;
  if(!applicationId) return <>{hero}<Card><div className="empty" role="status">
    <p>Choose an application in the Loan Pipeline to see the AI committee's reasoning.</p>
    <div className="settings-action-buttons"><button className="secondary" onClick={onOpenPipeline}><ArrowLeft size={16}/>Go to the pipeline</button></div>
  </div></Card></>;
  if(app.loading||app.error||assessment.loading) return <>{hero}<Card><div className="empty" role={app.error?'alert':'status'}>
    <p>{app.error||'Loading the AI assessment...'}</p>
    {app.error&&<div className="settings-action-buttons"><button className="secondary" onClick={()=>setReloadKey(key=>key+1)}><RotateCcw size={16}/>Try again</button></div>}
  </div></Card></>;

  const a=app.data;
  const run=assessment.data;
  const header=<div className="loan-header card">
    <div><strong title={a.loanApplicationId}>{a.loanApplicationId.slice(0,8)}</strong>
      <span>{[a.borrowerFullName,a.propertySpec.county,euro(a.loanAmount)].filter(Boolean).join(' · ')}</span></div>
    <span className="pill neutral">{a.status}</span>
    <div className="loan-header-actions"><button className="secondary" onClick={onOpenFile}><ArrowLeft size={16}/>Back to loan file</button></div>
  </div>;
  const runControls=<>
    <div className="settings-action-buttons card-actions"><AssessmentRunButton application={a} uid={currentUid} assessment={assessment}/></div>
    {assessment.startError&&<p className="auth-error" role="alert">{assessment.startError}</p>}
    {assessment.error&&<p className="auth-error" role="alert">{assessment.error} <button className="text-link" onClick={assessment.reload}>Try again</button></p>}
  </>;

  if(['growing','blooming','wilting'].includes(animation.phase)) return <>{hero}{header}
    <Card title="AI committee" icon={BrainCircuit}>
      <VineLoader phase={animation.phase} status={assessment.launch?'queued':run?.status} since={animation.since} reduced={reducedMotion}/>
      {assessment.error&&<p className="auth-error" role="alert">{assessment.error} <button className="text-link" onClick={assessment.reload}>Try again</button></p>}
    </Card>
  </>;

  if(!run||run.status!=='done'||!run.decision) return <>{hero}{header}
    <Card title="AI committee" icon={BrainCircuit}>
      {run?.status==='failed'&&<VineLoader phase="failed" status="failed" reduced={reducedMotion} compact/>}
      <p role={run?.status==='failed'?undefined:'status'}>{!run
        ?(canRunAssessment(a,currentUid)?'This application has not been assessed yet. Run the AI committee to see its recommendation and reasoning.'
          :'This application has not been assessed yet. The assigned broker or underwriter can run the AI committee.')
        :isRunning(run)?'The AI committee is deliberating. This page updates automatically every few seconds.'
        :run.status==='failed'?`${run.error?`Reason: ${run.error}.`:'No reason was given.'} You can run it again.`
        :'The run finished without a recommendation.'}</p>
      {runControls}
    </Card>
  </>;

  const verdict=run.decision;
  const tally=tallyVotes(verdict.votes);
  const limits=breachedLimits(run);
  const factors=riskFactors(run.risk);
  const VerdictIcon={Approve:CircleCheckBig,Decline:CircleX,'Conditionally Approve':ClipboardCheck}[verdict.decision]||AlertTriangle;
  const results=<>
    <section className="two-col-grid">
      <Card title="AI Recommendation" icon={Sparkles}>
        <div className="recommendation"><VerdictIcon/><div><span className="eyebrow">Recommendation</span><h3>{verdict.decision}</h3>{verdict.reason&&<p>{verdict.reason}</p>}</div></div>
        {verdict.automatic&&<p className="sample-muted">Declined automatically: a hard lending limit was broken, so the AI models were not asked.</p>}
        {verdict.conditions.length>0&&<div className="callout"><strong>Conditions</strong><ul>{verdict.conditions.map((item,index)=><li key={index}>{item}</li>)}</ul></div>}
        {verdict.keyRisks.length>0&&<div className="callout"><strong>Key risks</strong><ul>{verdict.keyRisks.map((item,index)=><li key={index}>{item}</li>)}</ul></div>}
        {runControls}
      </Card>
      <Card title="Committee votes" icon={Users}>
        {verdict.votes.length?<>
          <p className="sample-muted">{Object.entries(tally).map(([decision,count])=>`${count} × ${decision}`).join(' · ')}</p>
          <ul className="vote-list">{verdict.votes.map((vote,index)=><li key={`${vote.provider}-${index}`}>
            <strong>{providerLabel(vote.provider)}</strong>
            <span className={`pill ${decisionTone(vote.decision)}`}>{vote.decision||'Unavailable'}</span>
            <span>{vote.reason||'No answer from this model.'}</span>
          </li>)}</ul>
        </>:<p className="sample-muted">{verdict.automatic?'No votes: the application was declined automatically.':'No AI model returned a vote.'}</p>}
      </Card>
    </section>
    <section className="three-col-grid">
      <Card title="Affordability" icon={WalletCards}><FigureGrid rows={affordabilityRows(run.affordability)}/></Card>
      <Card title="Collateral" icon={Building2}><FigureGrid rows={collateralRows(run.collateral)}/></Card>
      <Card title="Risk" icon={ShieldCheck}><FigureGrid rows={riskRows(run.risk)}/>
        {factors.length>0&&<ul className="factor-list">{factors.map(factor=><li key={factor.label}>
          <span>{factor.label}</span><strong>{factor.value}</strong><small>{factor.points} pts</small>
        </li>)}</ul>}
      </Card>
    </section>
    {limits.length>0&&<Card title="Lending limits broken" icon={AlertTriangle}><ul className="limit-list">{limits.map(limit=><li key={limit}>{limit}</li>)}</ul></Card>}
    <Card title="Reasoning / Decision Trail" icon={FileText}>
      {run.steps.length?<ol className="timeline status-history">{run.steps.map(step=><li key={step.stepNumber}>
        <time>Step {step.stepNumber}</time><strong>{agentLabel(step.agent)}</strong><span>{step.summary}</span>
      </li>)}</ol>:<p className="sample-muted">No reasoning steps were recorded for this run.</p>}
      <p className="sample-muted audit-footnote">Finished {formatDateTime(run.finishedAt)} · interest rate used {run.ratePercent}%</p>
    </Card>
  </>;
  // after the bloom, the results fade in; when the page opens on a finished run they are just there
  return <>{hero}{header}{bloomed.current?<div className="al-reveal">{results}</div>:results}</>;
}

// Messages (ALG4-105, GET/POST /api/v1/conversations/...). The broker and the underwriter of an
// application message each other (started from the loan file); borrowers start conversations from
// AL Mobile and are answered here. Nothing is pushed, so the inbox and the open thread poll.
const INBOX_POLL_MS=15000;
const THREAD_POLL_MS=10000;
const UNREAD_POLL_MS=30000;

// Conversations for the sidebar badge and the bell: checked every 30 s and on every page change; the
// Messages page also passes on its own inbox as it refreshes.
function useInbox(enabled,page){
  const [items,setItems]=useState([]);
  useEffect(()=>{
    if(!enabled){setItems([]);return;}
    let cancelled=false;
    let timer;
    async function check(){
      try {
        const loaded=await listConversations();
        if(!cancelled) setItems(loaded);
      } catch {
        // keep the last ones; the Messages page shows errors
      }
      if(!cancelled) timer=setTimeout(check,UNREAD_POLL_MS);
    }
    check();
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[enabled,page]);
  return [items,setItems];
}

function MessagesPage({selectedId,onSelect,onInbox,onOpenApplication}){
  const [inbox,setInbox]=useState({loading:true,error:'',items:[]});
  const [inboxKey,setInboxKey]=useState(0);
  const onInboxRef=useRef(onInbox);
  onInboxRef.current=onInbox;
  useEffect(()=>{
    let cancelled=false;
    let timer;
    async function load(){
      try {
        const items=await listConversations();
        if(cancelled) return;
        setInbox({loading:false,error:'',items});
        onInboxRef.current?.(items);
      } catch(error){
        if(!cancelled) setInbox(current=>({...current,loading:false,error:loanErrorMessage(error,'Messages could not be loaded. Please try again.')}));
      }
      if(!cancelled) timer=setTimeout(load,INBOX_POLL_MS);
    }
    load();
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[inboxKey]);
  const selected=inbox.items.find(conversation=>conversation.id===selectedId)||null;
  const shown=visibleConversations(inbox.items,selectedId);
  const unread=unreadCount(inbox.items);
  return <>
    <Hero eyebrow="Communication" title="Messages" subtitle="Talk to the broker or underwriter on your applications, and answer borrowers." compact/>
    <section className="messages-layout">
      <Card title={`Inbox${unread?` · ${unread} unread`:''}`} icon={MessageSquare}>
        {inbox.error&&<p className="auth-error" role="alert">{inbox.error}</p>}
        {inbox.loading?<p className="sample-muted" role="status">Loading conversations...</p>
          :!shown.length?<p className="sample-muted">No messages yet. To write to the underwriter or broker on an application, open its loan file and choose "Message the underwriter" (or broker). Borrowers write from the AL Mobile app.</p>
          :<ul className="inbox-list">{shown.map(conversation=>{
            const person=otherPerson(conversation);
            return <li key={conversation.id}>
              <button aria-current={conversation.id===selectedId} onClick={()=>onSelect(conversation.id)}>
                <span className="inbox-top"><strong>{person.name}</strong><time dateTime={conversation.lastMessageAt}>{formatDateTime(conversation.lastMessageAt)}</time></span>
                <span className="inbox-app"><span className={`inbox-tag${conversation.kind===STAFF?' staff':''}`}>{person.role}</span>Application {conversation.loanApplicationId.slice(0,8)}</span>
                <span className="inbox-preview">{conversation.lastMessagePreview||'No messages yet'}</span>
                {conversation.unread&&<i className="unread-dot"><span className="visually-hidden">Unread</span></i>}
              </button>
            </li>;
          })}</ul>}
      </Card>
      <Card title={selected?otherPerson(selected).name:'Conversation'} icon={UserRoundCheck}>
        {selected
          ?<ConversationThread key={selected.id} conversation={selected} onOpenApplication={onOpenApplication} onActivity={()=>setInboxKey(key=>key+1)}/>
          :<p className="sample-muted">Choose a conversation from the inbox.</p>}
      </Card>
    </section>
  </>;
}

function ConversationThread({conversation,onOpenApplication,onActivity}){
  const [state,setState]=useState({loading:true,error:'',messages:[],more:false});
  const [older,setOlder]=useState({loading:false,error:''});
  const [news,setNews]=useState(''); // read out by screen readers; older messages are not
  const [draft,setDraft]=useState('');
  const [sending,setSending]=useState(false);
  const [sendError,setSendError]=useState('');
  const listRef=useRef(null);
  const toEnd=useRef(null); // how far from its end the list was scrolled when older messages came in
  const opened=useRef(false);
  const onActivityRef=useRef(onActivity);
  onActivityRef.current=onActivity;
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);

  async function load(){
    try {
      const page=await listMessages(conversation.id); // also marks the conversation read
      if(mounted.current) setState(current=>({loading:false,error:'',...addLatest(current,page)}));
    } catch(error){
      if(mounted.current) setState(current=>({...current,loading:false,error:loanErrorMessage(error,'Messages could not be loaded. Please try again.')}));
    }
  }
  async function loadOlder(){
    setOlder({loading:true,error:''});
    try {
      const page=await listMessages(conversation.id,state.messages[0].createdAt);
      if(!mounted.current) return;
      toEnd.current=listRef.current.scrollHeight-listRef.current.scrollTop;
      setState(current=>({...current,...addOlder(current,page)}));
      setOlder({loading:false,error:''});
    } catch(error){
      if(mounted.current) setOlder({loading:false,error:loanErrorMessage(error,'Older messages could not be loaded. Please try again.')});
    }
  }
  useEffect(()=>{
    load().then(()=>onActivityRef.current?.()); // the inbox drops its unread dot
    const timer=setInterval(load,THREAD_POLL_MS);
    return ()=>clearInterval(timer);
  },[conversation.id]);
  // A new message scrolls into view...
  const newest=state.messages.at(-1);
  useEffect(()=>{
    if(!newest) return;
    listRef.current.scrollTop=listRef.current.scrollHeight;
    if(opened.current&&!newest.mine) setNews(`${otherPerson(conversation).name}: ${newest.text}`);
    opened.current=true;
  },[newest?.id]);
  // ...and older ones are added above without moving the ones being read.
  useLayoutEffect(()=>{
    if(toEnd.current!==null) listRef.current.scrollTop=listRef.current.scrollHeight-toEnd.current;
    toEnd.current=null;
  },[state.messages]);

  async function send(event){
    event.preventDefault();
    const text=draft.trim();
    if(!text||sending) return;
    setSending(true);setSendError('');
    try {
      await sendMessage(conversation.id,text);
      setDraft('');
      await load();
      onActivityRef.current?.();
    } catch(error){
      setSendError(actionErrorMessage(error));
    } finally {
      setSending(false);
    }
  }
  const person=otherPerson(conversation);
  const staff=conversation.kind===STAFF;
  return <>
    <div className="thread-head">
      <span className="sample-muted">{person.role} · application {conversation.loanApplicationId.slice(0,8)}{staff&&' · not visible to the borrower'}</span>
      <button className="text-link" onClick={()=>onOpenApplication(conversation.loanApplicationId)}>Open loan file <ChevronRight size={15}/></button>
    </div>
    {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
    {state.loading?<p className="sample-muted" role="status">Loading messages...</p>
      :!state.messages.length?<p className="sample-muted">No messages yet. {staff?`Write to the ${person.role.toLowerCase()} about this application.`:'Write a reply below.'}</p>
      :<ol className="message-list" ref={listRef}>
        {state.more&&<li className="older">{older.error&&<p className="auth-error" role="alert">{older.error}</p>}
          <button className="secondary" disabled={older.loading} onClick={loadOlder}>{older.loading?'Loading...':'Load older messages'}</button></li>}
        {state.messages.map(message=><li key={message.id} className={message.mine?'mine':''}>
          <span className="bubble">{message.text}</span>
          <small>{message.mine?'You':person.name} · {formatDateTime(message.createdAt)}</small>
        </li>)}</ol>}
    <p className="visually-hidden" role="status">{news}</p>
    <form className="reply-form" onSubmit={send}>
      <label className="visually-hidden" htmlFor={`reply-${conversation.id}`}>Message to {person.name}</label>
      <textarea id={`reply-${conversation.id}`} rows={3} maxLength={MAX_MESSAGE_LENGTH} placeholder={`Write to ${person.name}...`} value={draft} onChange={event=>setDraft(event.target.value)} disabled={sending}/>
      {sendError&&<p className="auth-error" role="alert">{sendError}</p>}
      <button type="submit" className="primary" disabled={sending||!draft.trim()}><Send size={16}/>{sending?'Sending...':'Send'}</button>
    </form>
  </>;
}

// Final Decision & Settlement for the application chosen in the Pipeline. The assigned underwriter
// approves or declines it once the AI committee has deliberated (POST .../decision), sends the
// decision to the blockchain (POST .../settlement) and downloads the audit pack (PDF or CSV).
function SettlementPage({applicationId,currentUid,onChanged,onOpenFile,onOpenAudit,onOpenPipeline}){
  const [reloadKey,setReloadKey]=useState(0);
  const [app,setApp]=useState({loading:Boolean(applicationId),error:'',data:null});
  useEffect(()=>{
    if(!applicationId) return;
    let cancelled=false;
    setApp({loading:true,error:'',data:null});
    getLoanApplication(applicationId)
      .then(data=>{if(!cancelled) setApp({loading:false,error:'',data});})
      .catch(error=>{if(!cancelled) setApp({loading:false,error:applicationErrorMessage(error),data:null});});
    return ()=>{cancelled=true;};
  },[applicationId,reloadKey]);
  function refreshApplication(){
    onChanged?.();
    return getLoanApplication(applicationId).then(data=>setApp(current=>({...current,data}))).catch(()=>{});
  }
  const assessment=useLatestAssessment(applicationId,refreshApplication,app.data?.assessmentId);

  const hero=<Hero eyebrow="Final review" title="Final Decision & Settlement" subtitle="Record the underwriting decision, send it to the blockchain, and download the audit pack." compact/>;
  if(!applicationId) return <>{hero}<Card><div className="empty" role="status">
    <p>Choose an application in the Loan Pipeline to review and decide it.</p>
    <div className="settings-action-buttons"><button className="secondary" onClick={onOpenPipeline}><ArrowLeft size={16}/>Go to the pipeline</button></div>
  </div></Card></>;
  if(app.loading||app.error) return <>{hero}<Card><div className="empty" role={app.error?'alert':'status'}>
    <p>{app.error||'Loading the application...'}</p>
    {app.error&&<div className="settings-action-buttons"><button className="secondary" onClick={()=>setReloadKey(key=>key+1)}><RotateCcw size={16}/>Try again</button></div>}
  </div></Card></>;

  const a=app.data;
  const p=a.propertySpec;
  const run=assessment.data;
  const verdict=run?.status==='done'?run.decision:null;
  const VerdictIcon={Approve:CircleCheckBig,Decline:CircleX,'Conditionally Approve':ClipboardCheck}[verdict?.decision]||AlertTriangle;
  return <>
    {hero}
    <div className="loan-header card">
      <div><strong title={a.loanApplicationId}>{a.loanApplicationId.slice(0,8)}</strong>
        <span>{[a.borrowerFullName,p.county,euro(a.loanAmount)].filter(Boolean).join(' · ')}</span></div>
      <span className="pill neutral">{a.status}</span>
      <div className="loan-header-actions"><button className="secondary" onClick={onOpenFile}><ArrowLeft size={16}/>Back to loan file</button></div>
    </div>
    <section className="two-col-grid">
      <Card title="Application Summary" icon={ClipboardCheck}><KeyValueGrid data={[
        ['Borrower',a.borrowerFullName||'Unknown borrower'],
        ['Property',`${p.propertyType}, ${p.county}`],
        ['Loan amount',euro(a.loanAmount)],
        ['Deposit',euro(a.deposit)],
        ['LTV',formatPercent(a.ltv)],
        ['Term',`${a.termYears} years`],
        ['Annual gross income',euro(a.annualGrossIncome)],
        ['Risk tier',a.riskTier||'Not assessed'],
      ]}/></Card>
      <Card title="AI Recommendation" icon={Sparkles}>
        {verdict?<>
          <div className="recommendation"><VerdictIcon/><div><span className="eyebrow">Recommendation</span><h3>{verdict.decision}</h3>{verdict.reason&&<p>{verdict.reason}</p>}</div></div>
          {run.risk?.approval_chance_percent!=null&&<p className="sample-muted">Approval chance {run.risk.approval_chance_percent}%{run.risk.tier?` · ${run.risk.tier} risk`:''}</p>}
        </>:<p className="sample-muted" role="status">{assessment.loading?'Loading the AI assessment...'
          :isRunning(run)?'The AI committee is deliberating. This updates automatically.':'Not assessed by the AI committee yet.'}</p>}
        {run&&<div className="settings-action-buttons card-actions"><button className="secondary" onClick={onOpenAudit}><BrainCircuit size={16}/>Open AI audit</button></div>}
      </Card>
    </section>
    {assessment.loading?<Card title="Underwriter Decision" icon={UserRoundCheck}><p className="sample-muted" role="status">Loading...</p></Card>
      :<DecisionCard key={run?.assessmentId||'not-assessed'} application={a} uid={currentUid} verdict={verdict}
        onDecided={updated=>{setApp(current=>({...current,data:updated}));onChanged?.();}}/>}
    <ChainSettlement application={a} currentUid={currentUid} onSettled={refreshApplication}/>
    <FundingCard application={a} uid={currentUid} onFunded={updated=>{setApp(current=>({...current,data:updated}));onChanged?.();}}/>
    <AuditPackCard application={a} uid={currentUid}/>
  </>;
}

// The underwriter's decision: the form for the assigned underwriter, otherwise the recorded decision
// or why there is none yet.
function DecisionCard({application,uid,verdict,onDecided}){
  const suggestion=suggestedDecision(verdict,application.riskTier);
  const [outcome,setOutcome]=useState(suggestion.outcome);
  const [reason,setReason]=useState('');
  const [conditions,setConditions]=useState(suggestion.conditions.join('\n'));
  const [submitting,setSubmitting]=useState(false);
  const [error,setError]=useState('');
  const decided=application.decision;
  const blocker=decisionBlocker(application,uid);

  async function submit(event){
    event.preventDefault();
    if(!reason.trim()){setError('Give a reason for the decision.');return;}
    setSubmitting(true);setError('');
    try {
      const list=outcome==='Approved'?conditionList(conditions):[];
      onDecided(await makeDecision(application.loanApplicationId,{outcome,reason:reason.trim(),conditions:list}));
    } catch(failure){
      setError(decisionErrorMessage(failure));
    } finally {
      setSubmitting(false);
    }
  }

  return <Card title="Underwriter Decision" icon={UserRoundCheck}>
    {decided?<>
      <div className="assessment-status"><span className={`pill ${decided.outcome==='Approved'?'low':'high'}`}>{decided.outcome}</span>
        <span className="sample-muted">{formatDateTime(decided.decidedAt)}{decided.decidedBy===uid?' · by you':''}</span></div>
      <div className="callout"><strong>Reason</strong><p>{decided.reason}</p>
        {decided.conditions.length>0&&<><strong>Conditions</strong><ul>{decided.conditions.map((item,index)=><li key={index}>{item}</li>)}</ul></>}</div>
    </>:blocker?<p className="sample-muted">{blocker}</p>
    :<form className="decision-form" onSubmit={submit}>
      <div className="decision-grid" role="radiogroup" aria-label="Decision">
        {[['Approved',CircleCheckBig,'Approve'],['Declined',CircleX,'Decline']].map(([value,Icon,label])=><button type="button" key={value} role="radio" aria-checked={outcome===value}
          className={outcome===value?'decision active':'decision'} onClick={()=>setOutcome(value)}><Icon/><span>{label}</span></button>)}
      </div>
      {suggestion.basis!=='none'&&<p className="sample-muted">{suggestion.basis==='verdict'
        ?`Pre-filled from the AI recommendation (${verdict.decision}).`
        :`Pre-filled from the ${application.riskTier} risk tier, because the AI models gave no verdict.`} You make the final call.</p>}
      <label>Reason<textarea rows={3} maxLength={1000} required value={reason} onChange={event=>setReason(event.target.value)}
        placeholder="Why are you approving or declining this application?"/></label>
      {outcome==='Approved'&&<label>Conditions (optional, one per line, up to {MAX_CONDITIONS})<textarea rows={3} value={conditions}
        onChange={event=>setConditions(event.target.value)} placeholder="e.g. Six months of bank statements"/></label>}
      {error&&<p className="auth-error" role="alert">{error}</p>}
      <div className="settings-action-buttons"><button type="submit" className="primary" disabled={submitting}>
        {outcome==='Approved'?<CircleCheckBig size={16}/>:<CircleX size={16}/>}{submitting?'Recording...':outcome==='Approved'?'Approve application':'Decline application'}</button></div>
    </form>}
  </Card>;
}

// The on-chain part of the settlement: the same panel as in the Loan File's blockchain record.
function ChainSettlement({application,currentUid,onSettled}){
  const onChain=useOnChainCheck(application);
  return <section className="card lg-card">
    <OnChainPanel application={application} currentUid={currentUid} onSettled={onSettled} onChain={onChain}/>
  </section>;
}

// The payout: the bank transfers the money, the assigned underwriter records it here (POST .../funding).
function FundingCard({application,uid,onFunded}){
  const [reference,setReference]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const {funding,status,chain}=application;
  async function submit(event){
    event.preventDefault();
    setBusy(true);setError('');
    try {onFunded(await fundLoanApplication(application.loanApplicationId,reference.trim()));}
    catch(failure){setError(fundingErrorMessage(failure));}
    finally {setBusy(false);}
  }
  return <Card title="Funding" icon={WalletCards}>
    {status==='Funded'?<KeyValueGrid data={[
      ['Paid out',funding?euro(funding.amount):euro(application.loanAmount)],
      ['Date',funding?formatDateTime(funding.fundedAt):'Not recorded'],
      ['Transfer reference',funding?.reference||'None'],
    ]}/>
    :canFund(application,uid)?<form className="funding-form" onSubmit={submit}>
      <p className="sample-muted">{chain
        ?`After the bank has transferred ${euro(application.loanAmount)}, record it here. The borrower sees the loan as funded, and the payout goes on the blockchain. No money is moved by this button.`
        :'Send the decision to the blockchain first, then record the payout here.'}</p>
      <label>Transfer reference (optional)<input type="text" maxLength={140} placeholder="e.g. SEPA-1042" value={reference} onChange={event=>setReference(event.target.value)} disabled={busy}/></label>
      <div className="settings-action-buttons"><button type="submit" className={chain?'primary':'secondary'} disabled={busy}><CircleCheckBig size={16}/>{busy?'Recording the payout...':'Mark as funded'}</button></div>
    </form>
    :<p className="sample-muted">{status==='Underwriter Approved'?'The assigned underwriter records the payout here.':status==='Closed'?'This application is closed, so there is nothing to pay out.':'Available once the application is approved.'}</p>}
    {error&&<p className="auth-error" role="alert">{error}</p>}
  </Card>;
}

// The audit pack for records and auditors (GET .../audit-pack): the assigned underwriter downloads
// it once the application is decided. It includes the on-chain record once the decision is sent.
function AuditPackCard({application,uid}){
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const blocker=auditPackBlocker(application,uid);
  async function download(format){
    setBusy(format);setError('');
    try {
      saveFile(await downloadAuditPack(application.loanApplicationId,format),auditPackFileName(application.loanApplicationId,format));
    } catch(failure){
      setError(auditPackErrorMessage(failure));
    } finally {
      setBusy('');
    }
  }
  return <Card title="Audit pack" icon={Download}>
    <p className="sample-muted">The application, its status history, the lending decision and the AI committee's votes, figures and reasoning, with a SHA-256 fingerprint of the record. PDF to read, CSV for spreadsheets.</p>
    {blocker?<p className="sample-muted">{blocker}</p>:<>
      {!application.chain&&<p className="sample-muted">Tip: send the decision to the blockchain first, so the pack includes the on-chain record.</p>}
      <div className="settings-action-buttons card-actions">
        <button className="primary" disabled={!!busy} onClick={()=>download('pdf')}><Download size={16}/>{busy==='pdf'?'Preparing...':'Download PDF'}</button>
        <button className="secondary" disabled={!!busy} onClick={()=>download('csv')}><Download size={16}/>{busy==='csv'?'Preparing...':'Download CSV'}</button>
      </div>
    </>}
    {error&&<p className="auth-error" role="alert">{error}</p>}
  </Card>;
}

const preferencesKey='agentic-lender.preferences.v1';
// Account details (name, email, role) come from AL-Core; only these local preferences are stored.
const defaultPreferences={organisation:'Agentic Lender',density:'comfortable',reduceMotion:false};
function loadPreferences(){
  try {
    const saved=JSON.parse(localStorage.getItem(preferencesKey));
    if(!saved||typeof saved!=='object') return {...defaultPreferences};
    const result={...defaultPreferences};
    if(typeof saved.organisation==='string'&&saved.organisation.trim()) result.organisation=saved.organisation.trim().slice(0,80);
    if(typeof saved.reduceMotion==='boolean') result.reduceMotion=saved.reduceMotion;
    if(['comfortable','compact'].includes(saved.density)) result.density=saved.density;
    return result;
  } catch { return {...defaultPreferences}; }
}
function SettingsPage({preferences,onSave,profile}){
  const [draft,setDraft]=useState(()=>({...preferences}));
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const dirty=Object.keys(defaultPreferences).some(key=>draft[key]!==preferences[key]);
  function change(key,value){setDraft(current=>({...current,[key]:value}));setNotice('');setError('');}
  function save(event){
    event.preventDefault();
    const next={...draft,organisation:draft.organisation.trim()};
    if(!next.organisation){setError('Enter an organisation.');return;}
    try {localStorage.setItem(preferencesKey,JSON.stringify(next));}
    catch {setError('Settings could not be saved in this browser. Please try again.');return;}
    onSave(next);setDraft(next);setError('');setNotice('Settings saved in this browser.');
  }
  return <>
    <Hero eyebrow="Your account" title="Settings" subtitle="Your profile and how the workspace looks." compact/>
    <form className="settings-form" onSubmit={save}>
      <section className="settings-section" aria-labelledby="settings-profile-title">
        <div className="settings-section-title"><UserRoundCheck size={21}/><div><h2 id="settings-profile-title">Profile</h2><p>Account details from AL-Core. Organisation is saved in this browser.</p></div></div>
        <div className="settings-fields">
          <label>Full name<input name="name" value={profile?.fullName||''} placeholder="Not set" readOnly/></label>
          <label>Email address<input name="email" type="email" value={profile?.email||''} readOnly/></label>
          <label>Phone<input name="phone" value={profile?.phone||''} placeholder="Not set" readOnly/></label>
          <label>Account role<input value={profile?roleLabel(profile.role):''} readOnly/></label>
          <label>Organisation<input name="organisation" autoComplete="organization" maxLength={80} required value={draft.organisation} onChange={e=>change('organisation',e.target.value)}/></label>
        </div>
      </section>
      <section className="settings-section" aria-labelledby="settings-workspace-title">
        <div className="settings-section-title"><Settings size={21}/><div><h2 id="settings-workspace-title">Workspace</h2><p>Display and motion preferences.</p></div></div>
        <div className="settings-options">
          <fieldset className="settings-density"><legend>Table density</legend><div className="sample-segments">{['comfortable','compact'].map(value=><label key={value}><input type="radio" name="density" value={value} checked={draft.density===value} onChange={()=>change('density',value)}/><span>{value==='compact'?'Compact':'Comfortable'}</span></label>)}</div></fieldset>
          <label className="settings-toggle"><span><strong>Reduce motion</strong><small>Limit page transitions and chart animations.</small></span><input type="checkbox" role="switch" aria-label="Reduce motion" checked={draft.reduceMotion} onChange={e=>change('reduceMotion',e.target.checked)}/></label>
        </div>
      </section>
      <div className="settings-actions"><div className="settings-feedback"><span role="status">{notice||(dirty?'Unsaved changes':'All changes saved')}</span>{error&&<span role="alert">{error}</span>}</div><div className="settings-action-buttons"><button type="button" className="secondary" disabled={!dirty} onClick={()=>{setDraft({...preferences});setNotice('Changes discarded.');setError('');}}><RotateCcw size={16}/>Reset changes</button><button type="submit" className="primary" disabled={!dirty}><Save size={16}/>Save changes</button></div></div>
    </form>
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);

