import * as THREE from 'three';

export interface HumanParticleData {
  count: number;
  texSize: number;
  restPositions: Float32Array; // RGBA: x, y, z, regionType (0=surface, 1=inner, 2=aura)
  normals: Float32Array;       // RGBA: nx, ny, nz, faceDetailMask
  weights: Float32Array;       // RGBA: headWeight, neckWeight, upperBodyWeight, eyeMask
  randoms: Float32Array;       // RGBA: seed, sizeScale, colorTint, phase
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

function sdSphere(px: number, py: number, pz: number, cx: number, cy: number, cz: number, r: number): number {
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}

function sdEllipsoid(
  px: number, py: number, pz: number,
  cx: number, cy: number, cz: number,
  rx: number, ry: number, rz: number
): number {
  const x = px - cx;
  const y = py - cy;
  const z = pz - cz;
  const k0 = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / rz) ** 2);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const k1 = Math.sqrt((x / (rx * rx)) ** 2 + (y / (ry * ry)) ** 2 + (z / (rz * rz)) ** 2);
  return (k0 * (k0 - 1.0)) / k1;
}

function sdCapsule(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  rA: number, rB: number
): number {
  const pax = px - ax;
  const pay = py - ay;
  const paz = pz - az;
  const bax = bx - ax;
  const bay = by - ay;
  const baz = bz - az;
  const baDot = bax * bax + bay * bay + baz * baz;
  const h = clamp((pax * bax + pay * bay + paz * baz) / baDot, 0.0, 1.0);
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  const dz = paz - baz * h;
  const r = rA + (rB - rA) * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}

/**
 * Upper-Body Anatomical 3D Signed Distance Field (in meters), centered at y = 0.
 * Waist/hips at y = -0.48, shoulders at y = +0.12, eyes at y = +0.367, crown at y = +0.49.
 * +Z is forward, +Y is up, X is bilateral symmetry.
 */
