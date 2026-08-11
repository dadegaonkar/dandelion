import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.161.0/build/three.module.js';
const dandelionCanvas = document.getElementById('dandelionCanvas');
const renderer = new THREE.WebGLRenderer({ canvas: dandelionCanvas, alpha: true, antialias: false });
const isMobile = innerWidth < 620;
renderer.setPixelRatio(1);
renderer.setClearColor(0x000000, 0);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, .1, 100);
camera.position.z = 10;

const plant = new THREE.Group();
const stem = new THREE.Group();
const head = new THREE.Group();
const seeds = [];
const seedCount = isMobile ? 76 : 96;
let bloomTime = 0;
plant.add(stem); plant.add(head); scene.add(plant);
plant.position.y = -5.7;
const sunLight = new THREE.DirectionalLight(0xfff0c4, 2.1);
sunLight.position.set(-4, 7, 6); sunLight.castShadow = true; sunLight.shadow.mapSize.set(isMobile ? 512 : 1024, isMobile ? 512 : 1024); scene.add(sunLight);
scene.add(new THREE.HemisphereLight(0xd9f4ff, 0x284d45, 1.45));
const sun = new THREE.Mesh(new THREE.SphereGeometry(.3, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd76b, transparent: true, opacity: .85 }));
sun.position.set(3.9, 3.6, -2); scene.add(sun);
const coreFill = new THREE.PointLight(0xfff0c4, .95, 4.5, 2);
coreFill.position.set(0, 0, 3);
head.add(coreFill);
const stemMaterial = new THREE.MeshStandardMaterial({ color: 0x31593f, roughness: 1, metalness: 0 });
const seedMaterial = new THREE.LineBasicMaterial({ color: 0xfff0c4, transparent: true, opacity: .95 });
const seedBodyMaterial = new THREE.MeshStandardMaterial({ color: 0xc9953d, roughness: 1, metalness: 0, transparent: true, opacity: .95 });
const acheneMaterial = new THREE.MeshStandardMaterial({ color: 0x86532e, roughness: 1, metalness: 0, transparent: true, opacity: .98 });
const acheneHairMaterial = new THREE.LineBasicMaterial({ color: 0xb87948, transparent: true, opacity: .9 });
const coreMaterial = new THREE.ShaderMaterial({
  uniforms: {
    bulbColor: { value: new THREE.Color(0xf0e6c9) },
    lightDirection: { value: new THREE.Vector3(-.45, .7, .6).normalize() }
  },
  vertexShader: `varying vec3 vNormal; void main() { vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `precision highp float; uniform vec3 bulbColor; uniform vec3 lightDirection; varying vec3 vNormal; void main() { float light = dot(normalize(vNormal), lightDirection); float shade = mix(.88, 1.0, smoothstep(-.35, .75, light)); gl_FragColor = vec4(bulbColor * shade, 1.0); }`
});
const core = new THREE.Mesh(new THREE.SphereGeometry(.34, 28, 20), coreMaterial);
core.scale.setScalar(1);
core.position.z = .08;
core.castShadow = true;
head.add(core);
const receptacleRing = new THREE.Group();
for (let i = 0; i < 28; i++) {
  const a = i / 28 * Math.PI * 2, radial = new THREE.Vector3(Math.cos(a), Math.sin(a), .16).normalize();
  const bract = new THREE.Mesh(new THREE.ConeGeometry(.027, .19, 6), acheneMaterial);
  bract.position.set(Math.cos(a) * .28, Math.sin(a) * .28, .04); bract.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), radial); bract.castShadow = true; receptacleRing.add(bract);
}
head.add(receptacleRing);

function curveStem() {
  const points = [
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(-.04, 1.6, 0),
    new THREE.Vector3(-.15, 3.15, 0), new THREE.Vector3(.04, 4.45, 0), new THREE.Vector3(0, 5.35, 0)
  ];
  const curve = new THREE.CatmullRomCurve3(points);
  stem.clear(); const stemMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, .04, 8, false), stemMaterial); stemMesh.castShadow = true; stemMesh.receiveShadow = true; stem.add(stemMesh);
}

function makeSeed(index) {
  const group = new THREE.Group();
  const theta = index / seedCount * Math.PI * 2 + (Math.random() - .5) * .03;
  const elevation = (Math.random() - .5) * .72;
  const dir = new THREE.Vector3(Math.cos(theta) * Math.cos(elevation), Math.sin(theta) * Math.cos(elevation), Math.sin(elevation)).normalize();
  const radius = .92 + Math.random() * .63;
  const end = dir.clone().multiplyScalar(radius);
  const seedBase = dir.clone().multiplyScalar(.22);
  const points = [seedBase, end];
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), seedMaterial.clone());
  group.add(line);
  const pappus = [];
  // Build the crown in the plane perpendicular to the seed axis so it stays centered in 3D.
  const side = new THREE.Vector3(0, 0, 1).cross(dir).normalize();
  const lift = dir.clone().cross(side).normalize();
  for (let ray = 0; ray < 10; ray++) {
    const ringAngle = ray / 10 * Math.PI * 2;
    const crownRadius = .17 + Math.sin(ringAngle * 3 + index) * .014;
    const tip = end.clone().addScaledVector(dir, -.11).addScaledVector(side, Math.cos(ringAngle) * crownRadius).addScaledVector(lift, Math.sin(ringAngle) * crownRadius);
    pappus.push(end.x, end.y, end.z, tip.x, tip.y, tip.z);
  }
  const pappusGeometry = new THREE.BufferGeometry(); pappusGeometry.setAttribute('position', new THREE.Float32BufferAttribute(pappus, 3));
  group.add(new THREE.LineSegments(pappusGeometry, seedMaterial.clone()));
  const seedBody = new THREE.Mesh(new THREE.ConeGeometry(.035, .23, 6), acheneMaterial.clone());
  seedBody.position.copy(seedBase).addScaledVector(dir, .1); seedBody.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); seedBody.castShadow = true; group.add(seedBody);
  const acheneHairs = [];
  for (let hair = 0; hair < 4; hair++) {
    const hairAngle = hair / 4 * Math.PI * 2 + index;
    const hairSide = side.clone().multiplyScalar(Math.cos(hairAngle) * .045);
    const hairLift = lift.clone().multiplyScalar(Math.sin(hairAngle) * .045);
    const hairStart = seedBase.clone().addScaledVector(dir, .18).add(hairSide).add(hairLift);
    const hairEnd = hairStart.clone().addScaledVector(dir, .12).addScaledVector(hairSide, .6).addScaledVector(hairLift, .6);
    acheneHairs.push(hairStart.x, hairStart.y, hairStart.z, hairEnd.x, hairEnd.y, hairEnd.z);
  }
  const hairGeometry = new THREE.BufferGeometry(); hairGeometry.setAttribute('position', new THREE.Float32BufferAttribute(acheneHairs, 3)); group.add(new THREE.LineSegments(hairGeometry, acheneHairMaterial.clone()));
  group.userData = { index, theta, radius, line, age: 0, growth: 0, growthDelay: index / seedCount * .82 + Math.random() * .18, detached: false, velocity: new THREE.Vector3() };
  group.scale.setScalar(.001);
  group.visible = false;
  head.add(group); seeds.push(group);
}

function reset() {
  window.__dandelionCleared = false;
  seeds.forEach(seed => {
    const data = seed.userData;
    if (seed.parent !== head) head.attach(seed);
    seed.position.set(0, 0, 0); seed.rotation.set(0, 0, 0); seed.scale.setScalar(.001); seed.visible = false;
    data.growth = 0; data.detached = false; data.age = 0; data.velocity.set(0, 0, 0);
    seed.children.forEach(child => { if (child.material) child.material.opacity = .9; });
  });
  bloomTime = 0;
  head.rotation.set(0, 0, 0); core.scale.setScalar(1); plant.rotation.set(0, 0, 0);
}

function release(strength) {
  const available = seeds.filter(seed => !seed.userData.detached && seed.userData.growth > .96);
  if (!available.length) return;
  available.sort((a, b) => Math.cos(b.userData.theta) - Math.cos(a.userData.theta));
  const amount = Math.min(available.length, Math.max(1, Math.floor(strength * 3)));
  for (let i = 0; i < amount; i++) {
    const seed = available[i]; const data = seed.userData;
    scene.attach(seed); data.detached = true; data.age = 0; seed.scale.setScalar(1);
    // The camera is on +Z: negative Z carries the seed away from the viewer.
    data.velocity.set((Math.random() - .5) * .12, .25 + Math.random() * .42, -(.55 + strength * .55 + Math.random() * .35));
    seed.rotation.z = (Math.random() - .5) * .4;
  }
}

function update(dt, now, strength) {
  bloomTime += dt;
  const t = now * .001;
  const sway = (Math.sin(t * Math.PI * 2 / 7.2) * .72 + Math.sin(t * Math.PI * 2 / 4.9 + 1.8) * .2 + Math.sin(t * Math.PI * 2 / 10.5 + .45) * .08) * .055;
  plant.rotation.z = sway;
  plant.rotation.x = Math.sin(t * Math.PI * 2 / 9.2 + .9) * .008;
  head.position.y = 5.35 + (Math.sin(t * Math.PI * 2 / 6.3 + .7) * .7 + Math.sin(t * Math.PI * 2 / 4.8 + 2.2) * .3) * .025;
  const wilted = seeds.every(seed => seed.userData.detached);
  head.rotation.z = wilted ? -.12 : Math.sin(t * Math.PI * 2 / 6.8 + 1.2) * .012;
  head.rotation.y = wilted ? -.06 : (Math.sin(t * Math.PI * 2 / 8.1) * .7 + Math.sin(t * Math.PI * 2 / 5.4 + 1.1) * .3) * .045;
  seeds.forEach(seed => {
    const data = seed.userData;
    if (!data.detached && data.growth < 1) {
      const raw = THREE.MathUtils.clamp((bloomTime - data.growthDelay) / .42, 0, 1);
      data.growth = raw * raw * (3 - 2 * raw);
      seed.visible = data.growth > .001;
      seed.scale.setScalar(Math.max(.001, data.growth));
    }
    if (!data.detached) return;
    data.age += dt; data.velocity.x += Math.sin(data.age * 2.1 + data.index) * .035 * dt; data.velocity.y -= (.12 + strength * .008) * dt; data.velocity.z += Math.cos(data.age * 1.7 + data.index) * .025 * dt;
    seed.position.addScaledVector(data.velocity, dt); seed.rotation.x += dt * (1.3 + data.index % 3); seed.rotation.y += dt * .8;
    const opacity = Math.max(0, 1 - data.age / 6.2); const depthScale = THREE.MathUtils.clamp(1 + seed.position.z * .12, .42, 1);
    seed.scale.setScalar(depthScale); seed.children.forEach(child => { if (child.material) child.material.opacity = opacity * .9; });
  });
  renderer.render(scene, camera);
  if (wilted && !window.__dandelionCleared) { window.__dandelionCleared = true; window.dandelionBloomCleared?.(); }
}

function resize() {
  const aspect = innerWidth / innerHeight; const viewHeight = 10;
  camera.left = -viewHeight * aspect / 2; camera.right = viewHeight * aspect / 2; camera.top = viewHeight / 2; camera.bottom = -viewHeight / 2; camera.updateProjectionMatrix();
  const pixelScale = isMobile ? 3 : 4;
  renderer.setSize(Math.max(160, Math.floor(innerWidth / pixelScale)), Math.max(120, Math.floor(innerHeight / pixelScale)), false);
}

curveStem(); for (let i = 0; i < seedCount; i++) makeSeed(i); resize();
window.addEventListener('resize', resize);
window.dandelion3D = { update, release, reset };
window.dandelionBloomCleared = () => {
  const prompt = document.getElementById('wishPrompt'); const status = document.getElementById('statusText');
  window.__dandelionCleared = true; status.textContent = 'Your wish is away'; setTimeout(() => prompt.classList.add('visible'), 800);
};
