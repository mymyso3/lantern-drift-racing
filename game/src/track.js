// The night-market circuit: one closed loop, sampled from a Catmull-Rom
// spline through hand-placed control points. Owns the racing line, lap /
// checkpoint detection, lantern gates, and off-track / barrier checks.
import { CONFIG, GATE_FRACTIONS } from './config.js';
import { mulberry32, range } from './random.js';

// Hand-placed control points (world coords, 2600 x 1800). The start/finish
// straight runs along the bottom; the top edge dips into a chicane.
const CONTROL = [
  [420, 1460], [900, 1470], [1400, 1460], [1850, 1440],
  [2180, 1330], [2340, 1080], [2360, 780],
  [2240, 520], [1980, 330], [1640, 290],
  [1360, 320], [1180, 470], [980, 330],
  [700, 280], [430, 360], [260, 620],
  [210, 950], [260, 1260], [330, 1400],
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    // Sample the spline densely: one point every ~7 px of travel.
    const raw = [];
    const n = CONTROL.length;
    for (let i = 0; i < n; i++) {
      const p0 = CONTROL[(i - 1 + n) % n];
      const p1 = CONTROL[i];
      const p2 = CONTROL[(i + 1) % n];
      const p3 = CONTROL[(i + 2) % n];
      for (let s = 0; s < 12; s++) raw.push(catmullRom(p0, p1, p2, p3, s / 12));
    }
    // Resample to near-uniform spacing so progress == distance.
    const pts = [];
    let acc = 0;
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      const b = raw[(i + 1) % raw.length];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      acc += d;
      if (acc >= 7) {
        acc = 0;
        pts.push(a);
      }
    }
    this.points = pts;
    this.count = pts.length;

    // Cumulative distance + tangent per sample.
    this.dist = new Float64Array(this.count);
    this.tangent = new Float64Array(this.count * 2);
    this.curvature = new Float64Array(this.count);
    let total = 0;
    for (let i = 0; i < this.count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % this.count];
      total += Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.dist[i] = total;
      const tx = b[0] - a[0];
      const ty = b[1] - a[1];
      const len = Math.hypot(tx, ty) || 1;
      this.tangent[i * 2] = tx / len;
      this.tangent[i * 2 + 1] = ty / len;
    }
    this.length = total;
    // dist[i] is the distance at the END of segment i; shift so dist[i] is
    // the distance of point i from the start.
    for (let i = this.count - 1; i > 0; i--) this.dist[i] = this.dist[i - 1];
    this.dist[0] = 0;

    for (let i = 0; i < this.count; i++) {
      const a = this.tangent[((i - 4 + this.count) % this.count) * 2];
      const b = this.tangent[((i + 4) % this.count) * 2];
      const a2 = this.tangent[((i - 4 + this.count) % this.count) * 2 + 1];
      const b2 = this.tangent[((i + 4) % this.count) * 2 + 1];
      this.curvature[i] = Math.abs(a * b2 - a2 * b); // |sin of turn angle|
    }

    this.checkpointDistances = CONFIG.checkpointFractions.map((f) => f * this.length);
    this.gates = GATE_FRACTIONS.map((f) => {
      const idx = this.indexAtDistance(f * this.length);
      return { distance: f * this.length, index: idx, x: pts[idx][0], y: pts[idx][1] };
    });

    this.buildScenery();
  }

  indexAtDistance(d) {
    // Binary search over cumulative distances.
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.dist[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  pointAt(distance) {
    const d = ((distance % this.length) + this.length) % this.length;
    const i = this.indexAtDistance(d);
    return this.points[i];
  }

  tangentAt(distance) {
    const d = ((distance % this.length) + this.length) % this.length;
    const i = this.indexAtDistance(d);
    return [this.tangent[i * 2], this.tangent[i * 2 + 1]];
  }

  // Nearest centreline sample to (x, y). With a hint (the previous nearest
  // index) the search is windowed around it: the car moves only a few
  // samples per frame, so the nearest sample moves slowly — and a global
  // search could flip across the infield to the far side of the loop when
  // the car goes off-track, which would strand the AI. Falls back to a
  // global search when there is no hint or the hint has gone stale.
  nearest(x, y, hint) {
    if (hint == null) return this.nearestGlobal(x, y);
    const W = 60;
    let best = -1;
    let bestD = Infinity;
    for (let k = -W; k <= W; k++) {
      const i = (((hint + k) % this.count) + this.count) % this.count;
      const dx = this.points[i][0] - x;
      const dy = this.points[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (bestD > 200 * 200) return this.nearestGlobal(x, y);
    return { index: best, distance: this.dist[best], lateral: Math.sqrt(bestD) };
  }

  nearestGlobal(x, y) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.count; i++) {
      const dx = this.points[i][0] - x;
      const dy = this.points[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { index: best, distance: this.dist[best], lateral: Math.sqrt(bestD) };
  }

  isOffTrack(lateral) {
    return lateral > CONFIG.trackHalfWidth;
  }

  isPastBarrier(lateral) {
    return lateral > CONFIG.trackHalfWidth + CONFIG.barrierMargin;
  }

  // Market scenery, placed once with a fixed seed: stalls and lantern posts
  // always sit OUTSIDE the asphalt, never on it.
  buildScenery() {
    const rng = mulberry32(20261202);
    this.stalls = [];
    this.lanterns = [];
    const awningColors = ['#e2483d', '#f2a541', '#3fae8a', '#7a5cff', '#e26aa5', '#2fa8d8'];
    // Stalls: random spots at least 220 px from the centreline.
    let tries = 0;
    while (this.stalls.length < 26 && tries < 600) {
      tries++;
      const x = range(rng, 90, CONFIG.worldWidth - 90);
      const y = range(rng, 90, CONFIG.worldHeight - 90);
      const near = this.nearest(x, y);
      if (near.lateral < 230) continue;
      this.stalls.push({
        x, y,
        w: range(rng, 70, 130),
        h: range(rng, 50, 90),
        rot: range(rng, -0.35, 0.35),
        color: awningColors[this.stalls.length % awningColors.length],
        glow: range(rng, 0.5, 1),
      });
    }
    // Lantern posts: both edges of the track, every ~200 px of travel.
    for (let d = 60; d < this.length; d += 200) {
      const p = this.pointAt(d);
      const t = this.tangentAt(d);
      const nx = -t[1];
      const ny = t[0];
      for (const side of [-1, 1]) {
        const off = CONFIG.trackHalfWidth + 22;
        this.lanterns.push({
          x: p[0] + nx * off * side,
          y: p[1] + ny * off * side,
          phase: range(rng, 0, Math.PI * 2),
        });
      }
    }
  }
}

// Lap bookkeeping for one car. A lap counts ONLY after the car passes the
// checkpoints in order and then crosses the finish line — crossing the line
// alone never counts, so cutting the track cannot cheat a lap.
export class LapTracker {
  constructor(track) {
    this.track = track;
    this.reset();
  }

  reset() {
    this.unwrapped = 0; // total forward distance travelled, ever
    this.lastDistance = 0; // centreline distance last frame
    this.lapStart = 0; // unwrapped distance where the current lap began
    this.lap = 1;
    this.nextCheckpoint = 0; // index into checkpointDistances, in order
    this.checkpointsHit = 0;
    this.lapJustCompleted = false;
    this.wrongWay = false;
    this.backwardAccum = 0;
  }

  // The grid sits `distance` px past the start line, so the current lap
  // began that far before the race started: lap 1 then completes exactly
  // when the car crosses the line, not `distance` px past it.
  setGridOffset(distance) {
    const L = this.track.length;
    this.lapStart = -(((distance % L) + L) % L);
  }

  // Call every frame with the car's current centreline distance.
  // Returns 'lap' when a lap is completed this frame, else null.
  update(distance) {
    let delta = distance - this.lastDistance;
    const L = this.track.length;
    if (delta > L / 2) delta -= L;
    if (delta < -L / 2) delta += L;
    // A nearest-sample jump (e.g. teleported off-track) is not travel.
    if (Math.abs(delta) > 90) delta = 0;
    this.lastDistance = distance;
    this.unwrapped += delta;
    this.lapJustCompleted = false;

    // Wrong-way: sustained backward travel while moving.
    if (delta < -0.5) this.backwardAccum += -delta;
    else this.backwardAccum = Math.max(0, this.backwardAccum - delta * 2);
    this.wrongWay = this.backwardAccum > 60;

    const inLap = this.unwrapped - this.lapStart;
    // Checkpoints in order: the next one is hit when in-lap distance passes it.
    while (
      this.nextCheckpoint < this.track.checkpointDistances.length &&
      inLap >= this.track.checkpointDistances[this.nextCheckpoint]
    ) {
      this.nextCheckpoint++;
      this.checkpointsHit++;
    }
    // Finish line: in-lap distance reaches a full loop AND every checkpoint
    // was passed in order.
    if (inLap >= L && this.checkpointsHit >= this.track.checkpointDistances.length) {
      this.lap++;
      this.lapStart = this.unwrapped;
      this.nextCheckpoint = 0;
      this.checkpointsHit = 0;
      this.lapJustCompleted = true;
      return 'lap';
    }
    return null;
  }
}
