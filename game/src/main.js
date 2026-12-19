// Skyring Courier — an original island flight game.
// Chase view over a sunlit archipelago: thread eight golden rings in order,
// then put the little red plane down gently on the island runway.
// Pure canvas 2D pseudo-3D, no libraries, no network, all art and sound in code.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

// ---------- deterministic little random ----------
let seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function rr(a, b) { return a + rnd() * (b - a); }

// ---------- course ----------
const RING_R = 17;
const RINGS = [
  { x: 0,    y: 62, z: 260 },
  { x: -90,  y: 78, z: 520 },
  { x: 60,   y: 55, z: 800 },
  { x: 170,  y: 92, z: 1080 },
  { x: 40,   y: 70, z: 1360 },
  { x: -150, y: 100, z: 1640 },
  { x: -60,  y: 58, z: 1920 },
  { x: 90,   y: 66, z: 2180 },
];
const RUNWAY = { x: 90, z: 2620, len: 340, wid: 34 }; // heading north (+z), threshold at z-len/2
const TIME_LIMIT = 240;

// islands: centre, radius, peak height, hue variant
const ISLANDS = [];
(function buildWorld() {
  const spots = [
    [-260, 180, 210, 26], [300, 420, 240, 34], [-320, 760, 260, 44], [330, 980, 230, 30],
    [-40, 1180, 200, 22], [380, 1420, 270, 52], [-380, 1620, 250, 38], [60, 1820, 190, 20],
    [-300, 2080, 240, 30], [340, 2280, 220, 26], [90, 2620, 330, 10], [-420, 2620, 260, 42],
    [520, 2620, 280, 36], [0, -260, 300, 18], [-520, 400, 300, 48], [560, 700, 320, 40],
    [-560, 1200, 320, 55], [580, 1800, 300, 34], [-540, 2300, 300, 44], [40, 3100, 380, 24],
  ];
  for (const [x, z, r, h] of spots) {
    const isl = { x, z, r, h, trees: [], houses: [], peak: rr(-0.3, 0.3) };
    const nT = Math.floor(r / 9);
    for (let i = 0; i < nT; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r * 0.82;
      isl.trees.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, s: rr(0.7, 1.5) });
    }
    if (h < 34 && r > 200) { // a little harbour town on the low islands
      const nH = 14 + Math.floor(rnd() * 10);
      for (let i = 0; i < nH; i++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r * 0.45;
        isl.houses.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, w: rr(7, 13), h: rr(6, 17),
          c: ['#f6e3c5', '#f2b8a0', '#cfe3f2', '#f7f0d8', '#e8a2a2'][Math.floor(rnd() * 5)] });
      }
    }
    ISLANDS.push(isl);
  }
})();
const CLOUDS = [];
for (let i = 0; i < 46; i++) CLOUDS.push({ x: rr(-900, 900), y: rr(120, 210), z: rr(-200, 3200), s: rr(26, 70) });
const BOATS = [];
for (let i = 0; i < 9; i++) BOATS.push({ x: rr(-600, 600), z: rr(0, 3000), a: rr(0, 6.28), v: rr(1.5, 3.5) });

function groundHeight(x, z) {
  let g = 0;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z, d = Math.hypot(dx, dz);
    if (d < isl.r) {
      const t = 1 - d / isl.r;
      g = Math.max(g, isl.h * t * t * (3 - 2 * t) + 2.2 * t);
    }
  }
  // flatten the runway island strip
  if (Math.abs(x - RUNWAY.x) < RUNWAY.wid * 1.5 && Math.abs(z - RUNWAY.z) < RUNWAY.len * 0.72) g = Math.min(g, 3);
  return g;
}

// ---------- state ----------
const S = {
  mode: 'title', // title | play | won | crashed | timeout
  t: 0, timeLeft: TIME_LIMIT, score: 0, ring: 0, msg: '', msgT: 0,
  shake: 0, paused: false, muted: false, best: +(localStorage.getItem('skyring-best') || 0),
  endReason: '', finalScore: 0,
};
const P = { x: 0, y: 64, z: -40, yaw: 0, pitch: 0, bank: 0, speed: 46, throttle: 0.62, prop: 0, vy: 0 };
let particles = [], trail = [];

function reset(toPlay) {
  P.x = 0; P.y = 64; P.z = -40; P.yaw = 0; P.pitch = 0; P.bank = 0;
  P.speed = 46; P.throttle = 0.62; P.vy = 0;
  S.ring = 0; S.score = 0; S.timeLeft = TIME_LIMIT; S.msg = ''; S.msgT = 0;
  S.shake = 0; S.paused = false; S.endReason = ''; particles = []; trail = [];
  S.mode = toPlay ? 'play' : 'title';
  say(toPlay ? 'Fly through ring 1, the big golden ring ahead.' : 'Skyring Courier. Press Enter to fly.');
}
function say(t) { statusEl.textContent = t; }
function banner(t, dur = 2.4) { S.msg = t; S.msgT = dur; say(t); }

// ---------- audio (starts on first interaction) ----------
let AC = null, engineOsc = null, engineGain = null, engineFilter = null;
function audio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 82;
    const sub = AC.createOscillator(); sub.type = 'square'; sub.frequency.value = 41;
    engineFilter = AC.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    const subGain = AC.createGain(); subGain.gain.value = 0.5;
    engineOsc.connect(engineFilter); sub.connect(subGain); subGain.connect(engineFilter);
    engineFilter.connect(engineGain); engineGain.connect(AC.destination);
    engineOsc.start(); sub.start();
  } catch (e) { AC = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slide = 0) {
  if (!AC || S.muted) return;
  const t0 = AC.currentTime + when;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noiseBurst(dur, vol, freq) {
  if (!AC || S.muted) return;
  const n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = AC.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(AC.destination); src.start();
}
const sfx = {
  ring() { tone(880, 0.16, 'sine', 0.18); tone(1318, 0.28, 'sine', 0.16, 0.09); },
  click() { tone(660, 0.07, 'triangle', 0.1); },
  warn() { tone(392, 0.14, 'square', 0.06); },
  crash() { noiseBurst(0.7, 0.4, 500); tone(90, 0.7, 'sine', 0.3, 0, -55); },
  splash() { noiseBurst(0.8, 0.3, 1100); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.34, 'triangle', 0.17, i * 0.14)); },
  touch() { noiseBurst(0.18, 0.14, 700); tone(196, 0.2, 'sine', 0.12); },
};

