import * as THREE from 'three';

export type HumanModelId = 'male' | 'female' | 'vader' | 'hulk' | 'doom' | 'trump';

export interface HumanModelMeta {
  id: HumanModelId;
  label: string;
  defaultPaletteId: string;
}

export const HUMAN_MODELS: HumanModelMeta[] = [
  { id: 'male', label: 'Male', defaultPaletteId: 'champagne' },
  { id: 'female', label: 'Female', defaultPaletteId: 'champagne' },
  { id: 'vader', label: 'Darth Vader', defaultPaletteId: 'ember' },
  { id: 'hulk', label: 'Hulk', defaultPaletteId: 'emerald' },
  { id: 'doom', label: 'Dr. Doom', defaultPaletteId: 'emerald' },
  { id: 'trump', label: 'Trump', defaultPaletteId: 'champagne' },
];

export interface HumanParticleData {
  count: number;
  texSize: number;
  restPositions: Float32Array;
  normals: Float32Array;
  weights: Float32Array;
  randoms: Float32Array;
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

function baseFaceSDF(ax: number, y: number, pz: number, jawWidth = 1.0, browHeavy = 1.0): number {
  const cranium = sdEllipsoid(ax, y, pz, 0, 0.785, -0.012, 0.074, 0.094, 0.092);
  const forehead = sdEllipsoid(ax, y, pz, 0, 0.804, 0.031, 0.060, 0.054, 0.056);
  let dHead = smin(cranium, forehead, 0.024);

  const cheek = sdEllipsoid(ax, y, pz, 0.044 * jawWidth, 0.742, 0.053, 0.026, 0.020, 0.028);
  const jaw = sdCapsule(ax, y, pz, 0.056 * jawWidth, 0.735, 0.005, 0.015 * jawWidth, 0.653, 0.070, 0.024, 0.019);
  const chin = sdEllipsoid(ax, y, pz, 0, 0.653, 0.074, 0.023 * jawWidth, 0.019, 0.022);
  dHead = smin(dHead, cheek, 0.018);
  dHead = smin(dHead, jaw, 0.022);
  dHead = smin(dHead, chin, 0.018);

  const brow = sdCapsule(ax, y, pz, 0.0, 0.774, 0.078, 0.043, 0.771, 0.068, 0.011 * browHeavy, 0.009 * browHeavy);
  dHead = smin(dHead, brow, 0.010);

  const eyeSocket = sdEllipsoid(ax, y, pz, 0.030, 0.757, 0.085, 0.019, 0.014, 0.018);
  dHead = smax(dHead, -eyeSocket, 0.009);

  const eyeball = sdSphere(ax, y, pz, 0.030, 0.757, 0.073, 0.0128);
  dHead = smin(dHead, eyeball, 0.003);

  const noseBridge = sdCapsule(ax, y, pz, 0, 0.771, 0.083, 0, 0.731, 0.104, 0.0095, 0.008);
  const noseTip = sdSphere(ax, y, pz, 0, 0.728, 0.105, 0.010);
  const nostril = sdEllipsoid(ax, y, pz, 0.011, 0.724, 0.092, 0.007, 0.006, 0.008);
  dHead = smin(dHead, smin(smin(noseBridge, noseTip, 0.006), nostril, 0.005), 0.008);

  const upperLip = sdCapsule(ax, y, pz, 0, 0.701, 0.092, 0.020, 0.699, 0.081, 0.0072, 0.0045);
  const lowerLip = sdCapsule(ax, y, pz, 0, 0.688, 0.090, 0.018, 0.688, 0.080, 0.0075, 0.0045);
  dHead = smin(dHead, upperLip, 0.006);
  dHead = smin(dHead, lowerLip, 0.006);

  const mouthCleft = sdCapsule(ax, y, pz, 0, 0.694, 0.095, 0.020, 0.693, 0.084, 0.003, 0.002);
  dHead = smax(dHead, -mouthCleft, 0.003);

  const ear = sdEllipsoid(ax, y, pz, 0.075, 0.748, -0.006, 0.009, 0.026, 0.016);
  dHead = smin(dHead, ear, 0.006);
  return dHead;
}

export function humanSDF(px: number, py: number, pz: number, modelId: HumanModelId = 'male'): number {
  const ax = Math.abs(px);
  const y = py + 0.39; // py = y - 0.39

  let dHead = 1e5;
  let dNeck = 1e5;
  let dTorso = 1e5;
  let dArms = 1e5;

  if (modelId === 'male' || modelId === 'trump') {
    if (y > 0.56) {
      dHead = baseFaceSDF(ax, y, pz, 1.0, 1.0);
      if (modelId === 'trump') {
        // Signature swept-forward pompadour & side-swept hair crest
        const mainQuiff = sdEllipsoid(px - 0.008, y, pz, 0.005, 0.878, 0.028, 0.080, 0.044, 0.086);
        const frontWave = sdCapsule(px, y, pz, -0.062, 0.862, 0.056, 0.064, 0.880, 0.062, 0.028, 0.032);
        const sideHair = sdEllipsoid(ax, y, pz, 0.068, 0.815, -0.005, 0.024, 0.052, 0.072);
        dHead = smin(dHead, mainQuiff, 0.018);
        dHead = smin(dHead, frontWave, 0.016);
        dHead = smin(dHead, sideHair, 0.014);
      }
    }

    if (y > 0.42 && y < 0.72) {
      const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.010, 0, 0.535, -0.005, 0.048, 0.056);
      const scm = sdCapsule(ax, y, pz, 0.036, 0.640, -0.014, 0.012, 0.545, 0.042, 0.013, 0.011);
      const trap = sdCapsule(ax, y, pz, 0.034, 0.605, -0.022, 0.155, 0.515, -0.010, 0.032, 0.034);
      const clavicle = sdCapsule(ax, y, pz, 0.018, 0.540, 0.048, 0.148, 0.525, 0.014, 0.011, 0.010);
      dNeck = smin(smin(neckCol, scm, 0.014), trap, 0.030);
      dNeck = smin(dNeck, clavicle, 0.014);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      const suitBoost = modelId === 'trump' ? 0.016 : 0.0;
      const rx = 0.162 + suitBoost - 0.032 * Math.sin(t * Math.PI * 0.85) + 0.016 * t;
      const rz = 0.102 + suitBoost * 0.7 - 0.014 * Math.sin(t * Math.PI * 0.8);
      const zCenter = 0.004 + 0.008 * Math.sin(t * Math.PI);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - zCenter) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.54, 0.055);