export function humanSDF(px: number, py: number, pz: number): number {
  const ax = Math.abs(px);
  const Y_OFF = -0.39; // shifts classic upper body so waist..crown spans -0.48..+0.49
  const y = py - Y_OFF; // anatomical y: 0.35 (waist) .. 0.88 (crown) -> py: -0.04..+0.49?
  // Wait: let's keep explicit centered coordinates so it's crystal clear:
  // py = y - 0.39 => waist at y=0.0 -> py=-0.39, shoulders y=0.50 -> py=+0.11, eyes y=0.757 -> py=+0.367, crown y=0.88 -> py=+0.49.

  // --- 1. HEAD & FACIAL ANATOMY (y: 0.64 .. 0.88 -> py: +0.25 .. +0.49) ---
  let dHead = 1e5;
  if (y > 0.56) {
    const cranium = sdEllipsoid(ax, y, pz, 0, 0.785, -0.012, 0.074, 0.094, 0.092);
    const forehead = sdEllipsoid(ax, y, pz, 0, 0.804, 0.031, 0.060, 0.054, 0.056);
    dHead = smin(cranium, forehead, 0.024);

    // Cheekbones & Jaw / Chin
    const cheek = sdEllipsoid(ax, y, pz, 0.044, 0.742, 0.053, 0.026, 0.020, 0.028);
    const jaw = sdCapsule(ax, y, pz, 0.056, 0.735, 0.005, 0.015, 0.653, 0.070, 0.024, 0.019);
    const chin = sdEllipsoid(ax, y, pz, 0, 0.653, 0.074, 0.023, 0.019, 0.022);
    dHead = smin(dHead, cheek, 0.018);
    dHead = smin(dHead, jaw, 0.022);
    dHead = smin(dHead, chin, 0.018);

    // Brow ridge
    const brow = sdCapsule(ax, y, pz, 0.0, 0.774, 0.078, 0.043, 0.771, 0.068, 0.011, 0.009);
    dHead = smin(dHead, brow, 0.010);

    // Carved Eye Sockets
    const eyeSocket = sdEllipsoid(ax, y, pz, 0.030, 0.757, 0.085, 0.019, 0.014, 0.018);
    dHead = smax(dHead, -eyeSocket, 0.009);

    // Eyeballs & subtle eyelids inside sockets
    const eyeball = sdSphere(ax, y, pz, 0.030, 0.757, 0.073, 0.0128);
    dHead = smin(dHead, eyeball, 0.003);

    // Nose bridge, tip, nostrils
    const noseBridge = sdCapsule(ax, y, pz, 0, 0.771, 0.083, 0, 0.731, 0.104, 0.0095, 0.008);
    const noseTip = sdSphere(ax, y, pz, 0, 0.728, 0.105, 0.010);
    const nostril = sdEllipsoid(ax, y, pz, 0.011, 0.724, 0.092, 0.007, 0.006, 0.008);
    const dNose = smin(smin(noseBridge, noseTip, 0.006), nostril, 0.005);
    dHead = smin(dHead, dNose, 0.008);

    // Upper & lower lips + parting cleft
    const upperLip = sdCapsule(ax, y, pz, 0, 0.701, 0.092, 0.020, 0.699, 0.081, 0.0072, 0.0045);
    const lowerLip = sdCapsule(ax, y, pz, 0, 0.688, 0.090, 0.018, 0.688, 0.080, 0.0075, 0.0045);
    dHead = smin(dHead, upperLip, 0.006);
    dHead = smin(dHead, lowerLip, 0.006);

    const mouthCleft = sdCapsule(ax, y, pz, 0, 0.694, 0.095, 0.020, 0.693, 0.084, 0.003, 0.002);
    dHead = smax(dHead, -mouthCleft, 0.003);

    // Ears
    const ear = sdEllipsoid(ax, y, pz, 0.075, 0.748, -0.006, 0.009, 0.026, 0.016);
    dHead = smin(dHead, ear, 0.006);
  }

  // --- 2. NECK, TRAPEZIUS & CLAVICLES ---
  let dNeck = 1e5;
  if (y > 0.42 && y < 0.72) {
    const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.010, 0, 0.535, -0.005, 0.048, 0.056);
    const scm = sdCapsule(ax, y, pz, 0.036, 0.640, -0.014, 0.012, 0.545, 0.042, 0.013, 0.011);
    const trap = sdCapsule(ax, y, pz, 0.034, 0.605, -0.022, 0.155, 0.515, -0.010, 0.032, 0.034);
    const clavicle = sdCapsule(ax, y, pz, 0.018, 0.540, 0.048, 0.148, 0.525, 0.014, 0.011, 0.010);
    dNeck = smin(neckCol, scm, 0.014);
    dNeck = smin(dNeck, trap, 0.030);
    dNeck = smin(dNeck, clavicle, 0.014);
  }

  // --- 3. REALISTIC CONTINUOUS TORSO (CHEST, PECS, RIBCAGE, WAIST -> BOTTOM OF SCREEN) ---
  let dTorso = 1e5;
  if (y < 0.58) {
    const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
    // Natural anatomical torso width: broad upper chest (0.162) -> gentle waist taper (0.132) -> hip flare (0.146)
    const rx = 0.162 - 0.032 * Math.sin(t * Math.PI * 0.85) + 0.016 * t;
    const rz = 0.102 - 0.014 * Math.sin(t * Math.PI * 0.8);
    const zCenter = 0.004 + 0.008 * Math.sin(t * Math.PI);

    const nx = ax / rx;
    const nz = (pz - zCenter) / rz;
    const radial = Math.sqrt(nx * nx + nz * nz);
    const dCross = (radial - 1.0) * Math.min(rx, rz);

    // Smoothly cap top of torso at collar/chest height
    dTorso = smax(dCross, y - 0.54, 0.055);

    // Subtle pectoral contour & back spine groove
    const pecs = sdEllipsoid(ax, y, pz, 0.072, 0.435, 0.064, 0.074, 0.058, 0.040);
    dTorso = smin(dTorso, pecs, 0.030);

    const spineGroove = sdCapsule(ax, y, pz, 0, 0.50, -0.098, 0, -0.30, -0.094, 0.013, 0.015);
    dTorso = smax(dTorso, -spineGroove, 0.014);
  }

  let dBody = smin(dHead, dNeck, 0.025);
  dBody = smin(dBody, dTorso, 0.038);

  // --- 4. NATURAL SHOULDERS, UPPER ARMS & FOREARMS (EXTENDING TO BOTTOM OF SCREEN) ---
  if (ax > 0.10 && y < 0.57) {
    const deltoid = sdEllipsoid(ax, y, pz, 0.178, 0.495, -0.006, 0.054, 0.058, 0.052);
    const upperArm = sdCapsule(ax, y, pz, 0.186, 0.482, -0.006, 0.222, 0.220, -0.018, 0.048, 0.039);
    const forearm = sdCapsule(ax, y, pz, 0.222, 0.220, -0.018, 0.242, -0.360, 0.020, 0.040, 0.032);

    let dArm = smin(deltoid, upperArm, 0.028);
    dArm = smin(dArm, forearm, 0.024);
    dBody = smin(dBody, dArm, 0.032);
  }

  // Cutoff cleanly below the bottom edge of the viewport (py = -0.74 -> y = -0.35)
  const bottomPlane = -0.35 - y;
  dBody = smax(dBody, bottomPlane, 0.02);

  return dBody;
}

