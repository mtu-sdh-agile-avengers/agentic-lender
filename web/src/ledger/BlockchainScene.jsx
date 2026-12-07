// The 3D scene of <BlockchainStages> (ALG4-108), drawn as a growing plant. Loaded on demand:
// three.js is big.
//
// A stem grows out of the soil, and each stage is a node on it: a seed pod carrying the stage's
// icon, held by two leaves. When a stage is reached, the stem grows on from the tip of the last
// node and the new node sprouts there: the pod swells and its leaves unfurl. The plant sways a
// little in the breeze. A stage in progress is a pulsing bud; the last stage blossoms when the
// loan is funded. A failed stage wilts: the stem to it snaps, its leaves droop and brown, and the
// growth after it dries out. When the stage recovers, it all greens up again.
//
// Performance (aim: 60 fps on mid-range hardware): standard materials (no glass transmission, no
// reflections), stems grown by draw range instead of new geometry, one instanced mesh for all the
// small stem leaves and one for the pollen, lighter geometry on phones, and a performance monitor
// that lowers the resolution and drops the bloom pass when frames slow down.
// Reduced motion: no sway, pollen or growth; every stage is shown in its final state at once.
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {Canvas, useFrame, useThree} from '@react-three/fiber';
import {Html, Line, PerformanceMonitor} from '@react-three/drei';
import {Bloom, EffectComposer, Vignette} from '@react-three/postprocessing';
import {RotateCcw} from 'lucide-react';
import {STATUS_LABELS} from './stages.js';

// ---------------------------------------------------------------------------
// Look: greens, with the brand's warm accent for buds and blossoms.
// "forest": deep brand green at night, glowing. "mist": the site's light surfaces.
// Keep the status colours in sync with the --bs-* variables in stages.css.
// ---------------------------------------------------------------------------
const THEMES = {
  forest: {
    bg: '#10291b', ground: '#173a26', soil: '#4a3424', soilDark: '#35251a', pot: '#b96f4a',
    stem: '#6aaa5f', stemDry: '#7a6f4e', ghost: '#7fae90',
    success: '#62d68f', processing: '#f2a65e', pending: '#8fb09c', failed: '#f07a68', dead: '#8a7f5c',
    leaf: '#4fae6a', leafYoung: '#9be39a', pod: '#e8f6ea', petal: '#ed8750', petalCore: '#ffd27a', pollen: '#ffe9a8',
    ambient: 0.75, sky: '#d2f2dd', groundLight: '#24472f', hemi: 0.9, sun: 1.5, sunColor: '#ffe6c4',
    emissive: 0.55, iconGlow: 1.6, bloom: 0.6, vignette: 0.42, additive: true,
  },
  mist: {
    bg: '#e6f3ec', ground: '#d3e8da', soil: '#8b6a4c', soilDark: '#73563d', pot: '#b96f4a',
    stem: '#3f8547', stemDry: '#a39a7c', ghost: '#9db8a6',
    success: '#2b7f46', processing: '#b0592a', pending: '#7d988a', failed: '#b9473c', dead: '#a8a088',
    leaf: '#3e9a5c', leafYoung: '#7cc98e', pod: '#ffffff', petal: '#ed8750', petalCore: '#f4b942', pollen: '#f4c45a',
    ambient: 1.0, sky: '#ffffff', groundLight: '#cfe3d6', hemi: 0.55, sun: 1.0, sunColor: '#fff3e0',
    emissive: 0.12, iconGlow: 0.8, bloom: 0.18, vignette: 0.12, additive: false,
  },
};

const COLOR_KEYS = ['ground', 'soil', 'soilDark', 'pot', 'stem', 'stemDry', 'ghost', 'success', 'processing', 'pending',
  'failed', 'dead', 'leaf', 'leafYoung', 'pod', 'petal', 'petalCore', 'pollen'];

function makePalette(name) {
  const theme = THEMES[name] ? name : 'forest';
  const raw = THEMES[theme];
  const pal = {...raw, name: theme};
  for (const key of COLOR_KEYS) pal[key] = new THREE.Color(raw[key]);
  return pal;
}

// Our own clock: react-three-fiber resets its clock whenever rendering pauses (off screen).
const now = () => performance.now() / 1000;
const MAX_DELTA = 0.05;

const POD = 0.55; // seed pod radius
const STEM_DROP = 0.75; // the stem runs this far below each pod
const NODE_SIZE = 1.8; // footprint of a node (pod and leaves), for framing
const SPACING = 2.85;
const V_SPACING = 2.7;
const ROW_TURN = 0.3; // the row recedes to the right
const SOIL_GAP = 1.5; // the soil sits this far before the first node
const FLOOR_Y = -1.3;

// timings (seconds)
const GROW_TIME = 0.8; // a stem segment growing to the next node
const SPROUT_TIME = 0.65; // a node swelling and unfurling
const SHRINK_TIME = 0.45; // stepping back
const WILT_TIME = 0.9;
const DRY_TIME = 0.7;
const BLOOM_TIME = 1.2;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t) => { const c = 1.5; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
// pseudo-random but stable per index
const rand = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const reachedStatus = (status) => status === 'success' || status === 'processing' || status === 'failed';

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------
const circle = (r, n = 40) => Array.from({length: n + 1}, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return [r * Math.cos(a), r * Math.sin(a), 0];
});

