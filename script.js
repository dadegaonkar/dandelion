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

let width, height, dpr, clouds = [], last = 0;
let meadowCanvas, meadowCtx;
let audioContext, analyser, micData, micStream, micEnabled = true, simulated = 0;
let blowCharge = 0, releaseCooldown = 0, cloudWindPixels = 6;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const pixelSize = () => width < 620 ? 4 : 6;

const skyVertex = `attribute vec2 position; void main() { gl_Position = vec4(position, 0.0, 1.0); }`;
const skyFragment = `
  precision highp float;
  uniform vec2 resolution;
  uniform float time;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    float aspect = resolution.x / resolution.y;
    vec2 grid = vec2(72.0 * aspect, 72.0);
    float steppedTime = floor(time * 2.0);
    float fleck = hash(floor(uv * grid) + vec2(steppedTime * .11, 0.0));

    vec3 low = vec3(.27, .45, .64);
    vec3 middle = vec3(.43, .65, .78);
    vec3 top = vec3(.52, .74, .84);
    vec3 color = low;
    color = mix(color, middle, step(.34, uv.y));
    color = mix(color, top, step(.68, uv.y));
    color += (fleck - .5) * .026;
    gl_FragColor = vec4(color, 1.0);
  }
`;
let skyProgram, skyResolution, skyTime;

function initSkyShader() {
  if (!sky) return;
  const compile = (type, source) => {
    const shader = sky.createShader(type);
    sky.shaderSource(shader, source);
    sky.compileShader(shader);
    return shader;
  };
  const program = sky.createProgram();
  sky.attachShader(program, compile(sky.VERTEX_SHADER, skyVertex));
  sky.attachShader(program, compile(sky.FRAGMENT_SHADER, skyFragment));
  sky.linkProgram(program);
  if (!sky.getProgramParameter(program, sky.LINK_STATUS)) return;
  skyProgram = program;
  sky.useProgram(program);
  const buffer = sky.createBuffer();
  sky.bindBuffer(sky.ARRAY_BUFFER, buffer);
  sky.bufferData(sky.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), sky.STATIC_DRAW);
  const position = sky.getAttribLocation(program, 'position');
  sky.enableVertexAttribArray(position);
  sky.vertexAttribPointer(position, 2, sky.FLOAT, false, 0, 0);
  skyResolution = sky.getUniformLocation(program, 'resolution');
  skyTime = sky.getUniformLocation(program, 'time');
}

function drawSky(now) {
  if (!skyProgram) return;
  sky.viewport(0, 0, skyCanvas.width, skyCanvas.height);
  sky.useProgram(skyProgram);
  sky.uniform2f(skyResolution, skyCanvas.width, skyCanvas.height);
  sky.uniform1f(skyTime, now * .001);
  sky.drawArrays(sky.TRIANGLES, 0, 6);
}

const cloudBlocks = {
  large: [[-8, 1, 5, 2], [-4, 0, 7, 2], [2, 1, 5, 2], [-10, 3, 12, 2], [-7, 5, 10, 1], [4, 4, 5, 1]],
  medium: [[-6, 1, 4, 2], [-2, 0, 5, 2], [2, 1, 4, 2], [-8, 3, 11, 2], [-5, 5, 7, 1]],
  small: [[-4, 0, 4, 1], [-6, 1, 7, 2], [0, 2, 5, 1], [-3, 3, 5, 1]]
};

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  width = innerWidth;
  height = innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  skyCanvas.width = width * dpr;
  skyCanvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  clouds = [
    { x: width * .12, y: height * .16, p: pixelSize() * 1.2, speed: 1, drift: .86, blocks: cloudBlocks.large },
    { x: width * .78, y: height * .28, p: pixelSize(), speed: -1, drift: .62, blocks: cloudBlocks.medium },
    { x: width * .57, y: height * .10, p: pixelSize() * .72, speed: 1, drift: .42, blocks: cloudBlocks.small }
  ];
  buildMeadow();
}