      if (modelId === 'trump') {
        // Tailored suit lapels + tie ridge
        const lapel = sdCapsule(ax, y, pz, 0.058, 0.535, 0.068, 0.014, 0.290, 0.105, 0.016, 0.012);
        const tie = sdCapsule(ax, y, pz, 0, 0.520, 0.088, 0, 0.160, 0.106, 0.014, 0.018);
        dTorso = smin(dTorso, lapel, 0.010);
        dTorso = smin(dTorso, tie, 0.008);
      } else {
        const pecs = sdEllipsoid(ax, y, pz, 0.072, 0.435, 0.064, 0.074, 0.058, 0.040);
        dTorso = smin(dTorso, pecs, 0.030);
      }
    }

    if (ax > 0.10 && y < 0.57) {
      const pad = modelId === 'trump' ? 0.012 : 0.0;
      const deltoid = sdEllipsoid(ax, y, pz, 0.178 + pad, 0.495, -0.006, 0.054 + pad * 0.6, 0.058, 0.052);
      const upperArm = sdCapsule(ax, y, pz, 0.186 + pad, 0.482, -0.006, 0.222 + pad, 0.220, -0.018, 0.048 + pad * 0.5, 0.039 + pad * 0.5);
      const forearm = sdCapsule(ax, y, pz, 0.222 + pad, 0.220, -0.018, 0.242 + pad, -0.360, 0.020, 0.040 + pad * 0.5, 0.032 + pad * 0.4);
      dArms = smin(smin(deltoid, upperArm, 0.028), forearm, 0.024);
    }
  } else if (modelId === 'female') {
    if (y > 0.54) {
      dHead = baseFaceSDF(ax, y, pz, 0.86, 0.78);
      // Flowing shoulder-length hair & crown volume
      const hairCrown = sdEllipsoid(ax, y, pz, 0, 0.805, -0.020, 0.086, 0.098, 0.102);
      const hairSide = sdCapsule(ax, y, pz, 0.068, 0.790, -0.025, 0.084, 0.560, -0.032, 0.030, 0.026);
      const hairBack = sdEllipsoid(ax, y, pz, 0, 0.675, -0.072, 0.088, 0.130, 0.042);
      dHead = smin(dHead, hairCrown, 0.016);
      dHead = smin(dHead, hairSide, 0.018);
      dHead = smin(dHead, hairBack, 0.020);
    }

    if (y > 0.42 && y < 0.72) {
      const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.008, 0, 0.540, -0.004, 0.039, 0.045);
      const trap = sdCapsule(ax, y, pz, 0.028, 0.595, -0.018, 0.132, 0.520, -0.010, 0.024, 0.026);
      dNeck = smin(neckCol, trap, 0.026);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      // Hourglass waist taper & hip flare
      const rx = 0.136 - 0.034 * Math.sin(t * Math.PI * 0.95) + 0.028 * Math.pow(t, 1.6);
      const rz = 0.088 - 0.016 * Math.sin(t * Math.PI * 0.9) + 0.012 * Math.pow(t, 1.6);
      const zCenter = 0.004 + 0.010 * Math.sin(t * Math.PI);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - zCenter) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.54, 0.050);

      const bust = sdEllipsoid(ax, y, pz, 0.056, 0.425, 0.062, 0.054, 0.052, 0.044);
      dTorso = smin(dTorso, bust, 0.026);
    }

    if (ax > 0.09 && y < 0.56) {
      const deltoid = sdEllipsoid(ax, y, pz, 0.150, 0.500, -0.006, 0.040, 0.044, 0.040);
      const upperArm = sdCapsule(ax, y, pz, 0.156, 0.488, -0.006, 0.184, 0.220, -0.015, 0.035, 0.029);
      const forearm = sdCapsule(ax, y, pz, 0.184, 0.220, -0.015, 0.198, -0.360, 0.018, 0.030, 0.024);
      dArms = smin(smin(deltoid, upperArm, 0.024), forearm, 0.020);
    }
  } else if (modelId === 'vader') {
    if (y > 0.54) {
      // Iconic Vader flared samurai helmet dome + triangular respirator mask
      const dome = sdEllipsoid(ax, y, pz, 0, 0.810, -0.005, 0.088, 0.105, 0.105);
      const skirt = sdCapsule(ax, y, pz, 0.048, 0.775, -0.025, 0.105, 0.635, -0.045, 0.045, 0.042);
      const brow = sdCapsule(ax, y, pz, 0, 0.778, 0.096, 0.068, 0.764, 0.065, 0.016, 0.014);
      const maskTri = sdCapsule(ax, y, pz, 0, 0.742, 0.095, 0, 0.652, 0.115, 0.028, 0.044);
      const cheekSlope = sdCapsule(ax, y, pz, 0.062, 0.725, 0.040, 0.026, 0.656, 0.098, 0.024, 0.022);
      dHead = smin(dome, skirt, 0.024);
      dHead = smin(dHead, brow, 0.010);
      dHead = smin(dHead, maskTri, 0.016);
      dHead = smin(dHead, cheekSlope, 0.016);
      // Recessed menacing eye lenses
      const lens = sdEllipsoid(ax, y, pz, 0.032, 0.752, 0.098, 0.020, 0.013, 0.015);
      dHead = smax(dHead, -lens, 0.005);
    }

    if (y > 0.42 && y < 0.72) {
      dNeck = sdCapsule(ax, y, pz, 0, 0.670, -0.010, 0, 0.540, -0.005, 0.056, 0.068);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      const rx = 0.178 - 0.025 * Math.sin(t * Math.PI * 0.85) + 0.020 * t;
      const rz = 0.112;
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - 0.005) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.55, 0.050);

      // Armored chest box & broad shoulder mantle
      const chestBox = sdEllipsoid(ax, y, pz, 0, 0.395, 0.105, 0.048, 0.052, 0.022);
      const cape = sdEllipsoid(ax, y, pz, 0, 0.16, -0.095, 0.295 + t * 0.06, 0.45, 0.032);
      dTorso = smin(dTorso, chestBox, 0.008);
      dTorso = smin(dTorso, cape, 0.028);
    }

    if (ax > 0.11 && y < 0.58) {
      const pauldron = sdEllipsoid(ax, y, pz, 0.200, 0.508, -0.005, 0.068, 0.052, 0.064);
      const upperArm = sdCapsule(ax, y, pz, 0.208, 0.485, -0.006, 0.242, 0.220, -0.015, 0.052, 0.042);
      const forearm = sdCapsule(ax, y, pz, 0.242, 0.220, -0.015, 0.262, -0.360, 0.020, 0.043, 0.035);
      dArms = smin(smin(pauldron, upperArm, 0.024), forearm, 0.022);
    }
  } else if (modelId === 'hulk') {
    if (y > 0.54) {
      dHead = baseFaceSDF(ax, y, pz, 1.24, 1.45);
      // Thick tousled brow-heavy hair
      const hair = sdEllipsoid(ax, y, pz, 0, 0.848, 0.005, 0.078, 0.050, 0.088);
      dHead = smin(dHead, hair, 0.016);
    }

    if (y > 0.40 && y < 0.72) {
      // Massive bull neck & giant trapezius ridge
      const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.010, 0, 0.525, -0.005, 0.072, 0.095);
      const trap = sdCapsule(ax, y, pz, 0.040, 0.660, -0.022, 0.225, 0.520, -0.012, 0.058, 0.055);
      dNeck = smin(neckCol, trap, 0.036);
    }

    if (y < 0.60) {
      const t = clamp((0.56 - y) / 0.91, 0.0, 1.0);
      const rx = 0.235 - 0.055 * Math.sin(t * Math.PI * 0.8) + 0.015 * t;
      const rz = 0.145 - 0.020 * Math.sin(t * Math.PI * 0.8);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - 0.010) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.56, 0.065);

      const pecs = sdEllipsoid(ax, y, pz, 0.105, 0.435, 0.096, 0.105, 0.082, 0.058);
      dTorso = smin(dTorso, pecs, 0.032);
    }

    if (ax > 0.14 && y < 0.58) {
      const deltoid = sdEllipsoid(ax, y, pz, 0.260, 0.495, -0.006, 0.088, 0.088, 0.084);
      const upperArm = sdCapsule(ax, y, pz, 0.270, 0.478, -0.006, 0.312, 0.200, -0.015, 0.082, 0.070);
      const forearm = sdCapsule(ax, y, pz, 0.312, 0.200, -0.015, 0.335, -0.360, 0.025, 0.072, 0.056);
      dArms = smin(smin(deltoid, upperArm, 0.034), forearm, 0.030);
    }
  } else if (modelId === 'doom') {
    if (y > 0.54) {
      // Sculpted faceplate inside pointed medieval hood
      dHead = baseFaceSDF(ax, y, pz, 1.02, 1.15);
      const hoodCrown = sdCapsule(ax, y, pz, 0, 0.845, -0.015, 0, 0.915, 0.010, 0.098, 0.028);
      const hoodSide = sdCapsule(ax, y, pz, 0.078, 0.810, 0.012, 0.098, 0.575, -0.015, 0.036, 0.044);
      const hoodBack = sdEllipsoid(ax, y, pz, 0, 0.755, -0.045, 0.105, 0.155, 0.088);
      dHead = smin(dHead, hoodCrown, 0.022);
      dHead = smin(dHead, hoodSide, 0.018);
      dHead = smin(dHead, hoodBack, 0.022);
    }

    if (y > 0.42 && y < 0.72) {
      dNeck = sdCapsule(ax, y, pz, 0, 0.670, -0.010, 0, 0.540, -0.005, 0.055, 0.072);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      const rx = 0.174 - 0.026 * Math.sin(t * Math.PI * 0.85) + 0.020 * t;
      const rz = 0.110;
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - 0.005) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.55, 0.050);

      // Cloak clasps & sweeping cape
      const clasp = sdSphere(ax, y, pz, 0.095, 0.490, 0.095, 0.026);
      const cloak = sdEllipsoid(ax, y, pz, 0, 0.16, -0.092, 0.305 + t * 0.06, 0.46, 0.036);
      dTorso = smin(dTorso, clasp, 0.010);
      dTorso = smin(dTorso, cloak, 0.030);
    }

    if (ax > 0.11 && y < 0.58) {
      const pauldron = sdEllipsoid(ax, y, pz, 0.196, 0.505, -0.005, 0.066, 0.060, 0.062);
      const upperArm = sdCapsule(ax, y, pz, 0.205, 0.485, -0.006, 0.240, 0.220, -0.015, 0.052, 0.042);
      const forearm = sdCapsule(ax, y, pz, 0.240, 0.220, -0.015, 0.258, -0.360, 0.020, 0.044, 0.036);
      dArms = smin(smin(pauldron, upperArm, 0.024), forearm, 0.022);
    }
  }

  let dBody = smin(dHead, dNeck, 0.025);
  dBody = smin(dBody, dTorso, 0.038);
  dBody = smin(dBody, dArms, 0.032);

  // Cutoff cleanly below the bottom edge of the viewport (py = -0.74 -> y = -0.35)
  const bottomPlane = -0.35 - y;
  dBody = smax(dBody, bottomPlane, 0.02);

  return dBody;
}

