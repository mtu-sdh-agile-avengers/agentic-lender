// Loads what the signed-in broker or underwriter works with: their applications, the unclaimed ones (brokers)
// and the people on the other side. The Dashboard, search, bell, Analytics, Brokers and Documents share it.
import {useCallback, useEffect, useRef, useState} from 'react';
import {listAllLoanApplications, listBrokers, listLoanApplications, listUnderwriters, loanErrorMessage} from '../api.js';
import {BROKER, OFFICER} from './workspace.js';

const PAGE_SIZE = 100; // AL-Core's maximum
const MAX_PAGES = 5;
const REFRESH_MS = 60000;
const EMPTY = {loading: true, error: '', applications: [], total: 0, unclaimed: [], unclaimedTotal: 0, people: []};

export function useWorkspace(role) {
  const [state, setState] = useState(EMPTY);
  const started = useRef(0); // the newest refresh
  const shown = useRef(0); // the one on screen

  const refresh = useCallback(async () => {
    if (role !== BROKER && role !== OFFICER) return;
    const run = ++started.current;
    try {
      const [mine, unclaimed, people] = await Promise.all([
        listAllLoanApplications({maxPages: MAX_PAGES}),
        role === BROKER ? listLoanApplications({unclaimedOnly: true, pageSize: PAGE_SIZE}) : {items: [], total: 0},
        // names are a nice-to-have: without them the rest still works
        (role === BROKER ? listUnderwriters() : listBrokers()).catch(() => null),
      ]);
      if (run <= shown.current) return; // something newer is on screen already
      shown.current = run;
      setState(current => ({
        loading: false, error: '', applications: mine.items, total: mine.total,
        unclaimed: unclaimed.items, unclaimedTotal: unclaimed.total, people: people ?? current.people,
      }));
    } catch (error) {
      if (run !== started.current || run <= shown.current) return; // a newer refresh is on its way
      const message = loanErrorMessage(error, 'Your applications could not be loaded. Please try again.');
      // a failed refresh in the background keeps what is on screen; the next one tries again
      setState(current => ({...current, loading: false, error: current.loading || current.error ? message : ''}));
    }
  }, [role]);

  useEffect(() => {
    setState(EMPTY); // another person signed in
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    return () => { shown.current = started.current; clearInterval(timer); }; // drops what is still on its way
  }, [refresh]);

  return {...state, refresh};
}
