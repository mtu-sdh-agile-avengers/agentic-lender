// The real blockchain part of a Loan File (ALG4-95/96/97/99): what AL-Core wrote to the
// AuditRegistry and LoanNote contracts, a button for the assigned underwriter to send the
// decision there, and a check that the record in AL-Core still matches the chain.
import React, {useCallback, useEffect, useState} from 'react';
import {CircleAlert, CircleCheckBig, CircleX, ExternalLink, Link2, RotateCcw, ShieldCheck} from 'lucide-react';
import {getSettlementVerification, settleLoanApplication} from '../api.js';
import {
  CHECK_LABELS, EVENT_LABELS, LOAN_NOTE_LABELS, canSettle, decisionRecord, explorerUrl,
  networkOf, settlementErrorMessage, verificationSummary,
} from './chain.js';
import {shortHash} from './ledger.js';

const when = (value) => new Date(value).toLocaleString('en-IE', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});

function Hash({value, href, label}) {
  if (!value) return <span className="lg-oc-none">—</span>;
  const text = <code title={value} aria-label={label ? `${label} ${value}` : value}>{shortHash(value)}</code>;
  return href ? <a href={href} target="_blank" rel="noreferrer">{text}<ExternalLink size={12} aria-hidden="true"/></a> : text;
}

const CHECK_ICONS = {verified: CircleCheckBig, changed: CircleX, missing: CircleAlert};

/** One line in the 3D block's details: where the decision sits on the real chain. */
export function OnChainDetail({chain, stageId}) {
  const record = decisionRecord(chain);
  if (!chain) return null;
  const network = networkOf(chain.chainId);
  if (stageId === 'Underwriter Approved' && record) {
    return <div className="lg-oc-detail">
      <strong><Link2 size={14}/>Anchored on {network.short}</strong>
      <dl className="lg-block-fields">
        <div><dt>AuditRegistry record</dt><dd>#{record.recordIndex}</dd></div>
        {record.tx && <div><dt>Mined in block</dt><dd>{record.tx.blockNumber}</dd></div>}
        {record.tx && <div><dt>Transaction</dt><dd><Hash value={record.tx.txHash} href={explorerUrl(chain.chainId, 'tx', record.tx.txHash)}/></dd></div>}
        <div><dt>Hash in AuditRegistry</dt><dd><Hash value={record.docHash}/></dd></div>
      </dl>
    </div>;
  }
  if (stageId === 'Funded' && chain.tokenId) {
    return <div className="lg-oc-detail">
      <strong><Link2 size={14}/>Loan note #{chain.tokenId} on {network.short}</strong>
      <p>{LOAN_NOTE_LABELS[chain.loanStatus] || chain.loanStatus}. The LoanNote contract holds the loan as an ERC-721 token in the bank's wallet.</p>
    </div>;
  }
  return null;
}

/** Checks the application's on-chain records through AL-Core; again whenever they change. */
export function useOnChainCheck(application) {
  const chain = application.chain ?? null;
  const [state, setState] = useState({check: null, busy: false, error: ''});
  const id = application.loanApplicationId;

  const verify = useCallback(async () => {
    setState((current) => ({...current, busy: true, error: ''}));
    try {
      const check = await getSettlementVerification(id);
      setState({check, busy: false, error: ''});
    } catch (e) {
      setState((current) => ({...current, busy: false, error: settlementErrorMessage(e)}));
    }
  }, [id]);

  const settled = Boolean(chain);
  const chainKey = JSON.stringify(chain?.auditEntries?.map((e) => e.docHash) ?? []);
  useEffect(() => {
    if (settled) verify();
    else setState({check: null, busy: false, error: ''});
  }, [settled, chainKey, verify]);

  return {...state, verify};
}