// ---------- input ----------
const keys = {};
let mouseX = 0, mouseY = 0, mouseSeen = false, touchSteer = null;
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; audio();
  if (e.code === 'Enter' || e.code === 'Space') {
    if (S.mode !== 'play') { reset(true); sfx.click(); }
  }
  if (e.code === 'KeyR' && S.mode !== 'title') { reset(true); sfx.click(); }
  if (e.code === 'KeyP' && S.mode === 'play') S.paused = !S.paused;
  if (e.code === 'KeyM') { S.muted = !S.muted; banner(S.muted ? 'Sound off' : 'Sound on', 1.2); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('mousemove', (e) => {
  mouseX = (e.clientX / W) * 2 - 1; mouseY = (e.clientY / H) * 2 - 1; mouseSeen = true;
});
canvas.addEventListener('mousedown', () => { audio(); if (S.mode !== 'play') { reset(true); sfx.click(); } });
canvas.addEventListener('touchstart', (e) => {
  audio();
  if (S.mode !== 'play') { reset(true); return; }
  const t = e.touches[0]; touchSteer = { x: t.clientX, y: t.clientY };
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  if (!touchSteer) return;
  const t = e.touches[0];
  mouseX = Math.max(-1, Math.min(1, (t.clientX - touchSteer.x) / 110));
  mouseY = Math.max(-1, Math.min(1, (t.clientY - touchSteer.y) / 110));
  mouseSeen = true;
}, { passive: true });
canvas.addEventListener('touchend', () => { touchSteer = null; mouseX = 0; mouseY = 0; });

// ---------- flight model ----------
function endGame(mode, reason) {
  S.mode = mode; S.endReason = reason;
  const timeBonus = mode === 'won' ? Math.round(S.timeLeft) * 5 : 0;
  S.finalScore = S.score + timeBonus;
  if (S.finalScore > S.best) { S.best = S.finalScore; try { localStorage.setItem('skyring-best', S.best); } catch (e) {} }
  if (mode === 'won') { sfx.win(); banner('Touchdown! Delivery complete.', 4); }
  else if (mode === 'timeout') { sfx.warn(); banner('Out of time — the courier shift ends.', 4); }
  else { banner(reason, 4); }
  say(reason + ' Press Enter to fly again.');
}

function update(dt) {
  S.t += dt;
  if (S.msgT > 0) S.msgT -= dt;
  S.shake = Math.max(0, S.shake - dt * 2.2);
  for (const b of BOATS) { b.x += Math.sin(b.a) * b.v * dt; b.z += Math.cos(b.a) * b.v * dt; }

  const autopilot = S.mode === 'title';
  if (S.mode === 'play' && !S.paused) {
    S.timeLeft -= dt;
    if (S.timeLeft <= 0) { S.timeLeft = 0; endGame('timeout', 'The sun set on the route.'); }
  }
  if (S.mode === 'won' || S.mode === 'crashed' || S.mode === 'timeout') {
    P.speed = Math.max(0, P.speed - 26 * dt); P.prop += dt * P.speed * 0.6;
    updateParticles(dt); updateEngine(); return;
  }
  if (S.paused) return;

  // steering: keyboard, else mouse offset from centre
  let rollIn = 0, pitchIn = 0;
  if (keys.ArrowLeft || keys.KeyA) rollIn -= 1;
  if (keys.ArrowRight || keys.KeyD) rollIn += 1;
  if (keys.ArrowUp || keys.KeyW) pitchIn -= 1;   // nose up = climb
  if (keys.ArrowDown || keys.KeyS) pitchIn += 1; // nose down = descend
  if (!rollIn && !pitchIn && mouseSeen && !autopilot) {
    rollIn = Math.max(-1, Math.min(1, mouseX * 1.5));
    pitchIn = Math.max(-1, Math.min(1, mouseY * 1.5));
  }
  if (autopilot) { // gentle scenic weave behind the title
    rollIn = Math.sin(S.t * 0.35) * 0.45;
    pitchIn = Math.sin(S.t * 0.5) * 0.25 - (P.y - 66) * 0.02;
    if (P.z > 900) { P.z = -40; P.x = 0; P.yaw = 0; }
  }
  if (keys.ShiftLeft || keys.ShiftRight || keys.Equal) P.throttle = Math.min(1, P.throttle + dt * 0.55);
  if (keys.ControlLeft || keys.ControlRight || keys.Minus) P.throttle = Math.max(0, P.throttle - dt * 0.55);
  if (keys.Space && S.mode === 'play') P.throttle = Math.max(0, P.throttle - dt * 1.4); // air brake

  const targetBank = rollIn * 0.95;
  P.bank += (targetBank - P.bank) * Math.min(1, dt * 4.2);
  P.yaw += Math.sin(P.bank) * dt * 0.85;
  const targetPitch = -pitchIn * 0.42;
  P.pitch += (targetPitch - P.pitch) * Math.min(1, dt * 3.4);

  const targetSpeed = 16 + P.throttle * 62 - Math.sin(P.pitch) * 26;
  P.speed += (targetSpeed - P.speed) * Math.min(1, dt * 0.9);
  P.speed = Math.max(9, Math.min(92, P.speed));

  const prev = { x: P.x, y: P.y, z: P.z };
  const fx = Math.sin(P.yaw) * Math.cos(P.pitch), fz = Math.cos(P.yaw) * Math.cos(P.pitch);
  P.vy = Math.sin(P.pitch) * P.speed - Math.max(0, 26 - P.speed) * 0.55; // stall sink at low speed
  P.x += fx * P.speed * dt;
  P.z += fz * P.speed * dt;
  P.y += P.vy * dt;
  P.y = Math.min(P.y, 240);
  P.prop += dt * (14 + P.speed * 1.5);

  // wingtip trails
  if (P.speed > 34 && (Math.abs(P.bank) > 0.35 || S.t % 0.05 < dt)) {
    const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    for (const s of [-1, 1]) trail.push({ x: P.x + rx * 7.5 * s, y: P.y - 0.4, z: P.z + rz * 7.5 * s, life: 0.9 });
  }
  trail = trail.filter((p) => (p.life -= dt) > 0);
  updateParticles(dt);

  if (S.mode !== 'play') { updateEngine(); return; }

  // ring pass: crossed the ring plane within its radius
  if (S.ring < RINGS.length) {
    const r = RINGS[S.ring];
    const before = (prev.z - r.z), after = (P.z - r.z);
    const radial = Math.hypot(P.x - r.x, P.y - r.y);
    const nearDist = Math.hypot(P.x - r.x, P.y - r.y, P.z - r.z);
    if (((before < 0 && after >= 0) || (before > 0 && after <= 0)) && radial < RING_R) {
      const centred = Math.max(0, 1 - radial / RING_R);
      const pts = 300 + Math.round(centred * 300);
      S.score += pts; S.ring++;
      burst(r.x, r.y, r.z, '#ffd94d', 42); sfx.ring(); S.shake = Math.max(S.shake, 0.12);
      banner(S.ring < RINGS.length ? `Ring ${S.ring} of ${RINGS.length}  +${pts} — next ring ahead!`
                                   : `All ${RINGS.length} rings!  +${pts} — now land on the runway.`, 2.6);
    } else if (nearDist < RING_R * 0.9 && Math.abs(after) < 3 && radial >= RING_R) {
      // clipped the rim: wobble, no credit
      S.shake = Math.max(S.shake, 0.35);
    }
  }

  // ground contact
  const g = groundHeight(P.x, P.z);
  const onRunway = Math.abs(P.x - RUNWAY.x) < RUNWAY.wid / 2 && Math.abs(P.z - RUNWAY.z) < RUNWAY.len / 2;
  if (P.y <= g + 1.6) {
    if (onRunway && S.ring >= RINGS.length) {
      const gentle = P.vy > -11 && P.speed < 58 && Math.abs(P.bank) < 0.5;
      if (gentle) { P.y = g + 1.6; S.score += 1000; sfx.touch(); endGame('won', 'Smooth landing on the island strip.'); }
      else { burst(P.x, P.y, P.z, '#ff9a3d', 50); sfx.crash(); S.shake = 1; endGame('crashed', 'Too fast and steep — the plane broke up on the runway.'); }
    } else if (onRunway) {
      P.y = g + 1.6; sfx.touch();
      endGame('crashed', `You landed early with ${RINGS.length - S.ring} ring(s) still to fly.`);
    } else if (g <= 0.5) {
      burst(P.x, 2, P.z, '#bfe8ff', 55); sfx.splash(); S.shake = 0.8;
      endGame('crashed', 'Dithed in the sea. The mail is soggy.');
    } else {
      burst(P.x, P.y, P.z, '#ff9a3d', 55); sfx.crash(); S.shake = 1;
      endGame('crashed', 'Crashed into the island hillside.');
    }
  }
  // stall warning
  if (P.speed < 24 && S.mode === 'play' && Math.floor(S.t * 2) !== Math.floor((S.t - dt) * 2)) sfx.warn();
  updateEngine();
}

function burst(x, y, z, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, e = rr(-1, 1), sp = rr(6, 26);
    particles.push({ x, y, z, vx: Math.cos(a) * sp, vy: e * sp * 0.7 + 4, vz: Math.sin(a) * sp, life: rr(0.5, 1.3), color });
  }
}
function updateParticles(dt) {
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= 9 * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);
}
function updateEngine() {
  if (!AC || !engineGain) return;
  const on = (S.mode === 'play' || S.mode === 'title') && !S.muted && !S.paused;
  const target = on ? 0.028 + P.throttle * 0.05 : 0;
  engineGain.gain.setTargetAtTime(target, AC.currentTime, 0.08);
  engineOsc.frequency.setTargetAtTime(58 + P.throttle * 74 + P.speed * 0.35, AC.currentTime, 0.08);
  engineFilter.frequency.setTargetAtTime(320 + P.throttle * 700, AC.currentTime, 0.1);
}

