import test from 'node:test';
import assert from 'node:assert/strict';
import {advance, estimatedProgress, phaseLabel, TIMINGS} from './auditAnimation.js';

const idle = {phase: 'idle', since: 0};

test('a run the page sees working grows, then blooms, then shows the results', () => {
  let state = advance(idle, 'queued', 1000);
  assert.equal(state.phase, 'growing');
  state = advance(state, 'running', 4000);
  assert.equal(state.phase, 'growing');
  assert.equal(state.since, 1000);
  state = advance(state, 'done', 9000);
  assert.deepEqual(state, {phase: 'blooming', since: 9000, wait: TIMINGS.bloom});
  assert.equal(advance(state, 'done', 9000 + TIMINGS.bloom - 1).phase, 'blooming');
  assert.equal(advance(state, 'done', 9000 + TIMINGS.bloom).phase, 'done');
});

test('a very fast run still grows for a moment before blooming, so nothing flickers', () => {
  const growing = advance(idle, 'queued', 1000);
  const tooSoon = advance(growing, 'done', 1300);
  assert.equal(tooSoon.phase, 'growing');
  assert.equal(tooSoon.wait, TIMINGS.minGrow - 300);
  assert.equal(advance(tooSoon, 'done', 1000 + TIMINGS.minGrow).phase, 'blooming');
});

test('a failed run wilts instead of blooming, then stays failed', () => {
  const growing = advance(idle, 'running', 0);
  const wilting = advance(growing, 'failed', 5000);
  assert.deepEqual(wilting, {phase: 'wilting', since: 5000, wait: TIMINGS.wilt});
  const failed = advance(wilting, 'failed', 5000 + TIMINGS.wilt);
  assert.equal(failed.phase, 'failed');
  assert.equal(advance(failed, 'failed', 99999).phase, 'failed');
});

test('a run that was already finished when the page opened shows its outcome at once', () => {
  assert.equal(advance(idle, 'done', 500).phase, 'done');
  assert.equal(advance(idle, 'failed', 500).phase, 'failed');
  assert.equal(advance(idle, null, 500).phase, 'idle');
});

test('running again after a result starts growing again', () => {
  const done = {phase: 'done', since: 100};
  assert.equal(advance(done, 'queued', 2000).phase, 'growing');
  const blooming = {phase: 'blooming', since: 100};
  assert.equal(advance(blooming, 'running', 200).phase, 'growing');
});

test('the estimated progress rises, slows down, and never claims to be finished', () => {
  assert.equal(estimatedProgress(0), 0);
  assert.equal(estimatedProgress(-5), 0);
  const early = estimatedProgress(2000);
  const later = estimatedProgress(6000);
  assert.ok(early > 0 && later > early);
  assert.equal(estimatedProgress(10 * 60 * 1000), 95);
});

test('the status line says what is happening', () => {
  assert.equal(phaseLabel('growing', 'queued'), 'Queued…');
  assert.equal(phaseLabel('growing', 'running'), 'Analyzing…');
  assert.equal(phaseLabel('blooming', 'done'), 'Assessment complete');
  assert.equal(phaseLabel('wilting', 'failed'), 'The assessment could not finish');
  assert.equal(phaseLabel('done', 'done'), '');
});
