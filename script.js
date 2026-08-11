const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const skyCanvas = document.getElementById('skyCanvas');
const sky = skyCanvas.getContext('webgl', { antialias: false, alpha: false });
const stateText = document.getElementById('statusText');
const helperText = document.getElementById('helperText');
const statusLed = document.getElementById('statusLed');
const meterFill = document.getElementById('meterFill');
const wishPrompt = document.getElementById('wishPrompt');
const toggleMicButton = document.getElementById('toggleMic');

let width, height, dpr, flower, particles = [], clouds = [], time = 0, last = 0;
let audioContext, analyser, micData, micStream, micReady = false, micEnabled = true, simulated = 0;
let blowCharge = 0, releaseCooldown = 0;
let cloudWindPixels = 6;
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

const skyVertex = `attribute vec2 position; void main() { gl_Position = vec4(position, 0.0, 1.0); }`;
const skyFragment = `
  precision highp float;
  uniform vec2 resolution;
  uniform float time;
  uniform vec2 flower;
  uniform float stemHeight;
  uniform float wilt;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float value = 0.0, amplitude = 0.5;
    for (int i = 0; i < 5; i++) { value += noise(p) * amplitude; p = p * 2.03 + vec2(17.1, 8.4); amplitude *= 0.5; }
    return value;
  }
  float segmentDistance(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }
  float flowerInk(vec2 p) {
    float scale = max(0.72, stemHeight / 355.0);
    float sway = sin(time * 2.41) * 6.0 * scale;
    vec2 head = flower + vec2(sway, sin(time * 2.73) * 2.5 * scale);
    vec2 base = vec2(flower.x, 0.0);
    vec3 ink = vec3(0.16, 0.35, 0.32);
    float stem = 1.0;
    for (int j = 0; j < 16; j++) {
      float a = float(j) / 16.0, b = float(j + 1) / 16.0;
      vec2 p0 = mix(base, head, a), p1 = mix(base, head, b);
      p0.x += sin(a * 3.14159) * sway * .48; p1.x += sin(b * 3.14159) * sway * .48;
      stem = min(stem, segmentDistance(p, p0, p1) - 3.2 * scale);
    }
    vec2 d = p - head; float bulbRadius = mix(13.0, 18.0, wilt) * scale;
    float bulb = abs(length(d * vec2(1.0, 1.08)) - bulbRadius) - 2.0 * scale;
    float spokes = 1000.0;
    for (int i = 0; i < 144; i++) {
      float fi = float(i);
      float angle = fi / 144.0 * 6.28318 + (hash(vec2(fi, 4.3)) - .5) * .045;
      vec2 dir = vec2(cos(angle), sin(angle));
      vec2 perp = vec2(-dir.y, dir.x);
      float radius = mix(72.0, 130.0, hash(vec2(fi, 12.7))) * scale * (1.0 - wilt * .77);
      vec2 start = head + dir * 5.0 * scale, end = head + dir * radius * vec2(1.0, .9);
      spokes = min(spokes, segmentDistance(p, start, end) - .72 * scale);
      for (int k = 0; k < 5; k++) {
        float spread = (float(k) / 4.0 - .5) * 1.2;
        vec2 tip = end - dir * 8.0 * scale + perp * spread * 13.0 * scale - dir * abs(spread) * 2.0 * scale;
        spokes = min(spokes, segmentDistance(p, end, tip) - .75 * scale);
      }
    }
    float center = length(d) - mix(7.0, 10.0, wilt) * scale;
    float coverage = min(min(stem, spokes), min(bulb, center));
    return smoothstep(1.6, -0.2, coverage);
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec2 aspectUv = vec2(uv.x * resolution.x / resolution.y, uv.y);
    float drift = time * 0.006;
    float broad = fbm(aspectUv * vec2(1.8, 2.3) + vec2(drift, drift * 0.18));
    float fine = noise(aspectUv * 32.0 + vec2(-drift * 2.0, drift));
    vec3 top = vec3(0.57, 0.79, 0.86);
    vec3 middle = vec3(0.39, 0.67, 0.80);
    vec3 low = vec3(0.19, 0.40, 0.61);
    float horizon = smoothstep(0.08, 0.78, uv.y);
    vec3 color = mix(low, middle, horizon);
    color = mix(color, top, smoothstep(0.46, 1.0, uv.y));
    float cloudVeil = smoothstep(0.48, 0.8, broad) * (0.25 + 0.75 * smoothstep(0.12, 0.88, uv.y));
    color = mix(color, vec3(0.80, 0.87, 0.87), cloudVeil * 0.16);
    color += (broad - 0.5) * 0.075 + (fine - 0.5) * 0.018;
    float vignette = smoothstep(0.95, 0.15, distance(uv, vec2(0.5, 0.53)));
    color *= mix(0.91, 1.03, vignette);
    gl_FragColor = vec4(color, 1.0);
  }
`;
let skyProgram, skyResolution, skyTime;