// ---------- projection (chase camera behind and above the plane) ----------
function camera() {
  const back = 21, up = 7.5;
  return {
    x: P.x - Math.sin(P.yaw) * back, y: P.y + up, z: P.z - Math.cos(P.yaw) * back,
    yaw: P.yaw, pitch: P.pitch * 0.55,
  };
}
let CAM = camera();
function project(x, y, z) {
  const dx = x - CAM.x, dy = y - CAM.y, dz = z - CAM.z;
  const sy = Math.sin(-CAM.yaw), cy = Math.cos(-CAM.yaw);
  const rx = dx * cy + dz * sy;          // right (sy = sin(-yaw))
  let rz = dx * sy + dz * cy;            // forward
  const sp = Math.sin(-CAM.pitch), cp = Math.cos(-CAM.pitch);
  const ry = dy * cp - rz * sp;
  rz = dy * sp + rz * cp;
  if (rz < 2.5) return null;
  const f = H * 1.05;
  return { x: W / 2 + (rx / rz) * f, y: H * 0.52 - (ry / rz) * f, s: f / rz, z: rz };
}
function poly(pts, fill, stroke) {
  ctx.beginPath();
  let started = false;
  for (const p of pts) { if (!p) continue; if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y); }
  if (!started) return;
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
}
function ellipseAt(x, y, z, rx, rz2, fill) {
  const pts = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    pts.push(project(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz2));
  }
  poly(pts.filter(Boolean), fill);
}

