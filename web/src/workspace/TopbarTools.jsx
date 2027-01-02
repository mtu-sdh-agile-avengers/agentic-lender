// The search box and the bell at the top of every page.
import React, {useEffect, useId, useMemo, useRef, useState} from 'react';
import {Bell, Search} from 'lucide-react';
import {euro} from '../ui.jsx';
import {BROKER, searchWorkspace, timeAgo} from './workspace.js';

// Closes a popover on Escape and on a click or focus outside of it.
function useDismiss(ref, open, close) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!ref.current?.contains(event.target)) closeRef.current(); };
    const escape = event => { if (event.key === 'Escape') closeRef.current(); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, ref]);
}

// `problem`: why there is nothing to search, when the profile or the applications could not be loaded
export function GlobalSearch({workspace, role, onOpen, problem}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef(null);
  const listId = useId();
  const results = useMemo(() => searchWorkspace(workspace, query), [workspace, query]);
  useDismiss(ref, open, () => setOpen(false));
  const shown = open && Boolean(query.trim());
  const people = role === BROKER ? 'underwriters' : 'brokers';

  function choose(result) {
    setOpen(false);
    setQuery('');
    onOpen(result.kind === 'loan' ? {page: 'loan', id: result.id} : {page: 'people', id: result.id});
  }
  function onKeyDown(event) {
    if (!shown || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(index => (index + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[Math.min(active, results.length - 1)]);
    }
  }

  return <div className="search" ref={ref}>
    <Search size={18}/>
    <input type="text" role="combobox" aria-label={`Search applications and ${people}`} aria-expanded={shown} aria-controls={listId}
      aria-autocomplete="list" aria-activedescendant={shown && results.length ? `${listId}-${Math.min(active, results.length - 1)}` : undefined}
      placeholder={`Search by borrower, county, address or ${people.slice(0, -1)}...`} value={query}
      onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown}/>
    {shown && <div className="popover search-results">
      <ul role="listbox" id={listId} aria-label="Search results">{results.map((result, index) => <li key={`${result.kind}-${result.id}`}
        id={`${listId}-${index}`} role="option" aria-selected={index === Math.min(active, results.length - 1)}
        onMouseEnter={() => setActive(index)} onClick={() => choose(result)}>
        <strong>{result.title}</strong>
        <span>{result.kind === 'loan'
          ? `${result.id.slice(0, 8)} · ${euro(result.application.loanAmount)} · ${result.application.status}${!result.application.brokerId ? ' · unclaimed' : ''}`
          : `${role === BROKER ? 'Underwriter' : 'Broker'} · ${result.person.email}`}</span>
      </li>)}</ul>
      {!results.length && <p role="status">{problem || (workspace.loading ? 'Loading your applications...' : `Nothing found for "${query.trim()}".`)}</p>}
    </div>}
  </div>;
}

export function NoticeList({items, onOpen}) {
  return <ul className="notice-list">{items.map(item => <li key={item.id}>
    <button onClick={() => onOpen(item.target)}>
      <i className={`dot ${item.tone}`}/>
      <span><strong>{item.title}</strong><small>{item.text}</small></span>
      {item.at && <time dateTime={item.at}>{timeAgo(item.at)}</time>}
    </button>
  </li>)}</ul>;
}

export function NotificationBell({items, loading, problem, onOpen, onShow}) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useDismiss(ref, open, () => setOpen(false));
  const urgent = items.filter(item => item.urgent).length;
  return <div className="bell" ref={ref}>
    <button className={`icon-btn${urgent ? ' has-news' : ''}`} aria-label={urgent ? `Notifications, ${urgent} to act on` : 'Notifications'}
      aria-expanded={open} onClick={() => { if (!open) onShow?.(); setOpen(!open); }}><Bell/></button>
    {open && <section className="popover bell-panel" aria-label="Notifications">
      <h2>Notifications</h2>
      {items.length
        ? <NoticeList items={items} onOpen={target => { setOpen(false); onOpen(target); }}/>
        : <p role="status">{problem || (loading ? 'Loading...' : 'You are all caught up.')}</p>}
    </section>}
  </div>;
}
