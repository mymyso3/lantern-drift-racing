// Cars: player physics (acceleration, steering that scales with speed,
// handbrake drift with a release boost, off-track slowdown, barrier bounce)
// and AI rivals that follow the racing line with varied skill and small
// mistakes, so positions change through the race.
import { CONFIG } from './config.js';
import { LapTracker } from './track.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Car {
  constructor(track, opts) {
    this.track = track;
    this.name = opts.name;
    this.color = opts.color;
    this.isPlayer = !!opts.isPlayer;
    this.lapTracker = new LapTracker(track);
    this.reset(opts.gridDistance, opts.gridLateral);
  }

  reset(gridDistance, gridLateral) {
    const p = this.track.pointAt(gridDistance);
    const t = this.track.tangentAt(gridDistance);
    const nx = -t[1];
    const ny = t[0];
    this.x = p[0] + nx * gridLateral;
    this.y = p[1] + ny * gridLateral;
    this.angle = Math.atan2(t[1], t[0]);
    this.vx = 0;
    this.vy = 0;
    this.speed = 0; // forward speed along heading
    this.steerVis = 0; // smoothed visual steering (front wheels)
    this.drifting = false;
    this.driftTime = 0;
    this.boostTimer = 0;
    this.nitroTimer = 0;
    this.nitroFlash = 0;
    this.offTrack = false;
    this.bounced = false;
    this.bounceTimer = 0; // sticky for 0.5s so the HUD / tests can see it
    this.gateUsed = [false, false]; // one nitro per gate per lap
    this.lapTracker.reset();
    this.lapTracker.lastDistance = ((gridDistance % this.track.length) + this.track.length) % this.track.length;
    this.lapTracker.setGridOffset(gridDistance);
    this.finished = false;
    this.finishTime = null;
    this.skid = []; // recent drift skid marks {x,y,angle,alpha}
    this.aiOffset = 0;
    this.aiLane = 0;
    this.aiSlowTimer = 0;
    this.aiMistakeTimer = 3;
    this.nearIndex = this.track.nearest(this.x, this.y).index;
  }

  forwardSpeed() {
    return this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle);
  }

  // --- player step -------------------------------------------------------
  stepPlayer(dt, input, sound) {
    const up = input.down('arrowup', 'w');
    const down = input.down('arrowdown', 's');
    const left = input.down('arrowleft', 'a');
    const right = input.down('arrowright', 'd');
    const handbrake = input.down(' ');

    const fwdX = Math.cos(this.angle);
    const fwdY = Math.sin(this.angle);
    let vf = this.vx * fwdX + this.vy * fwdY;
    let vl = -this.vx * fwdY + this.vy * fwdX;

    // Steering authority: tight at low speed, gentle at full speed.
    const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
    const speedFactor = clamp(Math.abs(vf) / 260, 0, 1);
    const steerAuthority = 0.35 + 0.65 * (1 - speedFactor * 0.72);
    const wantDrift = handbrake && Math.abs(vf) > CONFIG.driftMinSpeed;
    const turnRate = CONFIG.turnRate * steerAuthority * (wantDrift ? CONFIG.driftTurnBoost : 1);
    this.angle += steerInput * turnRate * dt * (vf >= 0 ? 1 : -1) * clamp(Math.abs(vf) / 90, 0.25, 1);
    this.steerVis += (steerInput - this.steerVis) * Math.min(1, dt * 10);

    // Throttle / brake / reverse.
    const maxSpeed = this.currentMaxSpeed();
    if (up) vf += CONFIG.accel * dt * (this.boostTimer > 0 || this.nitroTimer > 0 ? 1.35 : 1);
    if (down) {
      if (vf > 30) vf -= CONFIG.brake * dt;
      else vf -= CONFIG.accel * 0.55 * dt; // reverse
    }
    if (!up && !down) vf -= vf * 0.25 * dt; // coast drag
    vf -= vf * CONFIG.drag * dt * (this.offTrack ? 1 : 0.35);
    if (this.offTrack) vf -= vf * CONFIG.offTrackDrag * dt;
    if (vf > maxSpeed) vf = Math.max(maxSpeed, vf - 900 * dt);
    if (vf < -CONFIG.reverseMax) vf = -CONFIG.reverseMax;

    // Grip: lateral velocity is damped hard normally, barely while drifting.
    this.drifting = wantDrift && steerInput !== 0;
    const grip = this.drifting ? CONFIG.driftGrip : CONFIG.normalGrip;
    vl *= Math.exp(-grip * dt);

    // Rebuild velocity from the (possibly rotated) heading.
    const nfx = Math.cos(this.angle);
    const nfy = Math.sin(this.angle);
    this.vx = nfx * vf - nfy * vl;
    this.vy = nfy * vf + nfx * vl;

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.speed = vf;

    // Drift boost: release the handbrake after a real drift.
    if (this.drifting) {
      this.driftTime += dt;
      this.skid.push({ x: this.x, y: this.y, angle: this.angle, alpha: 0.55 });
      if (this.skid.length > 220) this.skid.shift();
    } else if (this.driftTime >= CONFIG.driftMinSeconds) {
      this.boostTimer = CONFIG.boostSeconds;
      this.speed += Math.min(CONFIG.driftBoostMax, this.driftTime * 320);
      const b = Math.min(CONFIG.driftBoostMax, this.driftTime * 320);
      this.vx += Math.cos(this.angle) * b;
      this.vy += Math.sin(this.angle) * b;
      this.driftTime = 0;
      if (sound) sound.tone(520, 0.18, 'sine', 0.12);
    } else {
      this.driftTime = 0;
    }
    if (this.boostTimer > 0) this.boostTimer -= dt;
    if (this.nitroTimer > 0) this.nitroTimer -= dt;
    if (this.nitroFlash > 0) this.nitroFlash -= dt;
    for (const s of this.skid) s.alpha -= dt * 0.25;
    while (this.skid.length && this.skid[0].alpha <= 0) this.skid.shift();

    this.afterMove(dt, sound);
  }

  currentMaxSpeed() {
    let m = this.offTrack ? CONFIG.offTrackMaxSpeed : CONFIG.maxSpeed;
    if (this.boostTimer > 0) m += 160;
    if (this.nitroTimer > 0) m += CONFIG.nitroBonus;
    return m;
  }

  // --- AI step -----------------------------------------------------------
  stepAI(dt, skill, rng, sound) {
    const near = this.track.nearest(this.x, this.y, this.nearIndex);
    this.nearIndex = near.index;
    const ahead = near.distance + CONFIG.aiLookahead;
    const tp = this.track.pointAt(ahead);
    const tt = this.track.tangentAt(ahead);
    const nx = -tt[1];
    const ny = tt[0];
    // Racing line: hug the inside of the next corner, wander a little.
    const aheadIdx = this.track.indexAtDistance(ahead);
    const curve = this.track.curvature[aheadIdx];
    const side = curve > 0.05 ? (this.aiLane || 0) : 0;
    const targetX = tp[0] + nx * (this.aiOffset + side);
    const targetY = tp[1] + ny * (this.aiOffset + side);

    const wantAngle = Math.atan2(targetY - this.y, targetX - this.x);
    const diff = angleDiff(wantAngle, this.angle);
    const vf = this.forwardSpeed();
    const steer = clamp(diff * 2.4, -1, 1);
    const speedFactor = clamp(Math.abs(vf) / 260, 0, 1);
    const steerAuthority = 0.35 + 0.65 * (1 - speedFactor * 0.72);
    this.angle += steer * CONFIG.turnRate * steerAuthority * dt * clamp(Math.abs(vf) / 90, 0.25, 1);

    // Target speed: full on straights, slower into corners, skill-scaled.
    let target = CONFIG.maxSpeed * skill;
    if (curve > 0.04) target *= Math.max(CONFIG.aiCornerSlow, 1 - curve * 6);
    if (this.aiSlowTimer > 0) {
      target *= 0.6; // a small mistake: lifted off for a moment
      this.aiSlowTimer -= dt;
    }
    if (this.aiMistakeTimer > 0) this.aiMistakeTimer -= dt;
    else {
      this.aiMistakeTimer = 2 + rng() * 5;
      if (rng() < 0.3) this.aiSlowTimer = 0.4 + rng() * 0.5;
      this.aiOffset = (rng() - 0.5) * 70;
      this.aiLane = (rng() - 0.5) * 30;
    }

    const fwdX = Math.cos(this.angle);
    const fwdY = Math.sin(this.angle);
    let nvf = this.vx * fwdX + this.vy * fwdY;
    let vl = -this.vx * fwdY + this.vy * fwdX;
    if (nvf < target) nvf += CONFIG.accel * 0.92 * dt;
    else nvf -= CONFIG.brake * 0.6 * dt;
    nvf -= nvf * CONFIG.drag * dt * 0.35;
    if (this.offTrack) nvf -= nvf * CONFIG.offTrackDrag * dt;
    const maxSpeed = this.offTrack ? CONFIG.offTrackMaxSpeed : CONFIG.maxSpeed * skill + (this.nitroTimer > 0 ? CONFIG.nitroBonus : 0);
    if (nvf > maxSpeed) nvf = Math.max(maxSpeed, nvf - 900 * dt);
    vl *= Math.exp(-CONFIG.normalGrip * dt);
    const nfx = Math.cos(this.angle);
    const nfy = Math.sin(this.angle);
    this.vx = nfx * nvf - nfy * vl;
    this.vy = nfy * nvf + nfx * vl;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.speed = nvf;
    if (this.nitroTimer > 0) this.nitroTimer -= dt;
    if (this.nitroFlash > 0) this.nitroFlash -= dt;
    this.afterMove(dt, sound);
  }

  // Shared after-move work: track position, off-track, barrier, gates, laps.
  afterMove(dt, sound) {
    const near = this.track.nearest(this.x, this.y, this.nearIndex);
    this.nearIndex = near.index;
    this.nearDistance = near.distance;
    this.lateral = near.lateral;
    this.offTrack = this.track.isOffTrack(near.lateral);

    // Barrier: past the outer margin, bounce back inside. Only the outward
    // (normal) velocity component is reflected — the tangential part is kept,
    // so the car scrapes along the wall instead of getting pinned to it.
    this.bounced = false;
    if (this.bounceTimer > 0) this.bounceTimer -= dt;
    if (this.track.isPastBarrier(near.lateral)) {
      const p = this.track.points[near.index];
      const t = this.track.tangentAt(near.distance);
      const nx = -t[1];
      const ny = t[0];
      const dx = this.x - p[0];
      const dy = this.y - p[1];
      const side = Math.sign(dx * nx + dy * ny) || 1;
      const limit = CONFIG.trackHalfWidth + CONFIG.barrierMargin - 6;
      this.x = p[0] + nx * side * limit;
      this.y = p[1] + ny * side * limit;
      // Reflect the outward velocity component (slight over-reflect so the
      // bounce reads as a bounce, not a slide).
      const vn = this.vx * nx * side + this.vy * ny * side;
      if (vn > 0) {
        this.vx -= nx * side * vn * 1.5;
        this.vy -= ny * side * vn * 1.5;
      }
      this.bounced = true;
      this.bounceTimer = 0.5;
      if (sound && this.isPlayer) sound.thud();
    }

    // Lantern gates: one nitro per gate per lap.
    for (let g = 0; g < this.track.gates.length; g++) {
      const gate = this.track.gates[g];
      const gd = Math.hypot(this.x - gate.x, this.y - gate.y);
      if (gd < 95 && !this.gateUsed[g]) {
        this.gateUsed[g] = true;
        this.nitroTimer = CONFIG.nitroSeconds;
        this.nitroFlash = 0.6;
        if (sound) sound.nitro();
      }
    }

    // Lap detection (checkpoints in order, then the line).
    const result = this.lapTracker.update(near.distance);
    if (result === 'lap') {
      this.gateUsed = [false, false];
      if (sound) sound.chime();
    }
  }
}

// Autopilot: drives the player car like an AI. Test-only aid, enabled from
// the debug hook — never used in normal play. Runs the car's own stepAI
// (never a copy: the car's prototype methods must stay available) with a
// neutral racing line and no mistakes, then restores its AI state.
export function autopilotStep(car, dt, rng) {
  const savedOffset = car.aiOffset;
  const savedLane = car.aiLane;
  const savedSlow = car.aiSlowTimer;
  const savedMistake = car.aiMistakeTimer;
  car.aiOffset = 0;
  car.aiLane = 0;
  car.aiSlowTimer = 0;
  car.aiMistakeTimer = 1e9;
  car.stepAI(dt, 0.92, rng, null);
  car.aiOffset = savedOffset;
  car.aiLane = savedLane;
  car.aiSlowTimer = savedSlow;
  car.aiMistakeTimer = savedMistake;
}
