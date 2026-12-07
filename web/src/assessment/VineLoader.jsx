// The AI audit's loading animation (SVG + CSS): vines grow across the view while the AI committee
// works, burst into flower when it finishes, or wilt when it fails. The phases and their timing
// live in auditAnimation.js. With reduced motion (the `reduced` prop, from useReducedMotion in
// ../reducedMotion.js) the vines are drawn still, without sway or growth, and flowers only fade in.
import React, {useEffect, useRef, useState} from 'react';
import {advance, estimatedProgress, phaseLabel, REDUCED_TIMINGS, TIMINGS} from './auditAnimation.js';
import './vineLoader.css';

// ---------------------------------------------------------------------------
// Drawing: three vines made of cubic Bézier segments, in a 600 × 230 view
// ---------------------------------------------------------------------------
const point = ([p0, p1, p2, p3], t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
};
const angle = ([p0, p1, p2, p3], t) => {
  const u = 1 - t;
  const d = [0, 1].map((k) => 3 * u * u * (p1[k] - p0[k]) + 6 * u * t * (p2[k] - p1[k]) + 3 * t * t * (p3[k] - p2[k]));
  return (Math.atan2(d[1], d[0]) * 180) / Math.PI;
};

const VINE_SHAPES = [
  // [segments, stroke width, when it starts growing (0-1 of the overall progress)]
  [[[[0, 178], [90, 122], [170, 212], [260, 152]], [[260, 152], [330, 107], [400, 177], [470, 122]], [[470, 122], [520, 87], [560, 97], [596, 74]]], 4.5, 0],
  [[[[0, 60], [80, 92], [150, 22], [230, 57]], [[230, 57], [300, 87], [350, 32], [420, 50]]], 3.5, 0.12],
  [[[[0, 208], [70, 218], [110, 188], [170, 198]], [[170, 198], [230, 208], [260, 183], [320, 193]]], 3, 0.24],
];

// The layout is drawn 620 wide and stretched sideways, so the vines reach across a wide card;
// leaves and flowers are placed on the stretched curves, so they keep their shape.
const SX = 1.5;
const VIEW_WIDTH = 620 * SX;
const stretch = ([x, y]) => [Math.round(x * SX), y];

const VINES = VINE_SHAPES.map(([rawSegments, width, start]) => {
  const segments = rawSegments.map((segment) => segment.map(stretch));
  const d = `M${segments[0][0].join(' ')}${segments.map(([, a, b, c]) => ` C${a.join(' ')} ${b.join(' ')} ${c.join(' ')}`).join('')}`;
  // two leaves per segment, on alternate sides, each appearing once the vine has grown past it
  const leaves = segments.flatMap((segment, s) => [[0.35, 1], [0.75, -1]].map(([t, side]) => {
    const [x, y] = point(segment, t);
    return {x, y, angle: angle(segment, t) - side * 55, at: (s + t) / segments.length};
  }));
  const [ex, ey] = segments[segments.length - 1][3];
  const tendril = `M${ex} ${ey} c7 -9 18 -9 17 0 c-1 7 -10 8 -10 2`;
  return {d, width, start, leaves, tendril};
});

const LEAF = 'M0 0 C6 -7 17 -7 24 0 C17 7 6 7 0 0 Z';
const PETALS = 6;
// [x, y, how far along its vine (0-1)]: when the run finishes, each flower opens once its vine has
// grown to it, so they open one after another along the vines
const FLOWERS = [[260, 152, 0.33], [470, 122, 0.67], [590, 76, 1], [230, 57, 0.5], [420, 50, 1], [320, 193, 1]]
  .map(([x, y, at], f) => ({position: stretch([x, y]), delay: at * 0.55 + f * 0.03}));

// How much of a vine is drawn for the overall progress (0-1).
const drawnFor = (progress, start) => Math.max(0, Math.min(1, (progress - start) / (1 - start)));

// ---------------------------------------------------------------------------
// Runs started from this browser whose outcome has not been shown yet. A run can finish before
// the audit page opens (an automatic decline takes a fraction of a second); its animation still
// plays once, so pressing "Run" always ends in a bloom or a wilt rather than a sudden result.
// ---------------------------------------------------------------------------
const unshownRuns = new Set();
export function rememberStartedRun(assessmentId) { if (assessmentId) unshownRuns.add(assessmentId); }

// ---------------------------------------------------------------------------
// State: which phase the animation is in for the latest run's status
// ---------------------------------------------------------------------------
/**
 * @param {'queued'|'running'|'done'|'failed'|null|undefined} status  the latest run's status; undefined while loading
 * @param {boolean} reduced
 * @param {string} [assessmentId]  the latest run, to replay a run started here that finished unseen
 * @param {{from: (string|null)}|null} [launch]  set while this page starts a run, until its outcome is
 *   loaded. AL-Core can take seconds to answer (it waits for the AI engine), so the vines grow from
 *   the click. `from` is the run that was shown before.
 */