/** Engraved icons, as polylines in the pod's face (about 0.5 units across). */
const ICONS = {
  document: [
    [[-0.18, 0.25, 0], [0.08, 0.25, 0], [0.18, 0.15, 0], [0.18, -0.25, 0], [-0.18, -0.25, 0], [-0.18, 0.25, 0]],
    [[0.08, 0.25, 0], [0.08, 0.15, 0], [0.18, 0.15, 0]],
    [[-0.1, 0.06, 0], [0.1, 0.06, 0]], [[-0.1, -0.04, 0], [0.1, -0.04, 0]], [[-0.1, -0.14, 0], [0.04, -0.14, 0]],
  ],
  chip: [
    [[-0.17, -0.17, 0], [0.17, -0.17, 0], [0.17, 0.17, 0], [-0.17, 0.17, 0], [-0.17, -0.17, 0]],
    [[-0.08, -0.08, 0], [0.08, -0.08, 0], [0.08, 0.08, 0], [-0.08, 0.08, 0], [-0.08, -0.08, 0]],
  ],
  shield: [
    [[0, 0.27, 0], [0.21, 0.19, 0], [0.19, -0.04, 0], [0, -0.27, 0], [-0.19, -0.04, 0], [-0.21, 0.19, 0], [0, 0.27, 0]],
    [[-0.09, 0.0, 0], [-0.02, -0.08, 0], [0.11, 0.08, 0]],
  ],
  coin: [circle(0.25), [[0.08, 0.1, 0], [-0.02, 0.1, 0], [-0.08, 0.04, 0], [-0.08, -0.04, 0], [-0.02, -0.1, 0], [0.08, -0.1, 0]], [[-0.13, 0.0, 0], [0.04, 0.0, 0]]],
  hex: [circle(0.25, 6)],
};

/** A leaf in the XY plane: base at the origin, tip up +Y, cupped along its width. */
function leafGeometry(length, width, cup = 0.9) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(width * 0.9, length * 0.18, width * 0.75, length * 0.72, 0, length);
  shape.bezierCurveTo(-width * 0.75, length * 0.72, -width * 0.9, length * 0.18, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape, 10);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i) / length;
    position.setZ(i, x * x * cup - y * y * 0.12); // cup across, curl the tip back a little
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Positions of the nodes: a gently rising and falling vine, shifted to leave room for the soil. */
function layout(n, vertical) {
  return Array.from({length: n}, (_, i) => (vertical
    ? new THREE.Vector3(i % 2 ? 0.32 : -0.32, -(i - (n - 1) / 2) * V_SPACING - 0.7, 0)
    : new THREE.Vector3((i - (n - 1) / 2) * SPACING + SOIL_GAP * 0.42, i % 2 ? 0.18 : -0.05, 0)));
}

const attachPoint = (p) => new THREE.Vector3(p.x, p.y - STEM_DROP, p.z);

/** Where the stem starts: the soil on the floor, or a hanging planter above the first node on phones. */
function rootPoint(positions, vertical) {
  const first = positions[0];
  return vertical ? new THREE.Vector3(first.x + 0.32, first.y + 1.95, 0) : new THREE.Vector3(first.x - SOIL_GAP, FLOOR_Y + 0.12, 0);
}

/** One stem segment per node: from the soil (or the node before) to just under this node's pod. */
function stemCurves(positions, root, vertical) {
  return positions.map((p, k) => {
    const start = k === 0 ? root.clone() : attachPoint(positions[k - 1]);
    const end = attachPoint(p);
    const chord = end.clone().sub(start);
    const length = chord.length();
    const dir = chord.normalize();
    const arch = vertical
      ? new THREE.Vector3((k % 2 ? -1 : 1) * 0.55, 0, 0.12)
      : new THREE.Vector3(0, 0.42 + 0.08 * (k % 2), k % 2 ? -0.18 : 0.18);
    if (k === 0) arch.set(vertical ? 0.9 : 0, vertical ? 0.7 : 0.95, 0.1); // rises out of the soil, or spills over the pot's rim
    return new THREE.CubicBezierCurve3(start, start.clone().addScaledVector(dir, length * 0.3).add(arch),
      end.clone().addScaledVector(dir, -length * 0.3).add(arch), end);
  });
}

