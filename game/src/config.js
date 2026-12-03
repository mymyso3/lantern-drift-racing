// Lantern Drift: Night Market Grand Prix — shared tuning constants.
// One job: every number the game balances on lives here.
export const CONFIG = {
  canvasWidth: 1280,
  canvasHeight: 720,
  worldWidth: 2600,
  worldHeight: 1800,

  // Track.
  trackHalfWidth: 75, // asphalt half-width in world px
  barrierMargin: 46, // how far past the asphalt edge the barrier sits
  laps: 3,
  checkpointFractions: [0.25, 0.5, 0.75],

  // Player car physics (world px / seconds).
  accel: 560,
  brake: 980,
  reverseMax: 200,
  maxSpeed: 640,
  nitroBonus: 300,
  nitroSeconds: 1.25,
  drag: 0.32, // exponential drag per second at full speed
  offTrackDrag: 1.6, // extra drag on grass / market ground
  offTrackMaxSpeed: 300,
  turnRate: 2.9, // rad/s at full steering authority
  driftTurnBoost: 1.55,
  driftGrip: 1.6, // lateral damping while drifting (vs 9 normal)
  normalGrip: 9,
  driftMinSpeed: 170,
  driftMinSeconds: 0.35, // hold a drift this long to earn a boost
  driftBoostMax: 280,
  boostSeconds: 0.9,

  // AI rivals.
  aiCount: 5,
  aiSkill: [0.97, 0.94, 0.9, 0.86, 0.82], // fraction of player max speed
  aiLookahead: 240,
  aiCornerSlow: 0.55, // slowest fraction of top speed in a tight corner

  // Presentation.
  kmhFactor: 0.34, // px/s -> displayed km/h
  minimapWidth: 210,
  minimapHeight: 150,
};

export const RIVAL_NAMES = ['Lumen', 'Kite', 'Pepper', 'Mochi', 'Tofu'];
export const RIVAL_COLORS = ['#ff5d8f', '#4fc3f7', '#ff8a3d', '#b388ff', '#7ee081'];
export const PLAYER_COLOR = '#ffd23f';

export const GATE_FRACTIONS = [0.3, 0.72]; // lantern nitro gates, lap fraction
