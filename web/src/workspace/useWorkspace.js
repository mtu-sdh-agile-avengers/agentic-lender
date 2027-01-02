// Loads what the signed-in broker or underwriter works with: their applications, the unclaimed ones (brokers)
// and the people on the other side. The Dashboard, search, bell, Analytics, Brokers and Documents share it.
import {useCallback, useEffect, useRef, useState} from 'react';
import {listBrokers, listLoanApplications, listUnderwriters, loanErrorMessage} from '../api.js';
import {BROKER, OFFICER} from './workspace.js';

const PAGE_SIZE = 100; // AL-Core's maximum
const MAX_PAGES = 5;
const REFRESH_MS = 60000;
const EMPTY = {loading: true, error: '', applications: [], total: 0, unclaimed: [], unclaimedTotal: 0, people: []};

async function loadAll(params) {
  const first = await listLoanApplications({...params, page: 1, pageSize: PAGE_SIZE});
  const pages = Math.min(first.totalPages, MAX_PAGES);
  const rest = await Promise.all(Array.from({length: Math.max(0, pages - 1)},
    (_, index) => listLoanApplications({...params, page: index + 2, pageSize: PAGE_SIZE})));
  return {items: [first, ...rest].flatMap(page => page.items), total: first.total};
}

export function useWorkspace(role) {
  const [state, setState] = useState(EMPTY);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    if (role !== BROKER && role !== OFFICER) return;
    const run = ++latest.current;
    try {
      const [mine, unclaimed, people] = await Promise.all([
        loadAll({}),
        role === BROKER ? listLoanApplications({unclaimedOnly: true, pageSize: PAGE_SIZE}) : {items: [], total: 0},
        // names are a nice-to-have: without them the rest still works
        (role === BROKER ? listUnderwriters() : listBrokers()).catch(() => null),
      ]);
      if (run !== latest.current) return; // a newer refresh has started
      setState(current => ({
        loading: false, error: '', applications: mine.items, total: mine.total,
        unclaimed: unclaimed.items, unclaimedTotal: unclaimed.total, people: people ?? current.people,
      }));
    } catch (error) {
      if (run !== latest.current) return;
      const message = loanErrorMessage(error, 'Your applications could not be loaded. Please try again.');
      // a failed refresh in the background keeps what is on screen; the next one tries again
      setState(current => ({...current, loading: false, error: current.loading || current.error ? message : ''}));
    }
  }, [role]);

  useEffect(() => {
    setState(EMPTY); // another person signed in
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    return () => { latest.current++; clearInterval(timer); };
  }, [refresh]);

  return {...state, refresh};
}