/** A tube along the curve that tapers from its start to its end. */
function stemGeometry(curve, radius, tubular, radial) {
  const geometry = new THREE.TubeGeometry(curve, tubular, radius, radial, false);
  const position = geometry.attributes.position;
  const centre = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let j = 0; j <= tubular; j++) {
    curve.getPointAt(j / tubular, centre);
    const scale = THREE.MathUtils.lerp(1, 0.8, j / tubular);
    for (let r = 0; r <= radial; r++) {
      const index = j * (radial + 1) + r;
      v.fromBufferAttribute(position, index).sub(centre).multiplyScalar(scale).add(centre);
      position.setXYZ(index, v.x, v.y, v.z);
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}

// ---------------------------------------------------------------------------
// Growth: each frame, every stage moves a little towards where it should be. A stage only grows
// once the node before it has sprouted, so new growth always comes from the tip of the stem; it
// only shrinks back once the stage after it has gone. A stage that failed first grows, then wilts;
// the stages after it dry out one after another.
// ---------------------------------------------------------------------------
function createPlant(n) {
  const zeros = () => new Array(n).fill(0);
  return {grow: zeros(), sprout: zeros(), open: zeros(), wilt: zeros(), dry: zeros(), bloom: zeros(), kept: new Array(n).fill(false)};
}

function stepPlant(plant, stages, appearAt, t, delta, reduced) {
  const n = stages.length;
  const started = appearAt !== null && t >= appearAt;
  const failIndex = stages.findIndex((stage) => stage.status === 'failed');
  const move = (value, target, up, down) => (target > value ? Math.min(target, value + up) : Math.max(target, value - down));

  for (let i = 0; i < n; i++) {
    const status = stages[i].status;
    const dead = failIndex >= 0 && i > failIndex;
    // growth that already happened stays (dried out) behind a failure; stepping back removes it
    if (!dead && !reachedStatus(status)) plant.kept[i] = false;
    const grown = started && (reachedStatus(status) || (dead && plant.kept[i]));
    const target = {
      grow: grown ? 1 : 0,
      open: status === 'processing' ? 0.55 : grown ? 1 : 0.15,
      wilt: status === 'failed' ? 1 : 0,
      dry: dead ? 1 : 0,
      bloom: i === n - 1 && status === 'success' ? 1 : 0,
    };
    if (reduced) {
      plant.grow[i] = target.grow;
      plant.sprout[i] = target.grow;
      plant.open[i] = target.open;
      plant.wilt[i] = target.wilt;
      plant.dry[i] = target.dry;
      plant.bloom[i] = target.bloom;
    } else {
      const tipReady = i === 0 || plant.sprout[i - 1] >= 0.6;
      const nextGone = i === n - 1 || plant.grow[i + 1] <= 0;
      if (target.grow > plant.grow[i] && tipReady) plant.grow[i] = move(plant.grow[i], 1, delta / GROW_TIME, 0);
      else if (target.grow < plant.grow[i] && nextGone) plant.grow[i] = move(plant.grow[i], 0, 0, delta / SHRINK_TIME);
      const sproutTarget = plant.grow[i] >= 0.85 ? target.grow : 0;
      plant.sprout[i] = move(plant.sprout[i], sproutTarget, delta / SPROUT_TIME, delta / SHRINK_TIME);
      plant.open[i] = THREE.MathUtils.damp(plant.open[i], target.open, 3, delta);
      const canWilt = plant.sprout[i] >= 0.99;
      plant.wilt[i] = move(plant.wilt[i], canWilt ? target.wilt : 0, delta / WILT_TIME, delta / (WILT_TIME * 0.8));
      const canDry = failIndex >= 0 && plant.wilt[failIndex] >= 0.6 && (i === failIndex + 1 || plant.dry[i - 1] >= 0.5);
      plant.dry[i] = move(plant.dry[i], canDry ? target.dry : 0, delta / DRY_TIME, delta / DRY_TIME);
      plant.bloom[i] = move(plant.bloom[i], plant.sprout[i] >= 0.99 ? target.bloom : 0, delta / BLOOM_TIME, delta / 0.5);
    }
    if (plant.grow[i] >= 1) plant.kept[i] = true;
  }
}

// ---------------------------------------------------------------------------
// A stem segment, the dashed path it will take, and the bud at its growing tip
// ---------------------------------------------------------------------------
function Stem({k, curve, geometry, radius, plant, pal, radial, reduced}) {
  const material = useRef();
  const tip = useRef();
  const ghost = useRef();
  const mesh = useRef();
  const ghostPoints = useMemo(() => curve.getPoints(40).map((p) => [p.x, p.y, p.z]), [curve]);
  const tubular = geometry.parameters.tubularSegments;
  const point = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const grow = easeInOutCubic(plant.grow[k]);
    const wilt = easeOutCubic(plant.wilt[k]);
    const dry = plant.dry[k];
    // a failed stage snaps its stem: it falls back to about half its length
    const reach = grow * (1 - 0.45 * wilt);
    geometry.setDrawRange(0, Math.floor(reach * tubular) * radial * 6);
    mesh.current.visible = reach > 0.001;
    material.current.color.copy(pal.stem).lerp(pal.failed, wilt * 0.65).lerp(pal.stemDry, dry);

    // the green bud at the growing tip; a dark broken end once it snaps
    const growing = plant.grow[k] > 0.01 && plant.grow[k] < 0.995 && !reduced;
    const snapped = wilt > 0.3;
    tip.current.visible = (growing || snapped) && reach > 0.02;
    if (tip.current.visible) {
      curve.getPointAt(Math.min(reach, 1), point);
      tip.current.position.copy(point);
      tip.current.scale.setScalar(radius * (snapped ? 1.1 : 1.6));
      tip.current.material.color.copy(snapped ? pal.soilDark : pal.leafYoung);
    }

    // the dashed path fades as the stem grows along it
    const m = ghost.current?.material;
    if (m) {
      m.opacity = 0.45 * (1 - grow) * (1 - dry * 0.3);
      m.color.copy(dry > 0 ? pal.stemDry : pal.ghost);
      ghost.current.visible = m.opacity > 0.01;
    }
  });

  return <group>
    <mesh ref={mesh} geometry={geometry}>
      <meshStandardMaterial ref={material} roughness={0.75} metalness={0}/>
    </mesh>
    <mesh ref={tip} visible={false}>
      <sphereGeometry args={[1, 12, 10]}/>
      <meshStandardMaterial roughness={0.6}/>
    </mesh>
    <Line ref={ghost} points={ghostPoints} lineWidth={1.2} dashed dashSize={0.12} gapSize={0.1} transparent depthWrite={false}/>
  </group>;
}