// ---------- scene ----------
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3d7dc4'); g.addColorStop(0.42, '#7db8e6');
  g.addColorStop(0.55, '#cfe9f7'); g.addColorStop(0.58, '#a8d4ea'); g.addColorStop(1, '#2e7fa8');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun with glow, fixed to the north-east so it swings as you turn
  const sun = project(P.x + Math.sin(0.7) * 4000, 900, P.z + Math.cos(0.7) * 4000);
  if (sun) {
    const rg = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 190);
    rg.addColorStop(0, 'rgba(255,246,200,0.95)'); rg.addColorStop(0.18, 'rgba(255,230,150,0.55)');
    rg.addColorStop(1, 'rgba(255,230,150,0)');
    ctx.fillStyle = rg; ctx.fillRect(sun.x - 200, sun.y - 200, 400, 400);
    ctx.fillStyle = '#fff6cf'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 30, 0, 7); ctx.fill();
  }
  // distant headlands on the horizon
  ctx.fillStyle = 'rgba(90,130,160,0.35)';
  for (let i = 0; i < 7; i++) {
    const hx = ((i * 331 + 140 - P.yaw * 420) % (W + 500) + W + 500) % (W + 500) - 250;
    const hh = 26 + (i % 3) * 17, hy = H * 0.565;
    ctx.beginPath(); ctx.moveTo(hx - 190, hy); ctx.quadraticCurveTo(hx, hy - hh * 2, hx + 190, hy); ctx.fill();
  }
}
function drawSea() {
  // sparkling wave flecks on a ground grid around the plane
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6;
  const step = 90, range = 7;
  const gx = Math.round(P.x / step), gz = Math.round(P.z / step);
  ctx.beginPath();
  for (let i = -range; i <= range; i++) for (let j = 0; j <= range * 2; j++) {
    const x = (gx + i) * step + ((i * 37 + j * 53) % 40), z = (gz + j - 2) * step;
    if (groundHeight(x, z) > 1) continue;
    const a = project(x, 0, z), b = project(x + 16, 0, z);
    if (a && b && a.z < 1500) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  }
  ctx.stroke();
  // boats with wakes
  for (const b of BOATS) {
    const p = project(b.x, 0, b.z); if (!p || p.z > 1400) continue;
    const s = Math.max(1.5, p.s * 5);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - s * 2.4, p.y + s * 1.1); ctx.lineTo(p.x + s * 2.4, p.y + s * 1.1); ctx.fill();
    ctx.fillStyle = '#e4572e'; ctx.fillRect(p.x - s * 0.9, p.y - s * 0.45, s * 1.8, s * 0.55);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(p.x, p.y - s * 0.4); ctx.lineTo(p.x, p.y - s * 2.1); ctx.lineTo(p.x + s * 1.15, p.y - s * 0.4); ctx.fill();
  }
}
function drawIsland(isl) {
  const c = project(isl.x, 0, isl.z);
  if (!c || c.z > 2600) return;
  ellipseAt(isl.x, 0.4, isl.z, isl.r * 1.06, isl.r * 1.06, '#e9d8a6');       // sand ring
  ellipseAt(isl.x, 1.6, isl.z, isl.r * 0.94, isl.r * 0.94, '#58a05c');       // green shore
  // hill cone, shaded in two halves
  const px = isl.x + isl.peak * isl.r, peak = project(px, isl.h + 3, isl.z);
  const left = project(isl.x - isl.r * 0.72, 2, isl.z), right = project(isl.x + isl.r * 0.72, 2, isl.z);
  const mid = project(px, 2, isl.z);
  if (peak && left && mid) poly([left, peak, mid], isl.h > 38 ? '#3f7d4a' : '#4c9455');
  if (peak && right && mid) poly([mid, peak, right], isl.h > 38 ? '#2f653c' : '#3a7d46');
  if (isl.h > 40 && peak) { // pale rocky cap
    const capL = project(px - isl.r * 0.16, isl.h * 0.78, isl.z), capR = project(px + isl.r * 0.16, isl.h * 0.78, isl.z);
    if (capL && capR) poly([capL, peak, capR], '#cfd6d4');
  }
  // houses
  for (const hs of isl.houses) {
    const p = project(hs.x, groundHeight(hs.x, hs.z), hs.z);
    if (!p || p.z > 1500) continue;
    const w = Math.max(1.5, hs.w * p.s * 0.55), h = Math.max(1.5, hs.h * p.s * 0.55);
    ctx.fillStyle = hs.c; ctx.fillRect(p.x - w / 2, p.y - h, w, h);
    ctx.fillStyle = '#b5523c';
    ctx.beginPath(); ctx.moveTo(p.x - w * 0.62, p.y - h); ctx.lineTo(p.x, p.y - h - w * 0.42); ctx.lineTo(p.x + w * 0.62, p.y - h); ctx.fill();
    if (p.z < 700) { ctx.fillStyle = 'rgba(255,214,120,0.95)'; ctx.fillRect(p.x - w * 0.22, p.y - h * 0.62, w * 0.2, h * 0.26); ctx.fillRect(p.x + w * 0.08, p.y - h * 0.62, w * 0.2, h * 0.26); }
  }
  // palm / pine trees
  for (const t of isl.trees) {
    const p = project(t.x, groundHeight(t.x, t.z), t.z);
    if (!p || p.z > 1300) continue;
    const s = Math.max(1.2, 6.5 * t.s * p.s * 0.55);
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = Math.max(1, s * 0.14);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - s); ctx.stroke();
    ctx.fillStyle = '#2e7d46';
    ctx.beginPath(); ctx.arc(p.x, p.y - s * 1.25, s * 0.62, 0, 7); ctx.fill();
    ctx.fillStyle = '#3f9e57';
    ctx.beginPath(); ctx.arc(p.x - s * 0.3, p.y - s * 1.45, s * 0.42, 0, 7); ctx.fill();
  }
}
function drawRunway() {
  const { x, z, len, wid } = RUNWAY, y = 3.2;
  const corners = [
    project(x - wid / 2, y, z - len / 2), project(x + wid / 2, y, z - len / 2),
    project(x + wid / 2, y, z + len / 2), project(x - wid / 2, y, z + len / 2),
  ];
  if (corners.some((c) => !c)) return;
  poly(corners, '#4a4f57');
  // edge lights, threshold bars, centreline dashes, big 09 numerals area
  for (let i = 0; i <= 10; i++) {
    const zz = z - len / 2 + (i / 10) * len;
    for (const s of [-1, 1]) {
      const p = project(x + s * (wid / 2 + 1.5), y + 0.6, zz);
      if (p) { ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.4, p.s * 0.9), 0, 7); ctx.fill(); }
    }
  }
  ctx.fillStyle = '#f4f6f8';
  for (let i = -2; i <= 2; i++) {
    const a = project(x + i * 5.4 - 1.6, y + 0.05, z - len / 2 + 8), b = project(x + i * 5.4 + 1.6, y + 0.05, z - len / 2 + 8);
    const c = project(x + i * 5.4 + 1.6, y + 0.05, z - len / 2 + 34), d = project(x + i * 5.4 - 1.6, y + 0.05, z - len / 2 + 34);
    if (a && b && c && d) poly([a, b, c, d], '#f4f6f8');
  }
  for (let i = 0; i < 7; i++) {
    const zz = z - len / 2 + 52 + i * 38;
    const a = project(x - 1.1, y + 0.05, zz), b = project(x + 1.1, y + 0.05, zz);
    const c = project(x + 1.1, y + 0.05, zz + 20), d = project(x - 1.1, y + 0.05, zz + 20);
    if (a && b && c && d) poly([a, b, c, d], '#f4f6f8');
  }
  // windsock + tower beside the strip
  const tw = project(x + wid / 2 + 26, 3, z - 40);
  if (tw && tw.z < 1600) {
    const s = Math.max(2, tw.s * 3.2);
    ctx.fillStyle = '#eef2f5'; ctx.fillRect(tw.x - s * 0.8, tw.y - s * 4.4, s * 1.6, s * 4.4);
    ctx.fillStyle = '#2b6cb0'; ctx.fillRect(tw.x - s * 1.15, tw.y - s * 5.6, s * 2.3, s * 1.3);
    ctx.fillStyle = '#bfe3ff'; ctx.fillRect(tw.x - s * 1.0, tw.y - s * 5.45, s * 2.0, s * 0.85);
    ctx.fillStyle = '#e4572e'; ctx.fillRect(tw.x - s * 0.8, tw.y - s * 4.4, s * 1.6, s * 0.5);
  }
  const ws = project(x - wid / 2 - 14, 3, z - len / 2 + 30);
  if (ws && ws.z < 1600) {
    const s = Math.max(1.5, ws.s * 2.4), flap = Math.sin(S.t * 6) * s * 0.25;
    ctx.strokeStyle = '#dfe6ec'; ctx.lineWidth = Math.max(1, s * 0.22);
    ctx.beginPath(); ctx.moveTo(ws.x, ws.y); ctx.lineTo(ws.x, ws.y - s * 3.4); ctx.stroke();
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath(); ctx.moveTo(ws.x, ws.y - s * 3.4); ctx.lineTo(ws.x + s * 2.5, ws.y - s * 3.05 + flap);
    ctx.lineTo(ws.x, ws.y - s * 2.7); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(ws.x + s * 0.85, ws.y - s * 3.28 + flap * 0.35); ctx.lineTo(ws.x + s * 1.6, ws.y - s * 3.18 + flap * 0.65);
    ctx.lineTo(ws.x + s * 1.6, ws.y - s * 2.88 + flap * 0.65); ctx.lineTo(ws.x + s * 0.85, ws.y - s * 2.82 + flap * 0.35); ctx.fill();
  }
  // approach light chevrons guiding the final
  if (S.ring >= RINGS.length) {
    for (let i = 1; i <= 5; i++) {
      const p = project(x, y + 1, z - len / 2 - i * 42);
      if (p) {
        const s = Math.max(1.5, p.s * 1.1), pulse = 0.6 + 0.4 * Math.sin(S.t * 5 - i);
        ctx.fillStyle = `rgba(120,255,170,${pulse})`;
        ctx.beginPath(); ctx.moveTo(p.x - s * 2.2, p.y); ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x + s * 2.2, p.y);
        ctx.lineTo(p.x + s * 2.2, p.y - s * 0.7); ctx.lineTo(p.x, p.y + s * 0.3); ctx.lineTo(p.x - s * 2.2, p.y - s * 0.7); ctx.fill();
      }
    }
  }
}
function drawRing(r, idx) {
  const done = idx < S.ring, active = idx === S.ring;
  const c = project(r.x, r.y, r.z);
  if (!c) return;
  const rad = RING_R * c.s;
  if (rad < 3) return;
  const pulse = active ? 1 + Math.sin(S.t * 4) * 0.045 : 1;
  ctx.save();
  ctx.translate(c.x, c.y);
  // support balloons on the active ring so it reads as a floating gate
  if (active) {
    for (const s of [-1, 1]) {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, rad * 0.02);
      ctx.beginPath(); ctx.moveTo(s * rad * 0.72, -rad * 0.7); ctx.lineTo(s * rad * 0.86, -rad * 1.28); ctx.stroke();
      ctx.fillStyle = s < 0 ? '#e4572e' : '#2b9fd8';
      ctx.beginPath(); ctx.ellipse(s * rad * 0.88, -rad * 1.45, rad * 0.17, rad * 0.22, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.ellipse(s * rad * 0.82, -rad * 1.53, rad * 0.06, rad * 0.09, -0.4, 0, 7); ctx.fill();
    }
  }
  ctx.scale(pulse, pulse);
  ctx.lineWidth = Math.max(2.5, rad * 0.14);
  ctx.strokeStyle = done ? 'rgba(140,220,160,0.55)' : active ? '#ffb400' : 'rgba(255,205,80,0.6)';
  ctx.shadowColor = active ? 'rgba(255,180,0,0.85)' : 'transparent';
  ctx.shadowBlur = active ? 26 : 0;
  ctx.beginPath(); ctx.arc(0, 0, rad, 0, 7); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(1.2, rad * 0.045);
  ctx.strokeStyle = done ? 'rgba(220,255,230,0.7)' : '#fff3c4';
  ctx.beginPath(); ctx.arc(0, 0, rad * 1.02, 0, 7); ctx.stroke();
  // chevrons pointing through the middle
  if (active && rad > 26) {
    ctx.fillStyle = 'rgba(255,190,40,0.9)';
    const bob = Math.sin(S.t * 4) * rad * 0.05;
    for (let i = 0; i < 2; i++) {
      const yy = -rad * 0.34 + i * rad * 0.34 + bob;
      ctx.beginPath();
      ctx.moveTo(-rad * 0.3, yy); ctx.lineTo(0, yy + rad * 0.2); ctx.lineTo(rad * 0.3, yy);
      ctx.lineTo(rad * 0.3, yy - rad * 0.13); ctx.lineTo(0, yy + rad * 0.07); ctx.lineTo(-rad * 0.3, yy - rad * 0.13);
      ctx.fill();
    }
  }
  ctx.restore();
  if (active) {
    const dist = Math.round(Math.hypot(P.x - r.x, P.y - r.y, P.z - r.z) * 4);
    label(c.x, c.y - rad - 34, `RING ${idx + 1} · ${dist} m`, '#ffd94d');
  } else if (!done && rad > 14) {
    label(c.x, c.y - rad - 16, `${idx + 1}`, 'rgba(255,240,200,0.9)', 13);
  }
}
function label(x, y, text, color, size = 16) {
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  const w = ctx.measureText(text).width + 18;
  ctx.fillStyle = 'rgba(10,30,50,0.62)';
  roundRect(x - w / 2, y - size - 6, w, size + 13, 8); ctx.fill();
  ctx.fillStyle = color; ctx.fillText(text, x, y + 2);
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawClouds() {
  const sorted = [...CLOUDS].sort((a, b) => (Math.hypot(b.x - P.x, b.z - P.z) - Math.hypot(a.x - P.x, a.z - P.z)));
  for (const cl of sorted) {
    const p = project(cl.x, cl.y, cl.z);
    if (!p || p.z > 2400) continue;
    const s = cl.s * p.s * 0.8;
    if (s < 4) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (const [ox, oy, r] of [[0, 0, 1], [-0.8, 0.18, 0.7], [0.8, 0.15, 0.75], [0.25, -0.35, 0.65]]) {
      ctx.beginPath(); ctx.ellipse(p.x + ox * s, p.y + oy * s * 0.5, r * s, r * s * 0.42, 0, 0, 7); ctx.fill();
    }
    ctx.fillStyle = 'rgba(190,215,235,0.5)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y + s * 0.28, s * 1.05, s * 0.3, 0, 0, 7); ctx.fill();
  }
}
function drawParticles() {
  for (const p of trail) {
    const q = project(p.x, p.y, p.z); if (!q) continue;
    ctx.fillStyle = `rgba(255,255,255,${0.4 * p.life})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1, q.s * 1.5 * (1.6 - p.life)), 0, 7); ctx.fill();
  }
  for (const p of particles) {
    const q = project(p.x, p.y, p.z); if (!q) continue;
    ctx.globalAlpha = Math.min(1, p.life * 1.6);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1.4, q.s * 1.1), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // speed lines at high throttle
  if (P.speed > 62 && S.mode === 'play') {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.sin(S.t * 3 + i) * 0.1;
      const r0 = Math.min(W, H) * (0.34 + ((S.t * 2.2 + i * 0.37) % 0.3));
      ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.7);
      ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 46), H / 2 + Math.sin(a) * (r0 + 46) * 0.7);
    }
    ctx.stroke();
  }
}

// ---------- the little red plane (chase view, centre frame) ----------
function drawPlane() {
  const cx = W / 2, cy = H * 0.60 + Math.sin(S.t * 2.1) * 3 - P.pitch * H * 0.05;
  const u = Math.min(W, H) / 46; // plane scale unit
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-P.bank * 0.82);
  ctx.scale(1, 1 - Math.abs(P.pitch) * 0.35);
  // soft shadow blob far below is skipped (sea); exhaust puffs instead
  // main wing (behind fuselage), red with white tips and roundels
  const wingY = u * 0.4, wingSpan = u * 11.6;
  ctx.fillStyle = '#c92a1e';
  ctx.beginPath();
  ctx.moveTo(-wingSpan, wingY + u * 0.55); ctx.lineTo(-u * 1.1, wingY - u * 0.75);
  ctx.lineTo(u * 1.1, wingY - u * 0.75); ctx.lineTo(wingSpan, wingY + u * 0.55);
  ctx.lineTo(wingSpan, wingY + u * 1.25); ctx.lineTo(-wingSpan, wingY + u * 1.25);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-wingSpan, wingY + u * 0.5, u * 1.7, u * 0.78);
  ctx.fillRect(wingSpan - u * 1.7, wingY + u * 0.5, u * 1.7, u * 0.78);
  for (const s of [-1, 1]) { // roundels
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(s * u * 7.6, wingY + u * 0.62, u * 0.78, 0, 7); ctx.fill();
    ctx.fillStyle = '#2b6cb0'; ctx.beginPath(); ctx.arc(s * u * 7.6, wingY + u * 0.62, u * 0.52, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(s * u * 7.6, wingY + u * 0.62, u * 0.26, 0, 7); ctx.fill();
    // navigation lights: red left, green right, lit
    ctx.fillStyle = s < 0 ? '#ff3b30' : '#2eff7a';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(s * (wingSpan - u * 0.4), wingY + u * 0.85, u * 0.3, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
  }
  // tailplane + fin (closest to camera, bottom)
  ctx.fillStyle = '#c92a1e';
  ctx.beginPath();
  ctx.moveTo(-u * 3.6, u * 3.5); ctx.lineTo(0, u * 2.9); ctx.lineTo(u * 3.6, u * 3.5);
  ctx.lineTo(u * 3.6, u * 4.15); ctx.lineTo(-u * 3.6, u * 4.15); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-u * 3.6, u * 3.5, u * 0.9, u * 0.65); ctx.fillRect(u * 2.7, u * 3.5, u * 0.9, u * 0.65);
  // fuselage: tapered body running away from camera to the nose
  const body = ctx.createLinearGradient(0, -u * 4.4, 0, u * 4.2);
  body.addColorStop(0, '#ff6a4d'); body.addColorStop(0.55, '#e63b26'); body.addColorStop(1, '#b91f14');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -u * 4.55);
  ctx.quadraticCurveTo(u * 1.25, -u * 3.4, u * 1.3, -u * 0.6);
  ctx.quadraticCurveTo(u * 1.15, u * 2.2, u * 0.55, u * 4.05);
  ctx.lineTo(-u * 0.55, u * 4.05);
  ctx.quadraticCurveTo(-u * 1.15, u * 2.2, -u * 1.3, -u * 0.6);
  ctx.quadraticCurveTo(-u * 1.25, -u * 3.4, 0, -u * 4.55);
  ctx.fill();
  // cream cheatline
  ctx.strokeStyle = '#fff2d8'; ctx.lineWidth = u * 0.34;
  ctx.beginPath(); ctx.moveTo(0, -u * 4.2); ctx.quadraticCurveTo(u * 0.95, -u * 1, u * 0.5, u * 3.9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -u * 4.2); ctx.quadraticCurveTo(-u * 0.95, -u * 1, -u * 0.5, u * 3.9); ctx.stroke();
  // vertical fin with star
  ctx.fillStyle = '#e63b26';
  ctx.beginPath();
  ctx.moveTo(-u * 0.16, u * 4.05); ctx.lineTo(-u * 0.16, u * 1.9);
  ctx.quadraticCurveTo(u * 0.1, u * 1.35, u * 0.55, u * 1.75);
  ctx.lineTo(u * 0.5, u * 4.05); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd94d';
  star(u * 0.18, u * 2.55, u * 0.42);
  // canopy: lit glass with pilot silhouette
  const glass = ctx.createLinearGradient(0, -u * 2.5, 0, -u * 0.4);
  glass.addColorStop(0, '#cfeeff'); glass.addColorStop(1, '#4d94c9');
  ctx.fillStyle = glass;
  ctx.beginPath(); ctx.ellipse(0, -u * 1.45, u * 0.82, u * 1.25, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#7a4a21'; // pilot helmet
  ctx.beginPath(); ctx.arc(0, -u * 1.15, u * 0.44, 0, 7); ctx.fill();
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(0, -u * 1.05, u * 0.34, 0, 7); ctx.fill();
  ctx.fillStyle = '#20303f'; // goggles strap
  ctx.fillRect(-u * 0.36, -u * 1.28, u * 0.72, u * 0.2);
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; // glass glint
  ctx.beginPath(); ctx.ellipse(-u * 0.34, -u * 2.05, u * 0.2, u * 0.5, -0.35, 0, 7); ctx.fill();
  // mail sack strapped behind the canopy
  ctx.fillStyle = '#d9a441';
  ctx.beginPath(); ctx.ellipse(0, u * 0.55, u * 0.78, u * 0.62, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#8a5a1d'; ctx.lineWidth = u * 0.14;
  ctx.beginPath(); ctx.moveTo(-u * 0.78, u * 0.55); ctx.lineTo(u * 0.78, u * 0.55); ctx.stroke();
  ctx.fillStyle = '#fff8e6'; ctx.font = `800 ${u * 0.62}px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText('✉', 0, u * 0.78);
  // propeller blur disc at the nose
  ctx.save(); ctx.translate(0, -u * 4.55);
  ctx.fillStyle = 'rgba(40,40,48,0.20)';
  ctx.beginPath(); ctx.ellipse(0, 0, u * 2.5, u * 0.62, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(30,30,38,0.55)'; ctx.lineWidth = u * 0.3;
  for (let i = 0; i < 3; i++) {
    const a = P.prop + i * 2.09;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * u * 2.5, Math.sin(a) * u * 0.62); ctx.stroke();
  }
  ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(0, 0, u * 0.34, 0, 7); ctx.fill();
  ctx.restore();
  ctx.restore();
}
function star(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}

// ---------- HUD ----------
function headingDeg() { return ((P.yaw * 180 / Math.PI) % 360 + 360) % 360; }
function gauge(x, y, r, frac, color, title, value, unit) {
  ctx.fillStyle = 'rgba(8,26,44,0.72)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,245,0.8)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = i % 5 ? 1.4 : 2.6;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  ctx.strokeStyle = color; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y, r * 0.68, Math.PI * 0.75, Math.PI * 0.75 + Math.max(0, Math.min(1, frac)) * Math.PI * 1.5); ctx.stroke();
  const na = Math.PI * 0.75 + Math.max(0, Math.min(1, frac)) * Math.PI * 1.5;
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(na) * r * 0.78, y + Math.sin(na) * r * 0.78); ctx.stroke();
  ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#bfe3ff'; ctx.font = `700 ${r * 0.26}px system-ui, sans-serif`;
  ctx.fillText(title, x, y + r * 0.46);
  ctx.fillStyle = '#ffffff'; ctx.font = `800 ${r * 0.36}px system-ui, sans-serif`;
  ctx.fillText(value, x, y + r * 0.84);
  ctx.fillStyle = '#9fc6e8'; ctx.font = `600 ${r * 0.24}px system-ui, sans-serif`;
  ctx.fillText(unit, x, y - r * 0.42);
}
function drawHUD() {
  const knots = Math.round(P.speed * 2.1), feet = Math.round(P.y * 14), hdg = Math.round(headingDeg());
  // compass tape, top centre
  const cw = Math.min(460, W * 0.5), cx = W / 2, cy = 34;
  ctx.fillStyle = 'rgba(8,26,44,0.66)'; roundRect(cx - cw / 2, 10, cw, 48, 12); ctx.fill();
  ctx.save(); ctx.beginPath(); roundRect(cx - cw / 2, 10, cw, 48, 12); ctx.clip();
  ctx.textAlign = 'center';
  const base = Math.round(hdg / 15) * 15;
  for (let d = -75; d <= 75; d += 15) {
    const deg = ((base + d) % 360 + 360) % 360;
    const x = cx + (base + d - hdg) * (cw / 130);
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.fillStyle = deg % 45 === 0 ? '#ffd94d' : '#cfe9ff';
    ctx.font = `800 ${deg % 45 === 0 ? 19 : 13}px system-ui, sans-serif`;
    ctx.fillText(names[deg] || String(deg).padStart(3, '0'), x, 42);
    ctx.fillRect(x - 1, 46, 2, 8);
  }
  ctx.restore();
  ctx.fillStyle = '#ff5a3c';
  ctx.beginPath(); ctx.moveTo(cx - 8, 58); ctx.lineTo(cx + 8, 58); ctx.lineTo(cx, 68); ctx.fill();
  label(cx, 92, `HDG ${String(hdg).padStart(3, '0')}°`, '#ffffff', 15);

  // score / rings / timer, top left
  ctx.fillStyle = 'rgba(8,26,44,0.66)'; roundRect(14, 14, 236, 104, 14); ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd94d'; ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('✉ SKYRING COURIER', 28, 40);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillText(`SCORE ${S.score}`, 28, 72);
  const mm = Math.floor(S.timeLeft / 60), ss = Math.floor(S.timeLeft % 60);
  ctx.fillStyle = S.timeLeft < 30 ? '#ff7a5c' : '#bfe3ff'; ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText(`⏱ ${mm}:${String(ss).padStart(2, '0')}   BEST ${S.best}`, 28, 98);
  for (let i = 0; i < RINGS.length; i++) {
    const x = 34 + i * 26, y = 132;
    ctx.lineWidth = 4;
    ctx.strokeStyle = i < S.ring ? '#57e389' : i === S.ring ? '#ffb400' : 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke();
    if (i < S.ring) { ctx.fillStyle = '#57e389'; ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('✓', x, y + 4); ctx.textAlign = 'left'; }
  }
  ctx.fillStyle = 'rgba(8,26,44,0.66)'; roundRect(14, 148, 236, 34, 10); ctx.fill();
  ctx.fillStyle = '#ffe9a8'; ctx.font = '800 16px system-ui, sans-serif';
  ctx.fillText(S.ring < RINGS.length ? `◎ Fly through RING ${S.ring + 1} of ${RINGS.length}` : '🛬 Land gently on the runway!', 26, 171);

  drawMinimap();
  // bottom instrument cluster: speed, altitude, throttle — all lit
  const gy = H - 76, gr = 58;
  gauge(W / 2 - 150, gy, gr, knots / 200, '#57e389', 'SPEED', String(knots), 'KNOTS');
  gauge(W / 2 + 150, gy, gr, feet / 3400, '#4db2ff', 'ALTITUDE', String(feet), 'FEET');
  // throttle lever between the gauges
  ctx.fillStyle = 'rgba(8,26,44,0.72)'; roundRect(W / 2 - 52, gy - 58, 104, 116, 14); ctx.fill();
  ctx.fillStyle = '#bfe3ff'; ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('THROTTLE', W / 2, gy - 38);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(W / 2 - 34, gy - 28, 68, 16, 8); ctx.fill();
  const tg = ctx.createLinearGradient(W / 2 - 34, 0, W / 2 + 34, 0);
  tg.addColorStop(0, '#57e389'); tg.addColorStop(0.7, '#ffd94d'); tg.addColorStop(1, '#ff5a3c');
  ctx.fillStyle = tg; roundRect(W / 2 - 34, gy - 28, 68 * P.throttle, 16, 8); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText(`${Math.round(P.throttle * 100)}%`, W / 2, gy + 18);
  ctx.fillStyle = P.speed < 24 ? '#ff7a5c' : '#9fc6e8'; ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText(P.speed < 24 ? '⚠ STALL — nose down!' : `V/S ${P.vy >= 0 ? '+' : ''}${Math.round(P.vy * 14)} ft`, W / 2, gy + 42);
  // artificial horizon dot + bank pointer
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(W / 2 - 90, H * 0.52); ctx.lineTo(W / 2 - 34, H * 0.52);
  ctx.moveTo(W / 2 + 34, H * 0.52); ctx.lineTo(W / 2 + 90, H * 0.52); ctx.stroke();
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath(); ctx.arc(W / 2, H * 0.52, 4, 0, 7); ctx.fill();

  // off-screen / guidance arrow to the current target
  const target = S.ring < RINGS.length ? RINGS[S.ring] : { x: RUNWAY.x, y: 20, z: RUNWAY.z - RUNWAY.len / 2 };
  const tp = project(target.x, target.y, target.z);
  const off = !tp || tp.x < 60 || tp.x > W - 60 || tp.y < 80 || tp.y > H - 160;
  if (off && S.mode === 'play') {
    const bearing = Math.atan2(target.x - P.x, target.z - P.z);
    let rel = bearing - P.yaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const ax = W / 2 + Math.sin(rel) * Math.min(W, H) * 0.36;
    const ay = H * 0.42 - Math.cos(rel) * Math.min(W, H) * 0.1 + (target.y - P.y) * -0.4;
    ctx.save(); ctx.translate(ax, Math.max(110, Math.min(H - 220, ay))); ctx.rotate(rel);
    ctx.fillStyle = '#ffb400'; ctx.shadowColor = 'rgba(255,180,0,0.8)'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(17, 14); ctx.lineTo(0, 5); ctx.lineTo(-17, 14); ctx.closePath(); ctx.fill();
    ctx.restore();
    label(ax, Math.max(110, Math.min(H - 220, ay)) + 48, S.ring < RINGS.length ? `RING ${S.ring + 1}` : 'RUNWAY', '#ffd94d', 14);
  }
  // banner message
  if (S.msgT > 0 && S.msg) {
    ctx.globalAlpha = Math.min(1, S.msgT);
    label(W / 2, H * 0.2, S.msg, '#ffffff', 24);
    ctx.globalAlpha = 1;
  }
  // one-line tutorial
  ctx.fillStyle = 'rgba(8,26,44,0.6)';
  const tut = 'Steer: ← → ↑ ↓ or mouse · Throttle: Shift / Ctrl · Brake: Space · Pause P · Mute M';
  ctx.font = '600 14.5px system-ui, sans-serif';
  const tw = ctx.measureText(tut).width + 28;
  roundRect(W / 2 - tw / 2, H - 32, tw, 24, 8); ctx.fill();
  ctx.fillStyle = '#dff2ff'; ctx.textAlign = 'center'; ctx.fillText(tut, W / 2, H - 15);
  if (S.paused) label(W / 2, H * 0.42, '⏸ PAUSED — press P to resume', '#ffffff', 26);
}
function drawMinimap() {
  const mw = 148, mh = 196, mx = W - mw - 16, my = 14;
  ctx.fillStyle = 'rgba(8,34,54,0.72)'; roundRect(mx, my, mw, mh, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,245,0.7)'; ctx.lineWidth = 2; roundRect(mx, my, mw, mh, 14); ctx.stroke();
  const px = (x) => mx + mw / 2 + x * 0.16, pz = (z) => my + mh - 16 - z * 0.058;
  ctx.save(); ctx.beginPath(); roundRect(mx, my, mw, mh, 14); ctx.clip();
  ctx.fillStyle = 'rgba(88,160,92,0.85)';
  for (const isl of ISLANDS) {
    ctx.beginPath(); ctx.ellipse(px(isl.x), pz(isl.z), isl.r * 0.1, isl.r * 0.036, 0, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#4a4f57';
  ctx.fillRect(px(RUNWAY.x) - 3, pz(RUNWAY.z + RUNWAY.len / 2), 6, RUNWAY.len * 0.058);
  ctx.strokeStyle = 'rgba(255,217,77,0.65)'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(px(0), pz(-40));
  for (const r of RINGS) ctx.lineTo(px(r.x), pz(r.z));
  ctx.lineTo(px(RUNWAY.x), pz(RUNWAY.z)); ctx.stroke(); ctx.setLineDash([]);
  RINGS.forEach((r, i) => {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = i < S.ring ? '#57e389' : i === S.ring ? '#ffb400' : 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(px(r.x), pz(r.z), i === S.ring ? 6.5 : 4.5, 0, 7); ctx.stroke();
  });
  ctx.save(); ctx.translate(px(P.x), pz(P.z)); ctx.rotate(P.yaw);
  ctx.fillStyle = '#ff5a3c';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = '#bfe3ff'; ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('MAP · N ↑', mx + 10, my + 18);
}

// ---------- overlays ----------
function panel(title, lines, accent) {
  const pw = Math.min(640, W - 40), ph = 118 + lines.length * 34;
  const x = W / 2 - pw / 2, y = H * 0.16;
  ctx.fillStyle = 'rgba(7,28,48,0.78)'; roundRect(x, y, pw, ph, 22); ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 3; roundRect(x, y, pw, ph, 22); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = accent; ctx.font = `900 ${Math.min(52, W / 13)}px system-ui, sans-serif`;
  ctx.fillText(title, W / 2, y + 66);
  ctx.fillStyle = '#eaf6ff'; ctx.font = '600 19px system-ui, sans-serif';
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + 108 + i * 34));
}
function drawOverlay() {
  if (S.mode === 'title') {
    panel('✈ SKYRING COURIER', [
      'Thread all 8 golden rings over the islands,',
      'then land gently on the runway to deliver the mail!',
      'Steer with arrow keys or mouse · Shift/Ctrl = throttle',
      '▶  Press ENTER or click to take off',
    ], '#ffd94d');
  } else if (S.mode === 'won') {
    panel('🏆 DELIVERY COMPLETE!', [
      S.endReason,
      `Rings ${RINGS.length}/${RINGS.length} · Time left ${Math.round(S.timeLeft)}s`,
      `FINAL SCORE ${S.finalScore}   ·   BEST ${S.best}`,
      '▶  Press ENTER to fly the route again',
    ], '#57e389');
  } else if (S.mode === 'crashed') {
    panel('💥 CRASHED', [
      S.endReason,
      `Rings cleared ${S.ring}/${RINGS.length} · Score ${S.finalScore}`,
      'Tip: slow below 120 kt and flatten out before touchdown.',
      '▶  Press ENTER to try again',
    ], '#ff7a5c');
  } else if (S.mode === 'timeout') {
    panel('🌅 OUT OF TIME', [
      S.endReason,
      `Rings cleared ${S.ring}/${RINGS.length} · Score ${S.finalScore}`,
      'Tip: keep the throttle high between rings.',
      '▶  Press ENTER to try again',
    ], '#ffb400');
  }
}

// ---------- render ----------
function render() {
  CAM = camera();
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * S.shake * 14, (Math.random() - 0.5) * S.shake * 11);
  drawSky();
  drawSea();
  const sorted = [...ISLANDS].sort((a, b) =>
    Math.hypot(b.x - P.x, b.z - P.z) - Math.hypot(a.x - P.x, a.z - P.z));
  for (const isl of sorted) drawIsland(isl);
  drawRunway();
  // far rings first, active last
  RINGS.map((r, i) => [Math.hypot(r.x - P.x, r.z - P.z), r, i])
    .sort((a, b) => b[0] - a[0]).forEach(([, r, i]) => drawRing(r, i));
  drawClouds();
  drawParticles();
  drawPlane();
  ctx.restore();
  drawHUD();
  drawOverlay();
}