export function useAuditAnimation(status, reduced, assessmentId, launch = null) {
  const timings = reduced ? REDUCED_TIMINGS : TIMINGS;
  // from: while growing for a run started here, the run that was shown before it
  const [state, setState] = useState({phase: 'idle', since: 0, from: undefined});
  // if that earlier run is still the latest once the request is over, no new run was started (the
  // request was refused): the vines simply go, with no bloom or wilt for the old result
  const noNewRun = state.phase === 'growing' && state.from !== undefined && (assessmentId ?? null) === state.from;
  const current = launch ? 'queued' : noNewRun ? null : status;
  // a run started here that already finished: grow briefly from now, then bloom or wilt
  const replay = Boolean(assessmentId && unshownRuns.has(assessmentId))
    && (current === 'done' || current === 'failed') && state.phase === 'idle';
  useEffect(() => {
    if (replay) setState({phase: 'growing', since: performance.now(), from: undefined});
  }, [replay]);
  useEffect(() => {
    if (assessmentId && (state.phase === 'done' || state.phase === 'failed')) unshownRuns.delete(assessmentId);
  }, [assessmentId, state.phase]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (replay) return undefined; // the effect above starts the replay
    const next = advance(state, current, performance.now(), timings);
    if (next.phase !== state.phase || next.since !== state.since) {
      const from = next.phase !== 'growing' ? undefined : launch ? launch.from : state.from;
      setState({phase: next.phase, since: next.since, from});
      return undefined;
    }
    if (next.wait === null) return undefined;
    const timer = setTimeout(() => setTick((value) => value + 1), next.wait);
    return () => clearTimeout(timer);
  }, [current, state, tick, timings, replay, launch]);
  // until the effects above catch up, show what is about to happen rather than flash the old state
  const working = current === 'queued' || current === 'running';
  if (replay || (working && state.phase !== 'growing')) return {phase: 'growing', since: performance.now()};
  return state;
}

// ---------------------------------------------------------------------------
// The loader
// ---------------------------------------------------------------------------
/**
 * @param {object} props
 * @param {'growing'|'blooming'|'wilting'|'failed'} props.phase
 * @param {string} [props.status]  the run's status, for the label ("Queued…" / "Analyzing…")
 * @param {number} [props.since]  when growing started (performance.now() ms), for the estimate
 * @param {boolean} [props.showProgress]  show the estimated percentage (default true)
 * @param {boolean} [props.compact]  a smaller version, e.g. above a failure message
 */
export function VineLoader({phase, status, since = 0, reduced, showProgress = true, compact = false}) {
  const [time, setTime] = useState(() => performance.now());
  const grown = useRef(0); // how far the vines had grown, so a failure wilts them where they stopped
  useEffect(() => {
    if (phase !== 'growing') return undefined;
    const timer = setInterval(() => setTime(performance.now()), 250);
    return () => clearInterval(timer);
  }, [phase]);

  const percent = phase === 'growing' ? estimatedProgress(time - since) : phase === 'blooming' ? 100 : null;
  // the vines follow the estimate while growing, finish when blooming, and stop where they were when
  // wilting (the separate, compact failed view shows them fully grown and dry)
  const progress = reduced || phase === 'blooming' || phase === 'failed' ? 1
    : phase === 'growing' ? 0.08 + 0.92 * (percent / 100)
    : grown.current || 0.4;
  useEffect(() => { if (phase === 'growing') grown.current = progress; });
  const label = phaseLabel(phase, status);
  const bad = phase === 'wilting' || phase === 'failed';

  return <div className={`al-vines is-${phase}${reduced ? ' is-still' : ''}${compact ? ' is-compact' : ''}`}>
    <svg viewBox={`0 0 ${VIEW_WIDTH + 20} 236`} aria-hidden="true" focusable="false">
      <g className="al-vines-sway">
        {VINES.map((vine, v) => {
          const drawn = drawnFor(progress, vine.start);
          return <g key={v}>
            <path className={`al-vine${drawn > 0 ? '' : ' unstarted'}`} d={vine.d} pathLength="1" strokeWidth={vine.width} style={{'--drawn': drawn}}/>
            {vine.leaves.map((leaf, l) => <g key={l} transform={`translate(${leaf.x.toFixed(1)} ${leaf.y.toFixed(1)}) rotate(${leaf.angle.toFixed(1)})`}>
              <path className={`al-leaf${drawn >= leaf.at ? ' on' : ''}`} d={LEAF} style={{'--at': leaf.at.toFixed(2)}}/>
            </g>)}
            <path className={`al-tendril${drawn >= 0.98 ? ' on' : ''}`} d={vine.tendril} pathLength="1"/>
          </g>;
        })}
      </g>
      <g className="al-flowers">
        {FLOWERS.map(({position: [x, y], delay}, f) => <g key={f} transform={`translate(${x} ${y})`}>
          <g className="al-flower" style={{'--delay': `${delay.toFixed(2)}s`}}>
            {Array.from({length: PETALS}, (_, p) => <ellipse key={p} className="al-petal" cx="0" cy="-11" rx="6.5" ry="11"
              transform={`rotate(${(360 / PETALS) * p})`}/>)}
            <circle className="al-core" r="5.5"/>
          </g>
        </g>)}
      </g>
    </svg>
    {label && <p className={`al-vines-status${bad ? ' bad' : ''}`} role="status" aria-live="polite">
      <strong>{label}</strong>
      {showProgress && percent !== null && phase === 'growing' && <span className="al-vines-progress"
        title="An estimate: the AI engine does not report its progress">about {percent}%</span>}
    </p>}
  </div>;
}