function initSkyShader() {
  if (!sky) return;
  const compile = (type, source) => { const shader = sky.createShader(type); sky.shaderSource(shader, source); sky.compileShader(shader); return shader; };
  const program = sky.createProgram();
  sky.attachShader(program, compile(sky.VERTEX_SHADER, skyVertex)); sky.attachShader(program, compile(sky.FRAGMENT_SHADER, skyFragment)); sky.linkProgram(program);
  if (!sky.getProgramParameter(program, sky.LINK_STATUS)) return;
  skyProgram = program; sky.useProgram(program);
  const buffer = sky.createBuffer(); sky.bindBuffer(sky.ARRAY_BUFFER, buffer); sky.bufferData(sky.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), sky.STATIC_DRAW);
  const position = sky.getAttribLocation(program, 'position'); sky.enableVertexAttribArray(position); sky.vertexAttribPointer(position, 2, sky.FLOAT, false, 0, 0);
  skyResolution = sky.getUniformLocation(program, 'resolution'); skyTime = sky.getUniformLocation(program, 'time');
}

function drawSky(now) {
  if (!skyProgram) return;
  sky.viewport(0, 0, skyCanvas.width, skyCanvas.height); sky.useProgram(skyProgram);
  sky.uniform2f(skyResolution, skyCanvas.width, skyCanvas.height); sky.uniform1f(skyTime, now * .001); sky.drawArrays(sky.TRIANGLES, 0, 6);
}

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2); width = innerWidth; height = innerHeight;
  canvas.width = width * dpr; canvas.height = height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  skyCanvas.width = width * dpr; skyCanvas.height = height * dpr;
  clouds = [{ x: width * .14, y: height * .25, scale: .82, speed: 1, drift: .82 }, { x: width * .79, y: height * .34, scale: .58, speed: -1, drift: .62 }, { x: width * .6, y: height * .13, scale: .35, speed: 1, drift: .42 }];
  if (!flower) resetFlower();
}

function resetFlower() {
  flower = { cx: width * .5, base: height + 20, headY: height * .42, stem: Math.min(355, height * .44), wilt: 0, born: performance.now() };
  particles = [];
  blowCharge = 0; releaseCooldown = 0;
  window.__dandelionCleared = false;
  if (window.dandelion3D) window.dandelion3D.reset();
  const count = 92;
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * TAU + rand(-.035, .035);
    const radius = rand(35, 112) * (width < 620 ? .82 : 1);
    particles.push({ theta, radius, z: rand(.7, 1.06), phase: rand(0, TAU), gone: false, seed: i, crown: Math.floor(rand(5, 8)) });
  }
  wishPrompt.classList.remove('visible');
}

function cloud(c, dt) {
  c.x += Math.sign(c.speed) * cloudWindPixels * dt * c.drift;
  if (c.x > width + 140) c.x = -160; if (c.x < -180) c.x = width + 100;
  ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.scale, c.scale); ctx.fillStyle = 'rgba(246, 237, 218, .18)';
  ctx.beginPath(); ctx.ellipse(0, 9, 79, 16, 0, 0, TAU); ctx.ellipse(-37, 2, 34, 21, 0, 0, TAU); ctx.ellipse(5, -9, 43, 28, 0, 0, TAU); ctx.ellipse(42, 4, 27, 17, 0, 0, TAU); ctx.fill(); ctx.restore();
}

