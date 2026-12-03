// Lantern Drift — game loop and race states:
// title → countdown → racing → (paused) → results → restart.
// Also owns the camera, race timing, positions and the debug hook used by
// playtests (window.__lantern).
import { CONFIG, RIVAL_NAMES, RIVAL_COLORS, PLAYER_COLOR } from './config.js';
import { Track } from './track.js';
import { Car, autopilotStep } from './cars.js';
import { Renderer } from './render.js';
import { SoundEngine } from './audio.js';
import { Input } from './input.js';
import { mulberry32 } from './random.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');

const track = new Track();
const renderer = new Renderer(canvas, track);
const sound = new SoundEngine();
const input = new Input(canvas);
const rng = mulberry32(20261202);

const GRID_SPACING = 46; // px along the straight per grid row
const GRID_LATERAL = [-34, 34];

function makeCars() {
  const cars = [];
  // Grid on the start/finish straight, just PAST the line (the approach to
  // the line bends, so a grid before it would face the cars off-track).
  // Player starts at the back of the grid (row 3), rivals ahead.
  const grid = [];
  for (let row = 0; row < 3; row++) {
    for (const lat of GRID_LATERAL) grid.push({ dist: 40 + row * GRID_SPACING, lat });
  }
  const player = new Car(track, { name: 'You', color: PLAYER_COLOR, isPlayer: true });
  player.reset(grid[5].dist, grid[5].lat);
  cars.push(player);
  RIVAL_NAMES.forEach((name, i) => {
    const ai = new Car(track, { name, color: RIVAL_COLORS[i] });
    ai.reset(grid[i].dist, grid[i].lat);
    cars.push(ai);
  });
  return cars;
}

const game = {
  state: 'title', // title | countdown | racing | paused | finished
  cars: makeCars(),
  countdownT: 0,
  countdownShown: '',
  time: 0, // race clock (racing only)
  lapTimes: [],
  lapStartTime: 0,
  bestLap: null,
  flashText: '',
  flashTimer: 0,
  muted: false,
  best: null, // {position, time} remembered for this session
  auto: false, // autopilot (test aid, set from the debug hook)
  startButton: null,
  restartButton: null,
  camX: 0,
  camY: 0,
  standings: [],
};

function player() {
  return game.cars[0];
}

// Rank cars by (laps completed, unwrapped progress). The player lap comes
// from the lap tracker; AI laps the same way.
function computePositions() {
  const scored = game.cars.map((c) => ({
    car: c,
    lap: c.lapTracker.lap,
    prog: c.lapTracker.unwrapped,
  }));
  scored.sort((a, b) => b.lap - a.lap || b.prog - a.prog);
  scored.forEach((s, i) => {
    s.car.position = i + 1;
  });
  return scored;
}

function startRace() {
  sound.ensure();
  game.cars = makeCars();
  game.time = 0;
  game.lapTimes = [];
  game.lapStartTime = 0;
  game.bestLap = null;
  game.flashText = '';
  game.flashTimer = 0;
  game.state = 'countdown';
  game.countdownT = 0;
  game.countdownShown = '';
  game.standings = [];
  const p = player();
  game.camX = p.x - CONFIG.canvasWidth / 2;
  game.camY = p.y - CONFIG.canvasHeight / 2;
  statusEl.textContent = 'Race starting. 3, 2, 1, go.';
}

function finishRace() {
  game.state = 'finished';
  const scored = computePositions();
  const p = player();
  p.finished = true;
  p.finishTime = game.time;
  game.standings = scored.map((s) => ({
    name: s.car.name,
    isPlayer: s.car.isPlayer,
    time: s.car.isPlayer ? game.time : s.car.finishTime,
  }));
  // Rivals that have not finished yet get no time (shown as —).
  if (!game.best || p.position < game.best.position ||
    (p.position === game.best.position && game.time < game.best.time)) {
    game.best = { position: p.position, time: game.time };
  }
  sound.fanfare();
  sound.setEngine(0, false, false);
  statusEl.textContent = `Race finished. You placed ${p.position} of ${game.cars.length}.`;
}