// ---------------------------------------------------------------------------
// A node: seed pod with the stage's icon, two leaves, and (on the last stage) a blossom
// ---------------------------------------------------------------------------
const PETALS = 7;

function GlowLine({points, lineRef, width = 1.6}) {
  return <Line ref={lineRef} points={points} lineWidth={width} transparent toneMapped={false} color="#ffffff"/>;
}

function Node({i, n, stage, position, plant, pal, shapes, reduced, vertical, hovered, selected, setHovered, onSelect, onRetry}) {
  const group = useRef(); // position (and sag); the labels live here, never scaled or tilted
  const foot = useRef(); // the node tips over from its foot on the stem when it wilts
  const visual = useRef(); // scales around the foot of the node, so it stays on the stem tip
  const petiole = useRef();
  const leaves = [useRef(), useRef()];
  const petals = useRef([]);
  const iconRefs = useRef([]);
  const hover = useRef(0);
  const statusColor = useMemo(() => new THREE.Color(), []);
  const glow = useMemo(() => new THREE.Color(), []);
  // one material per part, shared by both leaves and all petals
  const podMaterial = useMemo(() => new THREE.MeshStandardMaterial({roughness: 0.38, metalness: 0, transparent: true}), []);
  const leafMaterial = useMemo(() => new THREE.MeshStandardMaterial({roughness: 0.6, side: THREE.DoubleSide, transparent: true}), []);
  const petalMaterial = useMemo(() => new THREE.MeshStandardMaterial({roughness: 0.55, side: THREE.DoubleSide}), []);
  const stalkMaterial = useMemo(() => new THREE.MeshStandardMaterial({roughness: 0.75}), []);
  useEffect(() => () => { [podMaterial, leafMaterial, petalMaterial, stalkMaterial].forEach((m) => m.dispose()); }, [podMaterial, leafMaterial, petalMaterial, stalkMaterial]);
  const icon = ICONS[stage.icon] || ICONS.hex;
  const last = i === n - 1;
  const labelAbove = !vertical && i % 2 === 1; // alternate, so neighbouring labels never overlap
  const labelY = labelAbove ? POD + 0.62 : -STEM_DROP - 0.72;

  useFrame((_, rawDelta) => {
    const t = now();
    const delta = Math.min(rawDelta, MAX_DELTA);
    const status = stage.status;
    const sprout = plant.sprout[i];
    const open = plant.open[i];
    const wilt = easeOutCubic(plant.wilt[i]);
    const dry = plant.dry[i];
    const bloom = plant.bloom[i];
    const grown = plant.grow[i] > 0;
    hover.current = THREE.MathUtils.damp(hover.current, hovered ? 1 : 0, 8, delta);

    // dormant seed (not reached yet) -> swelling pod
    const swell = reduced ? sprout : easeOutBack(clamp01(sprout));
    let scale = THREE.MathUtils.lerp(0.42, 1, clamp01(swell)) + Math.max(0, swell - 1) * 0.5;
    if (status === 'processing' && !reduced && sprout > 0.9) scale *= 0.94 + 0.05 * Math.sin(t * 2.6); // a bud, breathing
    scale *= 1 + 0.07 * hover.current;
    visual.current.scale.setScalar(scale);
    // a wilting node sags and tips over from its foot (the labels only sag with it, they never tilt)
    group.current.position.set(position.x, position.y - 0.28 * wilt - 0.08 * dry, position.z);
    foot.current.rotation.z = -0.32 * wilt - 0.1 * dry;
    stalkMaterial.color.copy(pal.stem).lerp(pal.failed, wilt * 0.65).lerp(pal.stemDry, dry);

    // colour by status
    if (status === 'success') statusColor.copy(pal.success);
    else if (status === 'processing') statusColor.copy(pal.processing);
    else if (status === 'failed') statusColor.copy(pal.success).lerp(pal.failed, wilt);
    else statusColor.copy(pal.pending);
    if (dry > 0) statusColor.lerp(pal.dead, dry);
    const ghostly = grown ? 1 : 0.5; // a seed that has not sprouted is half see-through
    podMaterial.color.copy(pal.pod).lerp(statusColor, status === 'pending' && !dry ? 0.45 : 0.3).lerp(pal.petalCore, 0.55 * bloom);
    podMaterial.emissive.copy(statusColor);
    let pulse = 1;
    if (status === 'processing' && !reduced) pulse = 0.7 + 0.3 * Math.sin(t * 2.6);
    podMaterial.emissiveIntensity = pal.emissive * pulse * (1 - 0.85 * dry) * (status === 'pending' ? 0.3 : 1) * (1 + 0.6 * hover.current);
    podMaterial.opacity = ghostly;
    glow.copy(statusColor).multiplyScalar(pal.additive ? pal.iconGlow * pulse * (1 - 0.6 * dry) : 0.75);
    iconRefs.current.forEach((line) => { if (line) { line.material.color.copy(glow); line.material.opacity = ghostly * (0.35 + 0.65 * clamp01(sprout)); } });
    petiole.current.visible = grown && sprout > 0.05;

    // leaves: folded up while dormant, unfurling as the node sprouts; droop when wilting or dry
    leafMaterial.color.copy(status === 'processing' ? pal.leafYoung : status === 'pending' && !grown ? pal.pending : pal.leaf)
      .lerp(pal.failed, wilt * 0.75).lerp(pal.dead, dry);
    leafMaterial.opacity = ghostly;
    const flutter = reduced ? 0 : Math.sin(t * 1.6 + i * 1.3) * 0.06 * (1 - wilt);
    leaves.forEach((leaf, side) => {
      const s = side === 0 ? 1 : -1;
      const spread = 0.3 + 0.85 * open * clamp01(sprout);
      const droop = 1.45 * wilt + 0.85 * dry;
      leaf.current.rotation.set(-0.45 + 0.25 * hover.current, s * 0.25, s * (spread + droop) + flutter * s);
      leaf.current.scale.setScalar(Math.max(0.0001, (0.35 + 0.65 * clamp01(sprout)) * (grown ? 1 : 0.6)));
    });

    // the blossom: petals open behind the pod when the loan is funded
    if (last) {
      const b = reduced ? bloom : easeOutBack(clamp01(bloom));
      petals.current.forEach((petal, k) => {
        if (!petal) return;
        const a = (k / PETALS) * Math.PI * 2 + (reduced ? 0 : 0.15 * (1 - clamp01(b)));
        petal.rotation.set(0, 0, a);
        petal.scale.setScalar(Math.max(0.0001, b));
        petal.visible = b > 0.01;
      });
      petalMaterial.color.copy(pal.petal).lerp(pal.dead, dry);
    }
  });

  return <group ref={group} position={position}>
    {/* the visible node grows from its foot on the stem (STEM_DROP below the pod's centre) */}
    <group ref={foot} position={[0, -STEM_DROP, 0]}>
      <group ref={visual}>
        <group position={[0, STEM_DROP, 0]}>
          {/* an invisible, slightly larger target makes the pod easy to hover and click */}
          <mesh onPointerOver={(e) => { e.stopPropagation(); setHovered(i); document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { setHovered(null); document.body.style.cursor = ''; }}
            onClick={(e) => { e.stopPropagation(); onSelect(i); }}>
            <sphereGeometry args={[POD * 1.55, 12, 10]}/>
            <meshBasicMaterial transparent opacity={0} depthWrite={false}/>
          </mesh>

          {last && <group position={[0, 0, -0.06]}>
            {Array.from({length: PETALS}, (_, k) => <mesh key={k} ref={(el) => { petals.current[k] = el; }} geometry={shapes.petal}
              material={petalMaterial} visible={false}/>)}
          </group>}

          <mesh geometry={shapes.pod} material={podMaterial} scale={[1, 1.08, 0.72]}/>
          <group position={[0, 0, POD * 0.72 + 0.01]} scale={1.2}>
            {icon.map((pts, k) => <GlowLine key={k} points={pts} lineRef={(el) => { iconRefs.current[k] = el; }}/>)}
          </group>

          {/* the short stalk from the stem up to the pod, and the leaves at its foot */}
          <mesh ref={petiole} position={[0, -(STEM_DROP + POD * 0.85) / 2, 0]} geometry={shapes.petiole} material={stalkMaterial}/>
          {leaves.map((leaf, side) => <group key={side} ref={leaf} position={[side === 0 ? -0.05 : 0.05, -STEM_DROP + 0.04, 0.02]}>
            <mesh geometry={shapes.leaf} material={leafMaterial}/>
          </group>)}
        </group>
      </group>
    </group>

    {/* label under the node: also the keyboard way in */}
    <Html position={[0, labelY, 0]} center zIndexRange={[30, 10]}>
      <button type="button" data-bs-label={i} className={`bs-label ${stage.status} ${selected ? 'selected' : ''}`}
        onClick={() => onSelect(i)}
        onFocus={() => setHovered(i)} onBlur={() => setHovered(null)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          e.currentTarget.closest('.bs-root')?.querySelector(`[data-bs-label="${(i + step + n) % n}"]`)?.focus();
        }}>
        <strong>{stage.title}</strong>
        <span>{STATUS_LABELS[stage.status]}</span>
      </button>
    </Html>

    {hovered && !selected && stage.status !== 'failed' && <Html position={[0, labelAbove ? POD + 1.55 : POD + (last ? 1.05 : 0.6), 0]} center zIndexRange={[40, 30]}>
      <div className="bs-tooltip" role="tooltip">{stage.description}</div>
    </Html>}

    {/* below the plant, where no other label sits */}
    {stage.status === 'failed' && <Html position={vertical ? [0, -STEM_DROP - 1.4, 0.3] : [0, -STEM_DROP - (labelAbove ? 3.15 : 2.7), 0.3]} center zIndexRange={[45, 35]}>
      <div className="bs-error" role="alert">
        <p>{stage.reason || 'This stage failed.'}</p>
        {onRetry && <button type="button" className="bs-retry" onClick={onRetry}><RotateCcw size={14}/>Retry</button>}
      </div>
    </Html>}
  </group>;
}