function drawStem(now) {
  const sway = Math.sin(now * .001 * TAU / 2.6) * 6;
  const x = flower.cx + sway, base = flower.base, top = flower.base - flower.stem;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#285c54'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(x, base); ctx.quadraticCurveTo(x - 9 + sway * .4, base - flower.stem * .46, x + sway, top); ctx.stroke();
  ctx.strokeStyle = '#6e9d72'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 1, base); ctx.quadraticCurveTo(x - 7 + sway * .4, base - flower.stem * .46, x + 2 + sway, top); ctx.stroke();
  ctx.fillStyle = '#285c54'; ctx.beginPath(); ctx.ellipse(x - 27, base - flower.stem * .38, 10, 35, -.8, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(x + 22, base - flower.stem * .56, 9, 28, .8, 0, TAU); ctx.fill();
  ctx.restore(); return { x: x + sway, y: top };
}

function filament(x, y, angle, len, alpha = 1, scale = 1, crown = 7) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.globalAlpha = alpha; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 246, 220, .84)'; ctx.lineWidth = .85 * scale;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
  ctx.fillStyle = '#fff8e7'; ctx.beginPath(); ctx.arc(len, 0, 1.65 * scale, 0, TAU); ctx.fill();
  // A fan of curved rays makes the pappus read as a real clock, not a dot.
  ctx.strokeStyle = 'rgba(255, 246, 220, .95)';
  for (let i = 0; i < crown; i++) {
    const spread = (i / (crown - 1) - .5) * 1.15;
    ctx.beginPath(); ctx.moveTo(len, 0); ctx.quadraticCurveTo(len - 5 * scale, spread * 7 * scale, len - 8 * scale + Math.abs(spread) * 2, spread * 12 * scale); ctx.stroke();
  }
  ctx.restore();
}

function drawHead(now, head) {
  const bob = Math.sin(now * .001 * TAU / 2.3) * 2.5, cy = head.y + bob;
  const live = particles.filter(p => !p.gone);
  ctx.save(); ctx.fillStyle = flower.wilt ? '#d39c43' : '#e5a52f'; ctx.strokeStyle = '#72552f'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(head.x, cy + 4, flower.wilt ? 17 : 11, flower.wilt ? 13 : 9, 0, 0, TAU); ctx.fill(); ctx.stroke();
  if (!flower.wilt) {
    ctx.strokeStyle = 'rgba(82, 65, 42, .56)'; ctx.lineWidth = .8;
    live.forEach(p => { const a = p.theta + Math.sin(now * .001 + p.phase) * .015; const r = p.radius * p.z; ctx.beginPath(); ctx.moveTo(head.x, cy + 3); ctx.lineTo(head.x + Math.cos(a) * r * .12 + Math.cos(a) * r, cy + 3 + Math.sin(a) * r); ctx.stroke(); });
  }
  live.forEach(p => { const a = p.theta + Math.sin(now * .001 + p.phase) * .015; const r = p.radius * p.z * (flower.wilt ? .18 : 1); filament(head.x + Math.cos(a) * r * .12, cy + Math.sin(a) * r * .12, a, r, 1, p.z, p.crown); });
  ctx.fillStyle = '#55412a'; ctx.beginPath(); ctx.arc(head.x, cy + 3, flower.wilt ? 7 : 5, 0, TAU); ctx.fill();
  ctx.restore(); return { x: head.x, y: cy };
}

function release(strength) {
  if (window.dandelion3D) { window.dandelion3D.release(strength); return; }
  const available = particles.filter(p => !p.gone);
  if (!available.length || flower.wilt) return;
  const amount = Math.min(available.length, Math.max(1, Math.floor(strength * 3)));
  available.sort((a, b) => Math.cos(a.theta) - Math.cos(b.theta));
  for (let i = 0; i < amount; i++) { const p = available[i]; p.gone = true; particles.push({ ...p, detached: true, x: flower.anchorX + Math.cos(p.theta) * p.radius * .14, y: flower.headY + Math.sin(p.theta) * p.radius * .14, vx: rand(18, 42) * (1 + strength / 18), vy: rand(-40, -12), age: 0, life: rand(2.7, 4.8) }); }
  if (particles.filter(p => !p.gone).length === 0) { flower.wilt = 1; stateText.textContent = 'Your wish is away'; setTimeout(() => wishPrompt.classList.add('visible'), 800); }
}

