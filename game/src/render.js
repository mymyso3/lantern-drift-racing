// All drawing: night-market world, cars, HUD, minimap and screens.
// Canvas only — no images, everything is drawn.
import { CONFIG } from './config.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fmtTime(seconds) {
  if (seconds == null || !isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export class Renderer {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.particles = [];
    this.time = 0;
  }

  addParticles(list) {
    this.particles.push(...list);
  }

  // ---- world ------------------------------------------------------------
  drawWorld(camX, camY, cars, race) {
    const ctx = this.ctx;
    const W = CONFIG.canvasWidth;
    const H = CONFIG.canvasHeight;
    const t = this.time;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0a0e1c';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(-camX, -camY);

    // Distant city glow at the world corners.
    for (const [gx, gy, col] of [[120, 120, 'rgba(122,92,255,0.10)'], [2480, 120, 'rgba(47,168,216,0.10)'], [1300, 1700, 'rgba(242,165,65,0.08)']]) {
      const g = ctx.createRadialGradient(gx, gy, 20, gx, gy, 420);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(gx - 420, gy - 420, 840, 840);
    }

    this.drawStalls(ctx);
    this.drawTrack(ctx, t);
    this.drawGates(ctx, t);
    this.drawSkids(ctx, cars);
    for (const car of cars) this.drawCar(ctx, car, t);
    this.drawParticles(ctx);
    ctx.restore();

    // Nitro screen glow (screen space).
    if (race.playerNitroFlash > 0) {
      const a = Math.min(0.28, race.playerNitroFlash * 0.4);
      const g = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 700);
      g.addColorStop(0, 'rgba(255,180,60,0)');
      g.addColorStop(1, `rgba(255,180,60,${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  drawStalls(ctx) {
    for (const s of this.track.stalls) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      // Warm glow under the awning.
      const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 90);
      g.addColorStop(0, `rgba(255,190,90,${0.16 * s.glow})`);
      g.addColorStop(1, 'rgba(255,190,90,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-90, -90, 180, 180);
      // Stall body + striped awning.
      ctx.fillStyle = '#1b2334';
      ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
      ctx.fillStyle = s.color;
      ctx.fillRect(-s.w / 2, -s.h / 2, s.w, 14);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let x = -s.w / 2; x < s.w / 2; x += 18) ctx.fillRect(x, -s.h / 2, 9, 14);
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(-s.w / 2 + 8, -s.h / 2 + 24, s.w - 16, 4);
      ctx.restore();
    }
  }

  drawTrack(ctx, t) {
    const pts = this.track.points;
    const n = pts.length;
    const half = CONFIG.trackHalfWidth;

    const strokePath = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    };

    // Asphalt bed, edge lines, centre dashes.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2b3346';
    ctx.lineWidth = half * 2 + 10;
    strokePath();
    ctx.stroke();
    ctx.strokeStyle = '#232a38';
    ctx.lineWidth = half * 2;
    strokePath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,240,240,0.75)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 30]);
    strokePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    // Edge lines: offset the polyline by +/- (half - 4).
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const idx = i % n;
        const tx = this.track.tangent[idx * 2];
        const ty = this.track.tangent[idx * 2 + 1];
        const px = pts[idx][0] + -ty * side * (half - 4);
        const py = pts[idx][1] + tx * side * (half - 4);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Red/white kerbs where the track bends hard.
    for (let i = 0; i < n; i += 2) {
      if (this.track.curvature[i] < 0.09) continue;
      const tx = this.track.tangent[i * 2];
      const ty = this.track.tangent[i * 2 + 1];
      const red = (Math.floor(i / 6) % 2) === 0;
      ctx.fillStyle = red ? '#d23b2e' : '#f2ede2';
      for (const side of [-1, 1]) {
        const cx = pts[i][0] + -ty * side * (half + 2);
        const cy = pts[i][1] + tx * side * (half + 2);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.atan2(ty, tx));
        ctx.fillRect(-4, -5, 8, 10);
        ctx.restore();
      }
    }

    // Start/finish: chequered band + gantry.
    const s0 = pts[0];
    const stx = this.track.tangent[0];
    const sty = this.track.tangent[1];
    ctx.save();
    ctx.translate(s0[0], s0[1]);
    ctx.rotate(Math.atan2(sty, stx));
    for (let r = -3; r < 3; r++) {
      for (let c = -half; c < half; c += 12) {
        ctx.fillStyle = ((r + Math.floor(c / 12)) % 2 === 0) ? '#f2ede2' : '#151515';
        ctx.fillRect(r * 6, c, 6, 12);
      }
    }
    ctx.restore();
    // Gantry posts + banner.
    const nx = -sty;
    const ny = stx;
    for (const side of [-1, 1]) {
      const gx = s0[0] + nx * side * (half + 14);
      const gy = s0[1] + ny * side * (half + 14);
      ctx.fillStyle = '#3a4358';
      ctx.fillRect(gx - 5, gy - 5, 10, 10);
    }
    ctx.save();
    ctx.translate(s0[0] - stx * 30, s0[1] - sty * 30);
    ctx.rotate(Math.atan2(sty, stx));
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(-4, -half - 14, 8, (half + 14) * 2);
    ctx.fillStyle = '#141824';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('L A N T E R N   D R I F T', 0, 0);
    ctx.restore();

    // Lantern posts along both edges, gently pulsing.
    for (const L of this.track.lanterns) {
      const pulse = 0.75 + 0.25 * Math.sin(t * 2.4 + L.phase);
      const g = ctx.createRadialGradient(L.x, L.y, 2, L.x, L.y, 26);
      g.addColorStop(0, `rgba(255,176,66,${0.85 * pulse})`);
      g.addColorStop(0.35, `rgba(255,140,60,${0.35 * pulse})`);
      g.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(L.x, L.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a2c1c';
      ctx.fillRect(L.x - 2, L.y - 2, 4, 4);
      ctx.fillStyle = '#ffb042';
      ctx.beginPath();
      ctx.arc(L.x, L.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawGates(ctx, t) {
    for (let g = 0; g < this.track.gates.length; g++) {
      const gate = this.track.gates[g];
      const tx = this.track.tangent[gate.index * 2];
      const ty = this.track.tangent[gate.index * 2 + 1];
      const nx = -ty;
      const ny = tx;
      const half = CONFIG.trackHalfWidth;
      const glow = 0.6 + 0.4 * Math.sin(t * 3 + g * 2);
      ctx.save();
      ctx.translate(gate.x, gate.y);
      ctx.rotate(Math.atan2(ty, tx));
      ctx.strokeStyle = `rgba(255,176,66,${0.85 * glow})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, -half);
      ctx.lineTo(0, half);
      ctx.stroke();
      // Lanterns on the arch.
      for (const yy of [-half, -half / 2, 0, half / 2, half]) {
        const gr = ctx.createRadialGradient(0, yy, 1, 0, yy, 16);
        gr.addColorStop(0, `rgba(255,200,90,${0.9 * glow})`);
        gr.addColorStop(1, 'rgba(255,200,90,0)');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(0, yy, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff5d3d';
        ctx.beginPath();
        ctx.arc(0, yy, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffe9b0';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NITRO', 0, -half - 14);
      ctx.restore();
    }
  }

  drawSkids(ctx, cars) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const car of cars) {
      for (const s of car.skid) {
        ctx.strokeStyle = `rgba(8,8,12,${s.alpha})`;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(s.x - Math.cos(s.angle) * 9, s.y - Math.sin(s.angle) * 9);
        ctx.lineTo(s.x + Math.cos(s.angle) * 9, s.y + Math.sin(s.angle) * 9);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawCar(ctx, car, t) {
    const x = car.x;
    const y = car.y;
    // Soft shadow.
    ctx.save();
    ctx.translate(x + 3, y + 5);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, -19, -11, 38, 22, 7);
    ctx.fill();
    ctx.restore();

    // Headlight cones (only really visible at night).
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(car.angle);
    const beam = ctx.createLinearGradient(18, 0, 120, 0);
    beam.addColorStop(0, 'rgba(255,240,180,0.30)');
    beam.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(16, -7);
    ctx.lineTo(120, -34);
    ctx.lineTo(120, 34);
    ctx.lineTo(16, 7);
    ctx.closePath();
    ctx.fill();

    // Body.
    ctx.fillStyle = car.color;
    roundRect(ctx, -19, -11, 38, 22, 7);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    // Cabin + stripe.
    ctx.fillStyle = 'rgba(20,26,40,0.85)';
    roundRect(ctx, -6, -8, 14, 16, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-19, -2, 38, 4);
    // Headlights / taillights.
    ctx.fillStyle = '#fff6c0';
    ctx.fillRect(16, -9, 3, 4);
    ctx.fillRect(16, 5, 3, 4);
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(-19, -9, 3, 4);
    ctx.fillRect(-19, 5, 3, 4);
    // Nitro flame.
    if (car.nitroTimer > 0) {
      const fl = 14 + Math.random() * 14;
      ctx.fillStyle = 'rgba(255,150,40,0.9)';
      ctx.beginPath();
      ctx.moveTo(-19, -6);
      ctx.lineTo(-19 - fl, 0);
      ctx.lineTo(-19, 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Name tag above AI cars.
    if (!car.isPlayer) {
      ctx.save();
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(car.name, x, y - 24);
      ctx.restore();
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---- HUD (screen space) ----------------------------------------------
  drawHUD(race) {
    const ctx = this.ctx;
    const W = CONFIG.canvasWidth;
    const H = CONFIG.canvasHeight;
    ctx.save();
    ctx.textBaseline = 'middle';

    // Lap counter, top centre.
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(`LAP ${Math.min(race.lap, CONFIG.laps)}/${CONFIG.laps}`, W / 2 + 2, 32);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`LAP ${Math.min(race.lap, CONFIG.laps)}/${CONFIG.laps}`, W / 2, 30);
    // Position under it.
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(`${ordinal(race.position)} / ${race.totalCars}`, W / 2, 66);

    // Race timer, top-right.
    ctx.textAlign = 'right';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fmtTime(race.time), W - 24, 30);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = '#b8c0d8';
    ctx.fillText(`BEST ${fmtTime(race.bestLap)}`, W - 24, 58);

    // Speed, bottom-right.
    ctx.textAlign = 'right';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.round(race.speedKmh)}`, W - 84, H - 44);
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillStyle = '#b8c0d8';
    ctx.fillText('km/h', W - 24, H - 40);

    // Drift / nitro meter, above the speed.
    if (race.drifting || race.driftCharge > 0.05 || race.nitroActive) {
      const bw = 180;
      const bx = W - 24 - bw;
      const by = H - 96;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      roundRect(ctx, bx, by, bw, 14, 7);
      ctx.fill();
      const frac = race.nitroActive ? 1 : race.driftCharge;
      ctx.fillStyle = race.nitroActive ? '#ff9a3d' : '#ffd23f';
      if (frac > 0) {
        roundRect(ctx, bx, by, bw * Math.min(1, frac), 14, 7);
        ctx.fill();
      }
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffd23f';
      ctx.fillText(race.nitroActive ? 'NITRO!' : race.drifting ? 'DRIFT…' : 'BOOST READY', W - 24, by - 12);
    }

    // Wrong-way warning.
    if (race.wrongWay) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillStyle = '#ff5040';
      ctx.fillText('⚠ WRONG WAY', W / 2, 130);
    }

    // Lap / nitro flash messages.
    if (race.flashText && race.flashTimer > 0) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.globalAlpha = Math.min(1, race.flashTimer);
      ctx.fillStyle = '#ffd23f';
      ctx.fillText(race.flashText, W / 2, H / 2 - 120);
      ctx.globalAlpha = 1;
    }

    // Minimap, bottom-left.
    this.drawMinimap(race);

    // Mute hint, above the minimap (its top edge is at H - 170).
    ctx.textAlign = 'left';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(184,192,216,0.8)';
    ctx.fillText('P pause · M mute · R restart', 24, H - 178);
    ctx.restore();
  }

  drawMinimap(race) {
    const ctx = this.ctx;
    const mw = CONFIG.minimapWidth;
    const mh = CONFIG.minimapHeight;
    const mx = 20;
    const my = CONFIG.canvasHeight - mh - 20;
    ctx.save();
    ctx.fillStyle = 'rgba(6,10,22,0.72)';
    roundRect(ctx, mx, my, mw, mh, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const sx = mw / CONFIG.worldWidth;
    const sy = mh / CONFIG.worldHeight;
    const px = (x) => mx + x * sx;
    const py = (y) => my + y * sy;
    // Track outline.
    ctx.strokeStyle = '#8b93a8';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const pts = this.track.points;
    ctx.moveTo(px(pts[0][0]), py(pts[0][1]));
    for (let i = 1; i < pts.length; i += 3) ctx.lineTo(px(pts[i][0]), py(pts[i][1]));
    ctx.closePath();
    ctx.stroke();
    // Dots: rivals white, player gold.
    for (const c of race.cars) {
      ctx.fillStyle = c.isPlayer ? '#ffd23f' : '#ffffff';
      ctx.beginPath();
      ctx.arc(px(c.x), py(c.y), c.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- screens ------------------------------------------------------------
  drawTitle(best) {
    const ctx = this.ctx;
    const W = CONFIG.canvasWidth;
    const H = CONFIG.canvasHeight;
    ctx.save();
    // Night backdrop: gradient + a few glowing lanterns.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a0e1c');
    g.addColorStop(0.6, '#131a30');
    g.addColorStop(1, '#1c1430');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) {
      const lx = ((i * 173) % 1200) + 40;
      const ly = 60 + ((i * 97) % 220);
      const r = 3 + (i % 3);
      const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, 26);
      lg.addColorStop(0, 'rgba(255,176,66,0.8)');
      lg.addColorStop(1, 'rgba(255,176,66,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, ly, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb042';
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText('LANTERN DRIFT', W / 2, 150);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText('Night Market Grand Prix', W / 2, 200);
    ctx.fillStyle = '#b8c0d8';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('3 laps · 6 cars · drift the corners, thread the lantern gates', W / 2, 244);

    // Controls card.
    ctx.fillStyle = 'rgba(6,10,22,0.66)';
    roundRect(ctx, W / 2 - 300, 290, 600, 150, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '19px system-ui, sans-serif';
    ctx.fillText('↑ / W  accelerate      ↓ / S  brake · reverse', W / 2, 322);
    ctx.fillText('← → / A D  steer      SPACE  handbrake drift', W / 2, 352);
    ctx.fillText('P  pause      M  mute      R  restart', W / 2, 382);
    ctx.fillStyle = '#ffd98a';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('Drift a corner to charge a boost · lantern gates give nitro', W / 2, 414);

    // Start button.
    ctx.fillStyle = '#ffd23f';
    roundRect(ctx, W / 2 - 130, 480, 260, 64, 12);
    ctx.fill();
    ctx.fillStyle = '#141824';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText('START RACE', W / 2, 512);
    ctx.fillStyle = '#b8c0d8';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('or press Enter', W / 2, 576);
    if (best) {
      ctx.fillStyle = '#7ee081';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(`Best finish: ${ordinal(best.position)} / 6 — ${fmtTime(best.time)}`, W / 2, 616);
    }
    ctx.restore();
    return { x: W / 2 - 130, y: 480, w: 260, h: 64 };
  }

  drawCountdown(n) {
    const ctx = this.ctx;
    const W = CONFIG.canvasWidth;
    const H = CONFIG.canvasHeight;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 120px system-ui, sans-serif';
    ctx.fillStyle = n === 'GO!' ? '#7ee081' : '#ffd23f';
    ctx.fillText(n, W / 2, H / 2 - 40);
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Get ready…', W / 2, H / 2 + 40);
    ctx.restore();
  }

  drawPause() {
    const ctx = this.ctx;
    const W = CONFIG.canvasWidth;
    const H = CONFIG.canvasHeight;
    ctx.save();
    ctx.fillStyle = 'rgba(4,6,14,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2 - 20);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillStyle = '#b8c0d8';
    ctx.fillText('P to resume · R to restart', W / 2, H / 2 + 30);
    ctx.restore();
  }

  drawResults(race, standings) {
    const ctx = this.ctx;
    const W = CONFIG.canvasWidth;
    const H = CONFIG.canvasHeight;
    ctx.save();
    ctx.fillStyle = 'rgba(4,6,14,0.78)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText(race.position === 1 ? '🏆 YOU WIN!' : 'RACE COMPLETE', W / 2, 96);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`You finished ${ordinal(race.position)} of ${race.totalCars}`, W / 2, 142);
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillStyle = '#b8c0d8';
    ctx.fillText(`Total time  ${fmtTime(race.time)}      Best lap  ${fmtTime(race.bestLap)}`, W / 2, 182);

    // Standings table.
    const tx = W / 2 - 260;
    const ty = 220;
    ctx.textAlign = 'left';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('POS', tx, ty);
    ctx.fillText('DRIVER', tx + 80, ty);
    ctx.fillText('TIME', tx + 330, ty);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(tx, ty + 12, 520, 2);
    standings.forEach((s, i) => {
      const y = ty + 44 + i * 34;
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillStyle = s.isPlayer ? '#ffd23f' : '#ffffff';
      ctx.fillText(ordinal(i + 1), tx, y);
      ctx.fillText(s.name + (s.isPlayer ? '  (you)' : ''), tx + 80, y);
      ctx.fillText(s.time == null ? '—' : fmtTime(s.time), tx + 330, y);
    });

    // Restart button.
    ctx.fillStyle = '#ffd23f';
    roundRect(ctx, W / 2 - 130, H - 110, 260, 60, 12);
    ctx.fill();
    ctx.fillStyle = '#141824';
    ctx.textAlign = 'center';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('RACE AGAIN', W / 2, H - 80);
    ctx.restore();
    return { x: W / 2 - 130, y: H - 110, w: 260, h: 60 };
  }
}

export { fmtTime, ordinal };