// ---------------------------------------------------------------------------
// Small leaves along the stems: one instanced mesh for the whole plant
// ---------------------------------------------------------------------------
const STEM_LEAVES = [[0.36, 1], [0.7, -1]]; // [where along the segment, which side]

function StemLeaves({curves, plant, pal, shapes, reduced}) {
  const mesh = useRef();
  const count = curves.length * STEM_LEAVES.length;
  const tmp = useMemo(() => ({
    p: new THREE.Vector3(), tan: new THREE.Vector3(), perp: new THREE.Vector3(), dir: new THREE.Vector3(),
    x: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4(), s: new THREE.Vector3(), c: new THREE.Color(),
  }), []);

  useLayoutEffect(() => {
    for (let j = 0; j < count; j++) mesh.current.setColorAt(j, pal.leaf);
    mesh.current.instanceColor.needsUpdate = true;
  }, [count, pal]);

  useFrame(() => {
    const t = now();
    curves.forEach((curve, k) => {
      const reach = easeInOutCubic(plant.grow[k]) * (1 - 0.45 * easeOutCubic(plant.wilt[k]));
      const wilt = plant.wilt[k];
      const dry = plant.dry[k];
      STEM_LEAVES.forEach(([u, side], l) => {
        const j = k * STEM_LEAVES.length + l;
        const size = clamp01((reach - u) / 0.15) * 0.42;
        curve.getPointAt(u, tmp.p);
        curve.getTangentAt(u, tmp.tan);
        tmp.perp.set(-tmp.tan.y, tmp.tan.x, 0).normalize().multiplyScalar(side);
        // point out and up from the stem, flutter a little, droop when dry or wilting
        tmp.dir.copy(tmp.perp).addScaledVector(UP, 0.6).addScaledVector(tmp.tan, 0.25);
        if (!reduced) tmp.dir.addScaledVector(tmp.tan, 0.12 * Math.sin(t * 1.7 + j * 1.9));
        tmp.dir.addScaledVector(UP, -1.6 * Math.max(dry, wilt)).normalize();
        // face the camera as much as the leaf's direction allows
        tmp.z.copy(Z).addScaledVector(tmp.dir, -Z.dot(tmp.dir)).normalize();
        tmp.x.crossVectors(tmp.dir, tmp.z);
        tmp.m.makeBasis(tmp.x, tmp.dir, tmp.z);
        tmp.s.setScalar(Math.max(size, 0.0001));
        tmp.m.scale(tmp.s).setPosition(tmp.p);
        mesh.current.setMatrixAt(j, tmp.m);
        mesh.current.setColorAt(j, tmp.c.copy(pal.leaf).lerp(pal.failed, wilt * 0.7).lerp(pal.dead, dry));
      });
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.instanceColor.needsUpdate = true;
  });

  return <instancedMesh ref={mesh} args={[shapes.leaf, null, count]} frustumCulled={false}>
    <meshStandardMaterial roughness={0.6} side={THREE.DoubleSide}/>
  </instancedMesh>;
}

// ---------------------------------------------------------------------------
// Pollen drifting around healthy nodes (not with reduced motion or on slow devices)
// ---------------------------------------------------------------------------
const POLLEN = 18;

function Pollen({positions, stages, plant, pal, enabled}) {
  const mesh = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const t = now();
    for (let j = 0; j < POLLEN; j++) {
      const i = j % positions.length;
      const healthy = enabled && stages[i].status === 'success' && plant.sprout[i] > 0.95 && plant.dry[i] < 0.1;
      const phase = t * 0.35 + j * 1.7;
      dummy.position.set(
        positions[i].x + Math.cos(phase) * (0.7 + rand(j) * 0.4),
        positions[i].y + 0.25 + Math.sin(t * 0.7 + j) * 0.5,
        positions[i].z + Math.sin(phase) * 0.45,
      );
      dummy.scale.setScalar(healthy ? 0.022 + 0.012 * (0.5 + 0.5 * Math.sin(t * 3 + j)) : 0.0001);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(j, dummy.matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[null, null, POLLEN]} frustumCulled={false}>
    <sphereGeometry args={[1, 8, 6]}/>
    <meshBasicMaterial color={pal.pollen} toneMapped={false} transparent opacity={0.9}
      blending={pal.additive ? THREE.AdditiveBlending : THREE.NormalBlending} depthWrite={false}/>
  </instancedMesh>;
}

// ---------------------------------------------------------------------------
// Ground: a floor with soft pools of light under the nodes, and the soil the plant grows from.
// On phones there is no floor; the plant hangs from a planter instead.
// ---------------------------------------------------------------------------
function usePoolTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, []);
}

function Ground({positions, root, stages, plant, pal, vertical, reduced}) {
  const texture = usePoolTexture();
  const pools = useRef([]);
  useFrame(() => {
    const t = now();
    pools.current.forEach((pool, i) => {
      if (!pool) return;
      const status = stages[i].status;
      pool.material.color.copy(pal[status] || pal.pending).lerp(pal.dead, plant.dry[i]);
      const strength = status === 'pending' && plant.grow[i] <= 0 ? 0.2 : 0.5;
      pool.material.opacity = strength * (0.4 + 0.6 * plant.sprout[i]) * (reduced ? 1 : 0.95 + 0.05 * Math.sin(t * 1.2 + i));
    });
  });

  if (vertical) {
    return <group position={[root.x, root.y, root.z]}>
      <mesh position={[0, -0.42, 0]}><cylinderGeometry args={[0.62, 0.46, 0.72, 24]}/><meshStandardMaterial color={pal.pot} roughness={0.8}/></mesh>
      <mesh position={[0, -0.07, 0]}><cylinderGeometry args={[0.58, 0.58, 0.06, 24]}/><meshStandardMaterial color={pal.soil} roughness={1}/></mesh>
    </group>;
  }
  return <group>
    <mesh rotation-x={-Math.PI / 2} position={[0, FLOOR_Y, 0]}>
      <planeGeometry args={[60, 60]}/>
      <meshStandardMaterial color={pal.ground} roughness={1} metalness={0}/>
    </mesh>
    {positions.map((p, i) => <mesh key={i} ref={(el) => { pools.current[i] = el; }} rotation-x={-Math.PI / 2} position={[p.x, FLOOR_Y + 0.01, p.z]}>
      <planeGeometry args={[3, 3]}/>
      <meshBasicMaterial map={texture} transparent depthWrite={false} blending={pal.additive ? THREE.AdditiveBlending : THREE.NormalBlending} toneMapped={false}/>
    </mesh>)}
    {/* the mound of soil, with a few pebbles */}
    <group position={[root.x, FLOOR_Y, root.z]}>
      <mesh scale={[1.25, 0.42, 0.95]}>
        <sphereGeometry args={[1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2]}/>
        <meshStandardMaterial color={pal.soil} roughness={1}/>
      </mesh>
      {[[-0.6, 0.12, 0.45, 0.09], [0.55, 0.1, 0.5, 0.07], [0.2, 0.08, -0.7, 0.08]].map(([x, y, z, r]) => <mesh key={x} position={[x, y, z]}>
        <sphereGeometry args={[r, 10, 8]}/>
        <meshStandardMaterial color={pal.soilDark} roughness={0.9}/>
      </mesh>)}
    </group>
  </group>;
}

// ---------------------------------------------------------------------------
// Camera: dolly in on appear, follow the pointer a little, focus a selected node
// ---------------------------------------------------------------------------
function CameraRig({positions, vertical, selected, appearAt, reduced, rowTurn}) {
  const {camera, size} = useThree();
  const target = useMemo(() => new THREE.Vector3(), []);
  const desired = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const world = useMemo(() => new THREE.Vector3(), []);

  const base = useMemo(() => {
    const n = positions.length;
    const aspect = size.width / Math.max(size.height, 1);
    const fov = THREE.MathUtils.degToRad(camera.fov);
    if (vertical) {
      const h = (n - 1) * V_SPACING + NODE_SIZE + 1.4 + 1.9; // the planter sits above the first node
      const dist = (h / 2) / Math.tan(fov / 2) + 0.6;
      return {pos: new THREE.Vector3(0.5, 0.5, dist), look: new THREE.Vector3(0, -0.1, 0)};
    }
    // fit the row and the soil (the near end is closer, so add half the row's depth) and the height
    const w = ((n - 1) * SPACING + SOIL_GAP + NODE_SIZE) * Math.cos(rowTurn) + 1.2;
    const depth = ((n - 1) * SPACING + SOIL_GAP) * Math.sin(Math.abs(rowTurn));
    const byWidth = (w * 0.56) / (Math.tan(fov / 2) * aspect) + depth * 0.5;
    const byHeight = ((NODE_SIZE + 2.4) * 0.6) / Math.tan(fov / 2);
    const dist = Math.max(byWidth, byHeight);
    return {pos: new THREE.Vector3(0.6, dist * 0.3, dist), look: new THREE.Vector3(0.2, -0.3, 0)};
  }, [positions.length, size.width, size.height, vertical, camera.fov, rowTurn]);

  useEffect(() => {
    camera.position.copy(base.pos).multiplyScalar(reduced ? 1 : 1.35);
    look.copy(base.look);
    camera.lookAt(look);
  }, [base, camera, look, reduced]);

  useFrame(({pointer}, rawDelta) => {
    const t = now();
    const delta = Math.min(rawDelta, MAX_DELTA);
    const dolly = appearAt.current === null || reduced ? 1 : easeOutCubic(clamp01((t - appearAt.current - 0.3) / 1.8));
    if (selected !== null && positions[selected]) {
      world.copy(positions[selected]);
      if (!vertical) world.applyAxisAngle(UP, rowTurn);
      // leave room for the details panel on the right (below it on phones)
      target.copy(world).add(vertical ? new THREE.Vector3(0, -0.6, 0) : new THREE.Vector3(0.85, 0, 0));
      desired.copy(target).add(new THREE.Vector3(0.4, 0.45, vertical ? 5.2 : 4.4));
    } else {
      target.copy(base.look);
      desired.copy(base.pos).multiplyScalar(1 + 0.35 * (1 - dolly));
      if (!reduced) { desired.x += pointer.x * 0.5; desired.y += pointer.y * 0.3; }
    }
    const speed = reduced ? 20 : 3.2;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, desired.x, speed, delta);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, desired.y, speed, delta);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, desired.z, speed, delta);
    look.x = THREE.MathUtils.damp(look.x, target.x, speed, delta);
    look.y = THREE.MathUtils.damp(look.y, target.y, speed, delta);
    look.z = THREE.MathUtils.damp(look.z, target.z, speed, delta);
    camera.lookAt(look);
  });
  return null;
}