export function OnChainPanel({application, currentUid, onSettled, onChain}) {
  const chain = application.chain ?? null;
  const record = decisionRecord(chain);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const {check, verify} = onChain;

  async function settle() {
    setBusy('settle');
    setError('');
    try {
      await settleLoanApplication(application.loanApplicationId);
      await onSettled?.();
    } catch (e) {
      setError(settlementErrorMessage(e));
    } finally {
      setBusy('');
    }
  }

  const verifying = onChain.busy;
  const shownError = error || onChain.error;
  const officer = application.bankOfficerId === currentUid;
  const missing = check?.entries?.some((entry) => entry.status === 'missing');
  const showSettle = canSettle(application, currentUid) || (officer && missing);
  const summary = verificationSummary(check);
  const network = chain ? networkOf(chain.chainId) : null;
  const byIndex = Object.fromEntries((check?.entries ?? []).map((entry) => [entry.recordIndex, entry]));

  return <section className="lg-onchain" aria-labelledby="lg-onchain-title">
    <header className="lg-oc-head">
      <div>
        <h3 id="lg-onchain-title"><Link2 size={17}/>On the blockchain</h3>
        <p>{chain
          ? <>The underwriter's decision is anchored on <strong>{network.name}</strong> (chain ID {chain.chainId}). AuditRegistry keeps its SHA-256{chain.tokenId ? ', and LoanNote holds the loan as a token in the bank\'s wallet' : ''}. No personal data is on-chain.</>
          : <>Not on the blockchain yet. When the underwriter sends the decision, AL-Core records its SHA-256 in the AuditRegistry contract and, for an approval, issues a LoanNote token (ERC-721) to the bank.</>}</p>
      </div>
      <div className="lg-oc-actions">
        {chain && <button className="secondary" onClick={verify} disabled={Boolean(busy) || verifying}><ShieldCheck size={16}/>{verifying ? 'Checking…' : 'Verify on chain'}</button>}
        {showSettle && <button className="primary" onClick={settle} disabled={Boolean(busy) || verifying}>
          {missing ? <RotateCcw size={16}/> : <Link2 size={16}/>}{busy === 'settle' ? 'Sending…' : missing ? 'Send again' : 'Send decision to the blockchain'}
        </button>}
      </div>
    </header>

    {!chain && !showSettle && <p className="lg-oc-muted">{!application.decision
      ? 'The decision is sent once the underwriter has approved or declined the application.'
      : 'Only the underwriter assigned to this application can send it.'}</p>}

    {chain && <>
      <dl className="lg-oc-facts">
        <div><dt>AuditRegistry</dt><dd><Hash value={chain.registryAddress} href={explorerUrl(chain.chainId, 'address', chain.registryAddress)}/></dd></div>
        <div><dt>LoanNote</dt><dd><Hash value={chain.loanNoteAddress} href={explorerUrl(chain.chainId, 'address', chain.loanNoteAddress)}/></dd></div>
        <div><dt>Loan note</dt><dd>{chain.tokenId
          ? <>#{chain.tokenId} · {LOAN_NOTE_LABELS[chain.loanStatus] || chain.loanStatus}</>
          : record?.event === 'declined' ? 'None: declined applications get no token' : '—'}</dd></div>
        <div><dt>Application reference</dt><dd><Hash value={chain.applicationRef} label="keccak256 of the application ID"/></dd></div>
      </dl>

      <ol className="lg-oc-records">
        {chain.auditEntries.map((entry) => {
          const result = byIndex[entry.recordIndex];
          const Icon = result ? CHECK_ICONS[result.status] : null;
          return <li key={entry.recordIndex} className={result ? result.status : ''}>
            <div className="lg-oc-record-head">
              <strong>Record #{entry.recordIndex} · {EVENT_LABELS[entry.event] || entry.event}</strong>
              <span>{entry.tx ? `Mined in block ${entry.tx.blockNumber} · ` : ''}{when(entry.recordedAt)}</span>
              {result && <span className={`lg-oc-check ${result.status}`}><Icon size={14}/>{CHECK_LABELS[result.status]}</span>}
            </div>
            <dl className="lg-oc-hashes">
              <div><dt>Transaction</dt><dd><Hash value={entry.tx?.txHash} href={explorerUrl(chain.chainId, 'tx', entry.tx?.txHash)}/></dd></div>
              <div><dt>Hash in AuditRegistry</dt><dd><Hash value={result?.onChainHash ?? entry.docHash}/></dd></div>
              {result?.currentHash && <div className={result.currentHash !== result.onChainHash ? 'bad' : ''}>
                <dt>Record in AL-Core now</dt><dd><Hash value={result.currentHash}/></dd></div>}
            </dl>
          </li>;
        })}
      </ol>

      {chain.loanTxs?.length > 0 && <p className="lg-oc-muted">Loan note transaction{chain.loanTxs.length === 1 ? '' : 's'}: {chain.loanTxs.map((tx, i) => <React.Fragment key={tx.txHash}>
        {i > 0 && ', '}<Hash value={tx.txHash} href={explorerUrl(chain.chainId, 'tx', tx.txHash)}/> (block {tx.blockNumber})</React.Fragment>)}</p>}
    </>}

    {summary && <div className={`lg-verdict ${summary.tone === 'ok' ? 'ok' : summary.tone === 'warn' ? 'busy' : summary.tone === 'bad' ? 'bad' : 'busy'}`} role="status" aria-live="polite">
      {summary.tone === 'ok' ? <ShieldCheck size={20}/> : summary.tone === 'bad' ? <CircleX size={20}/> : <CircleAlert size={20}/>}
      <p>{summary.text}</p>
    </div>}
    {shownError && <p className="auth-error" role="alert">{shownError}</p>}
  </section>;
}