function hashCell(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function meadowRect(x, y, w, h, color) {
  meadowCtx.fillStyle = color;
  meadowCtx.fillRect(Math.round(x * dpr), Math.round(y * dpr), Math.round(w * dpr), Math.round(h * dpr));
}

function buildMeadow() {
  meadowCanvas = meadowCanvas || document.createElement('canvas');
  meadowCanvas.width = canvas.width;
  meadowCanvas.height = canvas.height;
  meadowCtx = meadowCanvas.getContext('2d');
  meadowCtx.imageSmoothingEnabled = false;

  const p = pixelSize();
  const horizon = Math.round(height * .72 / p) * p;
  meadowRect(0, horizon, width, height - horizon, '#2f5538');

  const columnWidth = p * 4;
  for (let x = 0; x < width; x += columnWidth) {
    const cell = x / p;
    const fieldTop = horizon + Math.round((hashCell(cell, 10) - .5) * p * 2);
    const oliveTop = horizon + p * 5 + Math.round((hashCell(cell, 11) - .5) * p * 3);
    const greenTop = horizon + p * 12 + Math.round((hashCell(cell, 12) - .5) * p * 5);
    const w = columnWidth + p;
    meadowRect(x, fieldTop, w, oliveTop - fieldTop, '#c5aa59');
    meadowRect(x, oliveTop, w, greenTop - oliveTop, '#6f8147');
    meadowRect(x, greenTop, w, height - greenTop, '#486f49');
    if (hashCell(cell, 13) > .78) meadowRect(x + p, oliveTop - p, p * 2, p * 2, '#ad9950');
    if (hashCell(cell, 14) > .82) meadowRect(x + p * 2, greenTop - p, p * 2, p * 2, '#3d6540');
  }

  for (let x = 0; x < width; x += p) {
    const cell = x / p;
    const h = hashCell(cell, 7);
    const tuftTop = horizon + Math.round((hashCell(cell, 10) - .5) * p * 2);
    if (h > .72) meadowRect(x, tuftTop - p * (h > .9 ? 2 : 1), p, p * (h > .9 ? 2 : 1), h > .9 ? '#2f5538' : '#4e7248');
  }

  for (let y = horizon + p * 3; y < height; y += p * 4) {
    for (let x = 0; x < width; x += p * 5) {
      const cx = x / p;
      const cy = y / p;
      const n = hashCell(cx, cy);
      if (n < .12) meadowRect(x, y, p * 3, p, '#d0b461');
      else if (n > .9) meadowRect(x, y, p * 3, p, y > horizon + p * 12 ? '#244631' : '#536f42');
    }
  }
}

function drawCloud(cloud, dt) {
  cloud.x += Math.sign(cloud.speed) * cloudWindPixels * dt * cloud.drift;
  if (cloud.x > width + cloud.p * 20) cloud.x = -cloud.p * 20;
  if (cloud.x < -cloud.p * 22) cloud.x = width + cloud.p * 18;

  const snap = cloud.p;
  const x = Math.round(cloud.x / snap) * snap;
  const y = Math.round(cloud.y / snap) * snap;
  cloud.blocks.forEach(block => {
    ctx.fillStyle = 'rgba(137, 151, 156, .76)';
    ctx.fillRect(x + block[0] * cloud.p + cloud.p, y + (block[1] + 1) * cloud.p, block[2] * cloud.p, block[3] * cloud.p);
  });
  cloud.blocks.forEach(block => {
    ctx.fillStyle = '#e8edea';
    ctx.fillRect(x + block[0] * cloud.p, y + block[1] * cloud.p, block[2] * cloud.p, block[3] * cloud.p);
  });
}

function drawMeadow() {
  if (meadowCanvas) ctx.drawImage(meadowCanvas, 0, 0, width, height);
}

function resetFlower() {
  blowCharge = 0;
  releaseCooldown = 0;
  window.__dandelionCleared = false;
  window.dandelion3D?.reset();
  wishPrompt.classList.remove('visible');
}

function release(strength) {
  window.dandelion3D?.release(strength);
}

function animate(now) {
  const dt = Math.min((now - last) / 1000 || 0, .04);
  last = now;
  drawSky(now);
  ctx.clearRect(0, 0, width, height);
  clouds.forEach(cloud => drawCloud(cloud, dt));
  drawMeadow();

  const level = getWindLevel();
  meterFill.style.width = `${level * 100}%`;
  const trigger = level > .36;
  blowCharge = trigger ? Math.min(1, blowCharge + dt * 2.8) : Math.max(0, blowCharge - dt * 1.8);
  releaseCooldown -= dt;
  const wind = blowCharge > .2 ? level : 0;
  if (wind > 0 && releaseCooldown <= 0) {
    release(wind * 9);
    releaseCooldown = .11;
  }
  window.dandelion3D?.update(dt, now, wind * 10);
  requestAnimationFrame(animate);
}

function getWindLevel() {
  let level = simulated;
  simulated = Math.max(0, simulated - .018);
  if (analyser && micEnabled) {
    analyser.getByteTimeDomainData(micData);
    let sum = 0;
    for (const n of micData) {
      const v = (n - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / micData.length);
    level = Math.max(level, clamp((rms - .05) * 6.5, 0, 1));
  }
  return level;
}

async function setupMic() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } });
  audioContext = new (window.AudioContext || window.webkitAudioContext)();
  analyser = audioContext.createAnalyser();
  analyser.fftSize = 512;
  micData = new Uint8Array(analyser.fftSize);
  audioContext.createMediaStreamSource(micStream).connect(analyser);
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
    micEnabled = false;
    micStream?.getTracks().forEach(track => track.stop());
    if (audioContext?.state === 'running') await audioContext.suspend();
    toggleMicButton.classList.add('is-off');
    toggleMicButton.innerHTML = '<span class="mic-icon">■</span> Wake the wind';
    statusLed.classList.add('off');
    stateText.textContent = 'The air is resting';
    helperText.innerHTML = 'The listening is paused.<br />Wake it when you are ready.';
  } else {
    try {
      await setupMic();
      micEnabled = true;
      toggleMicButton.classList.remove('is-off');
      toggleMicButton.innerHTML = '<span class="mic-icon">■</span> Quiet the wind';
      statusLed.classList.remove('off');
      stateText.textContent = 'Listening to the air';
      helperText.innerHTML = 'Give the seeds a proper breath<br />or borrow the wind below.';
    } catch {
      stateText.textContent = 'The wind sensor is shy';
    }
  }
}

document.getElementById('simulate').addEventListener('click', () => {
  simulated = 1;
  stateText.textContent = 'The wind has found you';
});
toggleMicButton.addEventListener('click', toggleMic);
document.getElementById('reset').addEventListener('click', resetFlower);
canvas.addEventListener('click', () => { if (window.__dandelionCleared) resetFlower(); });
window.addEventListener('resize', resize);

initSkyShader();
resize();
requestAnimationFrame(animate);
setupMic().then(() => {
  stateText.textContent = 'Listening to the air';
}).catch(() => {
  micEnabled = false;
  toggleMicButton.classList.add('is-off');
  toggleMicButton.innerHTML = '<span class="mic-icon">■</span> Wake the wind';
  statusLed.classList.add('off');
  stateText.textContent = 'The wind is quiet here';
  helperText.innerHTML = 'No listening needed.<br />Borrow the wind below.';
});
loadLocalWind();