function drawDetached(dt, strength) {
  particles = particles.filter(p => !p.detached || p.age < p.life);
  particles.forEach(p => { if (!p.detached) return; p.age += dt; p.vx += Math.sin(p.age * 2 + p.seed) * 2 * dt; p.vy += (13 + strength * .7) * dt; p.x += p.vx * dt; p.y += p.vy * dt; filament(p.x, p.y, p.theta + p.age * 1.6, p.radius * .6, clamp(1 - p.age / p.life, 0, 1), .72, p.crown); });
}

function animate(now) {
  const dt = Math.min((now - last) / 1000 || 0, .04); last = now; time = now;
  drawSky(now); ctx.clearRect(0, 0, width, height); clouds.forEach(c => cloud(c, dt));
  const level = getWindLevel(); meterFill.style.width = `${level * 100}%`;
  const trigger = level > .36;
  blowCharge = trigger ? Math.min(1, blowCharge + dt * 2.8) : Math.max(0, blowCharge - dt * 1.8);
  releaseCooldown -= dt;
  const wind = blowCharge > .2 ? level : 0;
  if (wind > 0 && releaseCooldown <= 0) { release(wind * 9); releaseCooldown = .11; }
  if (window.dandelion3D) window.dandelion3D.update(dt, now, wind * 10);
  requestAnimationFrame(animate);
}

function getWindLevel() {
  let level = simulated; simulated = Math.max(0, simulated - .018);
  if (analyser && micEnabled) { analyser.getByteTimeDomainData(micData); let sum = 0; for (const n of micData) { const v = (n - 128) / 128; sum += v * v; } const rms = Math.sqrt(sum / micData.length); level = Math.max(level, clamp((rms - .05) * 6.5, 0, 1)); }
  return level;
}

async function setupMic() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } });
  audioContext = new (window.AudioContext || window.webkitAudioContext)(); analyser = audioContext.createAnalyser(); analyser.fftSize = 512; micData = new Uint8Array(analyser.fftSize); audioContext.createMediaStreamSource(micStream).connect(analyser); micReady = true;
}

function loadLocalWind() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.latitude}&longitude=${coords.longitude}&current=wind_speed_10m&wind_speed_unit=ms`;
      const response = await fetch(url);
      if (!response.ok) return;
      const data = await response.json();
      const windMS = Number(data.current?.wind_speed_10m);
      if (Number.isFinite(windMS)) cloudWindPixels = clamp(4 + windMS * 1.1, 4, 20);
    } catch { /* Keep the calm default when weather data is unavailable. */ }
  }, () => {}, { enableHighAccuracy: false, maximumAge: 900000, timeout: 7000 });
}

async function toggleMic() {
  if (micEnabled) {
    micEnabled = false; if (micStream) micStream.getTracks().forEach(track => track.stop());
    if (audioContext?.state === 'running') await audioContext.suspend();
    toggleMicButton.classList.add('is-off'); toggleMicButton.innerHTML = '<span class="mic-icon">◉</span> Wake the wind'; statusLed.classList.add('off'); stateText.textContent = 'The air is resting'; helperText.innerHTML = 'The listening is paused.<br />Wake it when you are ready.';
  } else {
    try { await setupMic(); micEnabled = true; toggleMicButton.classList.remove('is-off'); toggleMicButton.innerHTML = '<span class="mic-icon">◉</span> Quiet the wind'; statusLed.classList.remove('off'); stateText.textContent = 'Listening to the air'; helperText.innerHTML = 'Give the seeds a proper breath<br />or borrow the wind below.'; } catch { stateText.textContent = 'The wind sensor is shy'; }
  }
}

document.getElementById('simulate').addEventListener('click', () => { simulated = 1; stateText.textContent = 'The wind has found you'; });
toggleMicButton.addEventListener('click', toggleMic);
document.getElementById('reset').addEventListener('click', resetFlower);
canvas.addEventListener('click', () => { if (flower.wilt || window.__dandelionCleared) resetFlower(); });
window.addEventListener('resize', resize);
initSkyShader(); resize(); requestAnimationFrame(animate);
setupMic().then(() => { stateText.textContent = 'Listening to the air'; }).catch(() => { micReady = false; micEnabled = false; toggleMicButton.classList.add('is-off'); toggleMicButton.innerHTML = '<span class="mic-icon">◉</span> Wake the wind'; statusLed.classList.add('off'); stateText.textContent = 'The wind is quiet here'; helperText.innerHTML = 'No listening needed.<br />Borrow the wind below.'; });
loadLocalWind();
