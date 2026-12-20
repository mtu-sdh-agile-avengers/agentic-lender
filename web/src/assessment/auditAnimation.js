// Phases of the AI audit's loading animation, as plain functions (no React) so they can be tested.
//
//   idle      no run yet
//   growing   the committee is working: vines grow across the view
//   blooming  it finished: the vines burst into flower, then the results appear
//   wilting   it failed: the vines wilt instead
//   done      show the results
//   failed    show the failure (with the wilted vines, still)
//
// A run the page did not see working (it was already finished when the page opened) goes straight
// to done or failed. A run that finishes very quickly still grows for a moment, so nothing flickers.

export const TIMINGS = {minGrow: 1200, bloom: 1600, wilt: 1100};
// With reduced motion the vines do not move, but the short pauses still prevent flicker.
export const REDUCED_TIMINGS = {minGrow: 600, bloom: 500, wilt: 500};

const isRunning = (status) => status === 'queued' || status === 'running';

/**
 * The next animation state for the latest run's status.
 * @param {{phase: string, since: number}} state  current phase and when it started (ms)
 * @param {'queued'|'running'|'done'|'failed'|null} status  latest run status (null: never assessed)
 * @param {number} now  current time (ms)
 * @returns {{phase: string, since: number, wait: number|null}}  the new state, and ms until it should be checked again
 */
export function advance(state, status, now, timings = TIMINGS) {
  const {phase, since} = state;
  const stay = (wait = null) => ({phase, since, wait});
  const enter = (next, wait = null) => ({phase: next, since: now, wait});

  if (isRunning(status)) return phase === 'growing' ? stay() : enter('growing');
  if (phase === 'growing') {
    const left = since + timings.minGrow - now;
    if (left > 0) return stay(left); // keep growing a little longer
    if (status === 'done') return enter('blooming', timings.bloom);
    if (status === 'failed') return enter('wilting', timings.wilt);
    return enter('idle');
  }
  if (phase === 'blooming') {
    const left = since + timings.bloom - now;
    return left > 0 ? stay(left) : enter('done');
  }
  if (phase === 'wilting') {
    const left = since + timings.wilt - now;
    return left > 0 ? stay(left) : enter('failed');
  }
  const settled = status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'idle';
  return phase === settled ? stay() : enter(settled);
}

/**
 * An estimate of how far a run has got, in percent. The AI engine does not report progress, so
 * this rises quickly at first and slows down, never passing 95% until the run is really done.
 */
export function estimatedProgress(elapsedMs, expectedMs = 9000) {
  if (!(elapsedMs > 0)) return 0;
  return Math.min(95, Math.round(100 * (1 - Math.exp((-1.6 * elapsedMs) / expectedMs))));
}

/** The status line under the vines. */
export function phaseLabel(phase, status) {
  if (phase === 'growing') return status === 'queued' ? 'Queued…' : 'Analyzing…';
  if (phase === 'blooming') return 'Assessment complete';
  if (phase === 'wilting' || phase === 'failed') return 'The assessment could not finish';
  return '';
}