function humanNormal(px: number, py: number, pz: number, out: THREE.Vector3): THREE.Vector3 {
  const e = 0.0016;
  const dx = humanSDF(px + e, py, pz) - humanSDF(px - e, py, pz);
  const dy = humanSDF(px, py + e, pz) - humanSDF(px, py - e, pz);
  const dz = humanSDF(px, py, pz + e) - humanSDF(px, py, pz - e);
  out.set(dx, dy, dz);
  const len = out.length();
  if (len > 1e-7) out.divideScalar(len);
  else out.set(0, 0, 1);
  return out;
}

function createRng(seed = 421337) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SeedBox {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
  weight: number;
  faceMask: number;
}

// Centered upper-body bounding boxes (py = y - 0.39)
const ANATOMY_BOXES: SeedBox[] = [
  // Face front (ultra-high detail!)
  { minX: -0.085, maxX: 0.085, minY: 0.250, maxY: 0.465, minZ: 0.015, maxZ: 0.125, weight: 0.26, faceMask: 1.0 },
  // Cranium / back & sides of head
  { minX: -0.095, maxX: 0.095, minY: 0.255, maxY: 0.505, minZ: -0.115, maxZ: 0.035, weight: 0.11, faceMask: 0.45 },
  // Neck & traps (moderate weight so shoulders don't over-glow)
  { minX: -0.155, maxX: 0.155, minY: 0.115, maxY: 0.275, minZ: -0.085, maxZ: 0.085, weight: 0.11, faceMask: 0.30 },
  // Continuous Torso (chest, ribcage, waist, hips to bottom of screen)
  { minX: -0.185, maxX: 0.185, minY: -0.740, maxY: 0.165, minZ: -0.135, maxZ: 0.135, weight: 0.34, faceMask: 0.15 },
  // Left & Right Shoulders / Upper Arms / Forearms down to bottom of screen
  { minX: -0.300, maxX: -0.130, minY: -0.740, maxY: 0.175, minZ: -0.090, maxZ: 0.090, weight: 0.09, faceMask: 0.1 },
  { minX: 0.130, maxX: 0.300, minY: -0.740, maxY: 0.175, minZ: -0.090, maxZ: 0.090, weight: 0.09, faceMask: 0.1 },
];