function update(dt) {
  const p = player();

  if (game.state === 'countdown') {
    game.countdownT += dt;
    const step = Math.floor(game.countdownT);
    const label = step < 3 ? String(3 - step) : 'GO!';
    if (label !== game.countdownShown) {
      game.countdownShown = label;
      sound.beep(label === 'GO!');
    }
    if (game.countdownT >= 3.4) {
      game.state = 'racing';
      game.time = 0;
      game.lapStartTime = 0;
    }
    return;
  }

  if (game.state !== 'racing') return;

  game.time += dt;
  if (game.flashTimer > 0) game.flashTimer -= dt;

  // Player.
  if (game.auto) autopilotStep(p, dt, rng);
  else p.stepPlayer(dt, input, sound);

  // Lap completed by the player?
  if (p.lapTracker.lapJustCompleted) {
    const lapTime = game.time - game.lapStartTime;
    game.lapTimes.push(lapTime);
    game.lapStartTime = game.time;
    if (game.bestLap == null || lapTime < game.bestLap) game.bestLap = lapTime;
    if (p.lapTracker.lap > CONFIG.laps) {
      finishRace();
      return;
    }
    game.flashText = `LAP ${p.lapTracker.lap}/${CONFIG.laps}`;
    game.flashTimer = 1.6;
    statusEl.textContent = `Lap ${p.lapTracker.lap} of ${CONFIG.laps}.`;
  }

  // AI rivals.
  for (let i = 1; i < game.cars.length; i++) {
    const ai = game.cars[i];
    ai.stepAI(dt, CONFIG.aiSkill[i - 1], rng, sound);
    if (ai.lapTracker.lapJustCompleted && ai.lapTracker.lap > CONFIG.laps && !ai.finished) {
      ai.finished = true;
      ai.finishTime = game.time;
    }
  }

  computePositions();

  // Camera follows the player, clamped to the world.
  const tx = p.x - CONFIG.canvasWidth / 2;
  const ty = p.y - CONFIG.canvasHeight / 2;
  game.camX += (tx - game.camX) * Math.min(1, dt * 5);
  game.camY += (ty - game.camY) * Math.min(1, dt * 5);
  game.camX = Math.max(-80, Math.min(CONFIG.worldWidth - CONFIG.canvasWidth + 80, game.camX));
  game.camY = Math.max(-80, Math.min(CONFIG.worldHeight - CONFIG.canvasHeight + 80, game.camY));

  // Engine sound follows speed.
  sound.setEngine(
    Math.abs(p.speed) / CONFIG.maxSpeed,
    p.drifting,
    true,
  );

  // Nitro / drift particles.
  if (p.nitroTimer > 0 || p.drifting) {
    const back = p.angle + Math.PI;
    renderer.addParticles([{
      x: p.x + Math.cos(back) * 20 + (Math.random() - 0.5) * 10,
      y: p.y + Math.sin(back) * 20 + (Math.random() - 0.5) * 10,
      size: p.nitroTimer > 0 ? 5 + Math.random() * 4 : 4 + Math.random() * 5,
      color: p.nitroTimer > 0 ? 'rgba(255,150,40,0.8)' : 'rgba(200,200,210,0.45)',
      life: 0.5, maxLife: 0.5,
    }]);
  }
  for (const pt of renderer.particles) pt.life -= dt;
  renderer.particles = renderer.particles.filter((pt) => pt.life > 0);
}