function humanNormal(px: number, py: number, pz: number, modelId: HumanModelId, out: THREE.Vector3): THREE.Vector3 {
  const e = 0.0018;
  const dx = humanSDF(px + e, py, pz, modelId) - humanSDF(px - e, py, pz, modelId);
  const dy = humanSDF(px, py + e, pz, modelId) - humanSDF(px, py - e, pz, modelId);
  const dz = humanSDF(px, py, pz + e, modelId) - humanSDF(px, py, pz - e, modelId);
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

function getBoxesForModel(modelId: HumanModelId): SeedBox[] {
  const wide = modelId === 'hulk' ? 0.10 : modelId === 'vader' || modelId === 'doom' ? 0.06 : 0.0;
  return [
    { minX: -0.105, maxX: 0.105, minY: 0.230, maxY: 0.540, minZ: 0.010, maxZ: 0.145, weight: 0.25, faceMask: 1.0 },
    { minX: -0.125, maxX: 0.125, minY: 0.220, maxY: 0.555, minZ: -0.135, maxZ: 0.045, weight: 0.12, faceMask: 0.45 },
    { minX: -0.165 - wide * 0.5, maxX: 0.165 + wide * 0.5, minY: 0.115, maxY: 0.275, minZ: -0.095, maxZ: 0.095, weight: 0.10, faceMask: 0.30 },
    { minX: -0.240 - wide, maxX: 0.240 + wide, minY: -0.740, maxY: 0.165, minZ: -0.155, maxZ: 0.155, weight: 0.35, faceMask: 0.15 },
    { minX: -0.340 - wide, maxX: -0.125, minY: -0.740, maxY: 0.180, minZ: -0.120, maxZ: 0.100, weight: 0.09, faceMask: 0.10 },
    { minX: 0.125, maxX: 0.340 + wide, minY: -0.740, maxY: 0.180, minZ: -0.120, maxZ: 0.100, weight: 0.09, faceMask: 0.10 },
  ];
}

export function generateHumanParticles(texSize: number, modelId: HumanModelId = 'male'): HumanParticleData {
  const count = texSize * texSize;
  const restPositions = new Float32Array(count * 4);
  const normals = new Float32Array(count * 4);
  const weights = new Float32Array(count * 4);
  const randoms = new Float32Array(count * 4);

  const rng = createRng(20261223);
  const normalVec = new THREE.Vector3();
  const boxes = getBoxesForModel(modelId);

  const cdf: number[] = [];
  let totalW = 0;
  for (const b of boxes) {
    totalW += b.weight;
    cdf.push(totalW);
  }

  let idx = 0;
  let attempts = 0;
  const maxAttempts = count * 18;

  while (idx < count && attempts < maxAttempts) {
    attempts++;

    const rBox = rng() * totalW;
    let bIdx = 0;
    while (bIdx < cdf.length - 1 && rBox > cdf[bIdx]) bIdx++;
    const box = boxes[bIdx];

    let x = box.minX + rng() * (box.maxX - box.minX);
    let y = box.minY + rng() * (box.maxY - box.minY);
    let z = box.minZ + rng() * (box.maxZ - box.minZ);

    const d0 = humanSDF(x, y, z, modelId);
    if (d0 > 0.115 || d0 < -0.095) continue;

    let valid = true;
    for (let step = 0; step < 6; step++) {
      const d = humanSDF(x, y, z, modelId);
      if (Math.abs(d) < 0.0006) break;
      humanNormal(x, y, z, modelId, normalVec);
      x -= d * normalVec.x;
      y -= d * normalVec.y;
      z -= d * normalVec.z;
      if (Math.abs(x) > 0.55 || y < -0.82 || y > 0.62 || Math.abs(z) > 0.35) {
        valid = false;
        break;
      }
    }
    if (!valid) continue;

    const finalD = humanSDF(x, y, z, modelId);
    if (Math.abs(finalD) > 0.0065) continue;

    humanNormal(x, y, z, modelId, normalVec);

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

    const headW = smoothstep(0.225, 0.285, y);
    const neckW = smoothstep(0.125, 0.205, y) * (1.0 - headW);
    const upperBodyW = smoothstep(-0.75, 0.04, y) * (1.0 - headW) * (1.0 - neckW * 0.4);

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

  // Pad any unfilled tail slots by cloning existing surface points so texture size is always full
  for (let k = idx; k < count && idx > 0; k++) {
    const src = (k % idx) * 4;
    const dst = k * 4;
    restPositions[dst] = restPositions[src];
    restPositions[dst + 1] = restPositions[src + 1];
    restPositions[dst + 2] = restPositions[src + 2];
    restPositions[dst + 3] = restPositions[src + 3];
    normals[dst] = normals[src];
    normals[dst + 1] = normals[src + 1];
    normals[dst + 2] = normals[src + 2];
    normals[dst + 3] = normals[src + 3];
    weights[dst] = weights[src];
    weights[dst + 1] = weights[src + 1];
    weights[dst + 2] = weights[src + 2];
    weights[dst + 3] = weights[src + 3];
    randoms[dst] = rng();
    randoms[dst + 1] = 0.55 + rng() * 0.90;
    randoms[dst + 2] = rng();
    randoms[dst + 3] = rng() * Math.PI * 2;
  }

  return {
    count,
    texSize,
    restPositions,
    normals,
    weights,
    randoms,
  };
}