// ---------- shot setups (deterministic screenshots) ----------
function setupShot() {
  if (!SHOT) return;
  if (SHOT === 'start') { reset(false); P.z = 60; P.y = 64; }
  else if (SHOT === 'play') {
    reset(true); S.ring = 2; S.score = 1150; S.timeLeft = 196;
    P.x = -24; P.y = 58; P.z = 548; P.yaw = 0.32; P.bank = 0; P.speed = 58; P.throttle = 0.78;
    banner('Ring 2 of 8  +580 — next ring ahead!', 9);
  } else if (SHOT === 'landing') {
    reset(true); S.ring = RINGS.length; S.score = 4300; S.timeLeft = 74;
    P.x = RUNWAY.x - 4; P.y = 30; P.z = RUNWAY.z - RUNWAY.len / 2 - 215;
    P.yaw = 0.02; P.pitch = -0.1; P.speed = 34; P.throttle = 0.3;
    banner('All 8 rings! — now land on the runway.', 9);
  } else if (SHOT === 'end') {
    reset(true); S.ring = RINGS.length; S.score = 5300; S.timeLeft = 61;
    P.x = RUNWAY.x; P.y = 4.8; P.z = RUNWAY.z + 40; P.speed = 0; P.throttle = 0;
    endGame('won', 'Smooth landing on the island strip.');
    S.msgT = 0;
  }
  for (let i = 0; i < 90; i++) update(1 / 60); // settle trails/particles
  if (SHOT === 'play') { P.bank = 0.3; }
  if (SHOT === 'landing') { P.x = RUNWAY.x - 3; P.y = 22; P.z = RUNWAY.z - RUNWAY.len / 2 - 135; P.pitch = -0.1; P.speed = 34; }
  if (SHOT === 'end') { P.speed = 0; }
}

// ---------- main loop ----------
reset(false);
setupShot();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!SHOT) update(dt);
  else { S.t += dt; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// hooks for local automated checks
window.SKYRING = { S, P, RINGS, RUNWAY, reset, update, endGame, groundHeight };