export function generateHumanParticles(texSize: number): HumanParticleData {
  const count = texSize * texSize;
  const restPositions = new Float32Array(count * 4);
  const normals = new Float32Array(count * 4);
  const weights = new Float32Array(count * 4);
  const randoms = new Float32Array(count * 4);

  const rng = createRng(20261223);
  const normalVec = new THREE.Vector3();

  const cdf: number[] = [];
  let totalW = 0;
  for (const b of ANATOMY_BOXES) {
    totalW += b.weight;
    cdf.push(totalW);
  }

  let idx = 0;
  let attempts = 0;
  const maxAttempts = count * 16;

  while (idx < count && attempts < maxAttempts) {
    attempts++;

    const rBox = rng() * totalW;
    let bIdx = 0;
    while (bIdx < cdf.length - 1 && rBox > cdf[bIdx]) bIdx++;
    const box = ANATOMY_BOXES[bIdx];

    let x = box.minX + rng() * (box.maxX - box.minX);
    let y = box.minY + rng() * (box.maxY - box.minY);
    let z = box.minZ + rng() * (box.maxZ - box.minZ);

    const d0 = humanSDF(x, y, z);
    if (d0 > 0.095 || d0 < -0.085) continue;

    let valid = true;
    for (let step = 0; step < 6; step++) {
      const d = humanSDF(x, y, z);
      if (Math.abs(d) < 0.0005) break;
      humanNormal(x, y, z, normalVec);
      x -= d * normalVec.x;
      y -= d * normalVec.y;
      z -= d * normalVec.z;
      if (Math.abs(x) > 0.52 || y < -0.82 || y > 0.60 || Math.abs(z) > 0.35) {
        valid = false;
        break;
      }
    }
    if (!valid) continue;

    const finalD = humanSDF(x, y, z);
    if (Math.abs(finalD) > 0.0055) continue;

    humanNormal(x, y, z, normalVec);

    const layerRoll = rng();
    let regionType = 0.0;
    if (layerRoll > 0.945) {
      const offset = 0.004 + rng() * 0.020;
      x += normalVec.x * offset;
      y += normalVec.y * offset;
      z += normalVec.z * offset;
      regionType = 2.0;
    } else if (layerRoll > 0.84) {
      const offset = -(0.007 + rng() * 0.028);
      x += normalVec.x * offset;
      y += normalVec.y * offset;
      z += normalVec.z * offset;
      regionType = 1.0;
    }

    const i4 = idx * 4;
    restPositions[i4] = x;
    restPositions[i4 + 1] = y;
    restPositions[i4 + 2] = z;
    restPositions[i4 + 3] = regionType;

    const isFace = y > 0.25 && z > 0.025 ? 1.0 : box.faceMask;
    normals[i4] = normalVec.x;
    normals[i4 + 1] = normalVec.y;
    normals[i4 + 2] = normalVec.z;
    normals[i4 + 3] = isFace;

    // Anatomical bone weights (shifted by -0.39)
    const headW = smoothstep(0.225, 0.285, y);
    const neckW = smoothstep(0.125, 0.205, y) * (1.0 - headW);
    const upperBodyW = smoothstep(-0.75, 0.04, y) * (1.0 - headW) * (1.0 - neckW * 0.4);

    // Eye region mask (centered at y = 0.367)
    const dxEye = Math.abs(x) - 0.030;
    const dyEye = y - 0.367;
    const dzEye = z - 0.078;
    const distEye = Math.sqrt(dxEye * dxEye + dyEye * dyEye + dzEye * dzEye);
    const eyeMask = 1.0 - smoothstep(0.009, 0.021, distEye);

    weights[i4] = headW;
    weights[i4 + 1] = neckW;
    weights[i4 + 2] = upperBodyW;
    weights[i4 + 3] = eyeMask;

    randoms[i4] = rng();
    randoms[i4 + 1] = 0.55 + rng() * 0.90;
    randoms[i4 + 2] = rng();
    randoms[i4 + 3] = rng() * Math.PI * 2;

    idx++;
  }

  return {
    count: idx,
    texSize,
    restPositions,
    normals,
    weights,
    randoms,
  };
}