function draw() {
  const ctx = renderer.ctx;
  renderer.time += 1 / 60;
  const p = player();
  if (game.state === 'title') {
    game.startButton = renderer.drawTitle(game.best);
    return;
  }
  const camX = Math.round(game.camX);
  const camY = Math.round(game.camY);
  renderer.drawWorld(camX, camY, game.cars, {
    playerNitroFlash: p.nitroFlash,
  });
  const scored = computePositions();
  const pos = scored.find((s) => s.car.isPlayer);
  renderer.drawHUD({
    lap: p.lapTracker.lap,
    position: pos ? scored.indexOf(pos) + 1 : p.position || 6,
    totalCars: game.cars.length,
    time: game.time,
    bestLap: game.bestLap,
    speedKmh: Math.abs(p.speed) * CONFIG.kmhFactor,
    drifting: p.drifting,
    driftCharge: Math.min(1, p.driftTime / 0.9),
    nitroActive: p.nitroTimer > 0,
    wrongWay: p.lapTracker.wrongWay && game.state === 'racing',
    flashText: game.flashText,
    flashTimer: game.flashTimer,
    cars: game.cars,
  });
  if (game.state === 'countdown') {
    renderer.drawCountdown(game.countdownShown || '3');
  } else if (game.state === 'paused') {
    renderer.drawPause();
  } else if (game.state === 'finished') {
    game.restartButton = renderer.drawResults({
      position: p.position || 6,
      totalCars: game.cars.length,
      time: game.time,
      bestLap: game.bestLap,
    }, game.standings);
  }
}

function handleKeys() {
  if (input.wasPressed('m')) {
    game.muted = sound.toggleMute();
  }
  if (game.state === 'title') {
    if (input.wasPressed('enter') || input.wasPressed(' ')) startRace();
  } else if (game.state === 'racing') {
    if (input.wasPressed('p')) {
      game.state = 'paused';
      sound.setEngine(0, false, false);
      statusEl.textContent = 'Paused.';
    }
    if (input.wasPressed('r')) startRace();
  } else if (game.state === 'paused') {
    if (input.wasPressed('p')) {
      game.state = 'racing';
      statusEl.textContent = 'Resumed.';
    }
    if (input.wasPressed('r')) startRace();
  } else if (game.state === 'finished') {
    if (input.wasPressed('r') || input.wasPressed('enter') || input.wasPressed(' ')) startRace();
  }
  const click = input.consumeClick();
  if (click) {
    sound.ensure();
    if (game.state === 'title' && game.startButton) {
      const b = game.startButton;
      if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
        startRace();
      }
    } else if (game.state === 'finished' && game.restartButton) {
      const b = game.restartButton;
      if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
        startRace();
      }
    }
  }
  input.consumePressed();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  handleKeys();
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

// Debug hook for playtests (headless Chrome via CDP). Read-only state plus
// start/autopilot controls; not part of the game UI.
window.__lantern = {
  get state() { return game.state; },
  get lap() { return player().lapTracker.lap; },
  get position() { return player().position || 6; },
  get speedKmh() { return Math.abs(player().speed) * CONFIG.kmhFactor; },
  get time() { return game.time; },
  get bestLap() { return game.bestLap; },
  get wrongWay() { return player().lapTracker.wrongWay; },
  get offTrack() { return player().offTrack; },
  get drifting() { return player().drifting; },
  get driftTime() { return player().driftTime; },
  get boostTimer() { return player().boostTimer; },
  get nitroTimer() { return player().nitroTimer; },
  get bounced() { return player().bounceTimer > 0; },
  get checkpointsHit() { return player().lapTracker.checkpointsHit; },
  get playerX() { return player().x; },
  get playerY() { return player().y; },
  get playerAngle() { return player().angle; },
  get progress() { return player().lapTracker.unwrapped; },
  get trackLength() { return track.length; },
  trackPointAt(d) { return track.pointAt(d); },
  get standings() { return game.standings; },
  start() { startRace(); },
  setAuto(v) { game.auto = !!v; },
  teleport(x, y) { const p = player(); p.x = x; p.y = y; p.vx = 0; p.vy = 0; },
  setAngle(a) { player().angle = a; },
};

requestAnimationFrame(frame);