// ---------------------------------------------------------------------------
// Quality: start high; if frames slow down, lower the resolution and drop the bloom pass
// ---------------------------------------------------------------------------
function AdaptiveQuality({onChange}) {
  const setDpr = useThree((state) => state.setDpr);
  const low = () => { setDpr(1); onChange('low'); };
  const high = () => { setDpr(Math.min(window.devicePixelRatio || 1, 1.75)); onChange('high'); };
  return <PerformanceMonitor flipflops={3} onDecline={low} onIncline={high} onFallback={low}/>;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
function Scene({stages, active, reducedMotion, vertical, selected, onSelect, onRetry, theme, quality}) {
  const [hovered, setHovered] = useState(null);
  const pal = useMemo(() => makePalette(theme), [theme]);
  const appearAt = useRef(null);
  const plant = useRef(createPlant(stages.length));
  if (plant.current.grow.length !== stages.length) plant.current = createPlant(stages.length);
  const sway = useRef();

  useEffect(() => {
    if (active && appearAt.current === null) appearAt.current = now() + 0.15;
  }, [active]);

  // level of detail: lighter stems on phones
  const lod = vertical ? {tubular: 28, radial: 6} : {tubular: 56, radial: 10};
  const positions = useMemo(() => layout(stages.length, vertical), [stages.length, vertical]);
  const root = useMemo(() => rootPoint(positions, vertical), [positions, vertical]);
  const curves = useMemo(() => stemCurves(positions, root, vertical), [positions, root, vertical]);
  const radii = useMemo(() => curves.map((_, k) => Math.max(0.05, 0.095 - 0.012 * k)), [curves]);
  const stems = useMemo(() => curves.map((curve, k) => stemGeometry(curve, radii[k], lod.tubular, lod.radial)), [curves, radii, lod.tubular, lod.radial]);
  const shapes = useMemo(() => ({
    leaf: leafGeometry(1.15, 0.52),
    petal: leafGeometry(0.85, 0.4, 0.5).translate(0, 0.22, 0),
    pod: new THREE.SphereGeometry(POD, vertical ? 20 : 32, vertical ? 14 : 24),
    petiole: new THREE.CylinderGeometry(0.04, 0.05, STEM_DROP - POD * 0.85 + 0.25, 8),
  }), [vertical]);
  useEffect(() => () => { stems.forEach((geometry) => geometry.dispose()); }, [stems]);
  useEffect(() => () => { Object.values(shapes).forEach((geometry) => geometry.dispose()); }, [shapes]);

  const rowTurn = vertical ? 0 : ROW_TURN;

  useFrame((_, rawDelta) => {
    const t = now();
    stepPlant(plant.current, stages, appearAt.current, t, Math.min(rawDelta, MAX_DELTA), reducedMotion);
    // a gentle breeze: the whole plant sways from its root
    if (sway.current) {
      sway.current.rotation.z = reducedMotion ? 0 : Math.sin(t * 0.55) * 0.012 + Math.sin(t * 0.93) * 0.004;
      sway.current.rotation.x = reducedMotion ? 0 : Math.sin(t * 0.41) * 0.01;
    }
  });

  return <>
    <color attach="background" args={[pal.bg]}/>
    <fog attach="fog" args={[pal.bg, 12, 32]}/>
    <ambientLight intensity={pal.ambient}/>
    <hemisphereLight args={[pal.sky, pal.groundLight, pal.hemi]}/>
    <directionalLight position={[-4, 7, 6]} intensity={pal.sun} color={pal.sunColor}/>
    <pointLight position={[0, 2.5, 4]} intensity={pal.additive ? 6 : 2} distance={14} color="#9be7b4"/>

    <group rotation-y={rowTurn}>
      {/* everything that grows hangs off this group, which sways around the root */}
      <group position={[root.x, root.y, root.z]}>
        <group ref={sway}>
          <group position={[-root.x, -root.y, -root.z]}>
            {curves.map((curve, k) => <Stem key={`${k}-${positions.length}-${vertical}`} k={k} curve={curve} geometry={stems[k]} radius={radii[k]}
              plant={plant.current} pal={pal} radial={lod.radial} reduced={reducedMotion}/>)}
            <StemLeaves curves={curves} plant={plant.current} pal={pal} shapes={shapes} reduced={reducedMotion}/>
            {stages.map((stage, i) => <Node key={stage.id} i={i} n={stages.length} stage={stage} position={positions[i]}
              plant={plant.current} pal={pal} shapes={shapes} reduced={reducedMotion} vertical={vertical}
              hovered={hovered === i} selected={selected === i} setHovered={setHovered} onSelect={onSelect} onRetry={onRetry}/>)}
            <Pollen positions={positions} stages={stages} plant={plant.current} pal={pal} enabled={!reducedMotion && quality === 'high'}/>
          </group>
        </group>
      </group>
      <Ground positions={positions} root={root} stages={stages} plant={plant.current} pal={pal} vertical={vertical} reduced={reducedMotion}/>
    </group>

    <CameraRig positions={positions} vertical={vertical} selected={selected} appearAt={appearAt} reduced={reducedMotion} rowTurn={rowTurn}/>
    {quality === 'high' && <EffectComposer multisampling={vertical ? 0 : 4} enableNormalPass={false}>
      <Bloom mipmapBlur intensity={pal.bloom} luminanceThreshold={0.82} luminanceSmoothing={0.2}/>
      <Vignette offset={0.25} darkness={pal.vignette}/>
    </EffectComposer>}
  </>;
}

export default function BlockchainScene(props) {
  const {active, onSelect, selected} = props;
  const [quality, setQuality] = useState('high');
  return <div className="bs-canvas">
    <Canvas dpr={[1, 1.75]} frameloop={active ? 'always' : 'never'} camera={{fov: 35, position: [0, 3, 12], near: 0.1, far: 80}}
      gl={{antialias: true, powerPreference: 'high-performance'}}
      onPointerMissed={() => { if (selected !== null) onSelect(selected); }}>
      <AdaptiveQuality onChange={setQuality}/>
      <Scene {...props} quality={quality}/>
    </Canvas>
  </div>;
}
