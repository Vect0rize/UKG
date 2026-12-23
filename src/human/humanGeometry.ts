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

function sdBox(
  px: number, py: number, pz: number,
  cx: number, cy: number, cz: number,
  bx: number, by: number, bz: number,
  r = 0.0
): number {
  const dx = Math.abs(px - cx) - bx;
  const dy = Math.abs(py - cy) - by;
  const dz = Math.abs(pz - cz) - bz;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  const oz = Math.max(dz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(dx, dy, dz), 0) - r;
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

interface FaceProfile {
  jawWidth: number;
  chinWidth: number;
  browHeavy: number;
  eyeScale: number;
  lipFullness: number;
  cheekProminence: number;
  noseWidth: number;
}

const DEFAULT_FACE: FaceProfile = {
  jawWidth: 1.0,
  chinWidth: 1.0,
  browHeavy: 1.0,
  eyeScale: 1.0,
  lipFullness: 1.0,
  cheekProminence: 1.0,
  noseWidth: 1.0,
};

function baseFaceSDF(ax: number, y: number, pz: number, p: FaceProfile = DEFAULT_FACE): number {
  const cranium = sdEllipsoid(ax, y, pz, 0, 0.785, -0.012, 0.074, 0.094, 0.092);
  const forehead = sdEllipsoid(ax, y, pz, 0, 0.806, 0.032, 0.058, 0.052, 0.056);
  let dHead = smin(cranium, forehead, 0.022);

  // Subtle temple hollows so the brow & cheekbones pop in 3-point lighting
  const templeHollow = sdEllipsoid(ax, y, pz, 0.068, 0.782, 0.026, 0.016, 0.026, 0.026);
  dHead = smax(dHead, -templeHollow, 0.012);

  // Sculpted zygomatic cheekbones & jaw with distinct gonial angle
  const cheek = sdEllipsoid(
    ax, y, pz,
    0.044 * p.jawWidth, 0.742, 0.056,
    0.025 * p.cheekProminence, 0.018 * p.cheekProminence, 0.028
  );
  const jawAngle = sdSphere(ax, y, pz, 0.055 * p.jawWidth, 0.718, 0.008, 0.018);
  const jaw = sdCapsule(ax, y, pz, 0.055 * p.jawWidth, 0.720, 0.008, 0.016 * p.chinWidth, 0.652, 0.072, 0.022, 0.018);
  const chin = sdEllipsoid(ax, y, pz, 0, 0.652, 0.076, 0.022 * p.chinWidth, 0.018, 0.022);
  dHead = smin(dHead, cheek, 0.016);
  dHead = smin(dHead, jawAngle, 0.014);
  dHead = smin(dHead, jaw, 0.018);
  dHead = smin(dHead, chin, 0.016);

  // Defined supraorbital brow ridge
  const brow = sdCapsule(ax, y, pz, 0.0, 0.775, 0.080, 0.044, 0.772, 0.068, 0.0105 * p.browHeavy, 0.0085 * p.browHeavy);
  dHead = smin(dHead, brow, 0.008);

  // Deeper orbital sockets + upper/lower eyelid rims + eyeballs
  const eyeSocket = sdEllipsoid(ax, y, pz, 0.030, 0.757, 0.086, 0.0185 * p.eyeScale, 0.0135 * p.eyeScale, 0.019);
  dHead = smax(dHead, -eyeSocket, 0.007);

  const eyeball = sdSphere(ax, y, pz, 0.030, 0.757, 0.073, 0.0125 * p.eyeScale);
  const upperLid = sdCapsule(ax, y, pz, 0.018, 0.761, 0.081, 0.042, 0.760, 0.075, 0.0042, 0.0032);
  const lowerLid = sdCapsule(ax, y, pz, 0.019, 0.750, 0.080, 0.041, 0.751, 0.074, 0.0035, 0.0028);
  dHead = smin(dHead, eyeball, 0.0025);
  dHead = smin(dHead, upperLid, 0.003);
  dHead = smin(dHead, lowerLid, 0.003);

  // Crisp nasal bridge, tip, alar wings & subtle philtrum groove
  const noseBridge = sdCapsule(ax, y, pz, 0, 0.772, 0.084, 0, 0.731, 0.107, 0.008 * p.noseWidth, 0.007 * p.noseWidth);
  const noseTip = sdSphere(ax, y, pz, 0, 0.728, 0.108, 0.0095 * p.noseWidth);
  const nostril = sdEllipsoid(ax, y, pz, 0.011 * p.noseWidth, 0.724, 0.094, 0.0072 * p.noseWidth, 0.0058, 0.0082);
  dHead = smin(dHead, smin(smin(noseBridge, noseTip, 0.005), nostril, 0.0045), 0.0065);

  const philtrum = sdCapsule(ax, y, pz, 0, 0.720, 0.096, 0, 0.704, 0.095, 0.0032, 0.0032);
  dHead = smax(dHead, -philtrum, 0.003);

  // Sculpted lips + Cupid's bow + mentolabial chin crease
  const upperLip = sdCapsule(ax, y, pz, 0, 0.701, 0.094, 0.020, 0.699, 0.082, 0.0068 * p.lipFullness, 0.0042);
  const lowerLip = sdCapsule(ax, y, pz, 0, 0.688, 0.092, 0.018, 0.688, 0.081, 0.0074 * p.lipFullness, 0.0042);
  dHead = smin(dHead, upperLip, 0.005);
  dHead = smin(dHead, lowerLip, 0.005);

  const mouthCleft = sdCapsule(ax, y, pz, 0, 0.694, 0.097, 0.020, 0.693, 0.085, 0.0028, 0.0018);
  const chinCrease = sdCapsule(ax, y, pz, 0, 0.676, 0.088, 0.016, 0.675, 0.082, 0.004, 0.003);
  dHead = smax(dHead, -mouthCleft, 0.0025);
  dHead = smax(dHead, -chinCrease, 0.004);

  const ear = sdEllipsoid(ax, y, pz, 0.075, 0.748, -0.006, 0.009, 0.026, 0.016);
  dHead = smin(dHead, ear, 0.006);
  return dHead;
}

export function humanSDF(px: number, py: number, pz: number, modelId: HumanModelId = 'male'): number {
  const ax = Math.abs(px);
  const y = py + 0.39;

  let dHead = 1e5;
  let dNeck = 1e5;
  let dTorso = 1e5;
  let dArms = 1e5;

  if (modelId === 'male') {
    if (y > 0.56) {
      dHead = baseFaceSDF(ax, y, pz, {
        jawWidth: 1.04,
        chinWidth: 1.02,
        browHeavy: 1.08,
        eyeScale: 1.0,
        lipFullness: 0.96,
        cheekProminence: 1.06,
        noseWidth: 1.0,
      });
    }

    if (y > 0.42 && y < 0.72) {
      const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.010, 0, 0.535, -0.005, 0.049, 0.058);
      const scm = sdCapsule(ax, y, pz, 0.036, 0.640, -0.014, 0.012, 0.545, 0.042, 0.013, 0.011);
      const trap = sdCapsule(ax, y, pz, 0.034, 0.605, -0.022, 0.160, 0.515, -0.010, 0.034, 0.036);
      const clavicle = sdCapsule(ax, y, pz, 0.018, 0.540, 0.048, 0.150, 0.525, 0.014, 0.011, 0.010);
      dNeck = smin(smin(neckCol, scm, 0.014), trap, 0.030);
      dNeck = smin(dNeck, clavicle, 0.014);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      const rx = 0.168 - 0.028 * Math.sin(t * Math.PI * 0.85) + 0.016 * t;
      const rz = 0.106 - 0.012 * Math.sin(t * Math.PI * 0.8);
      const zCenter = 0.004 + 0.008 * Math.sin(t * Math.PI);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - zCenter) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.54, 0.055);
      const pecs = sdEllipsoid(ax, y, pz, 0.074, 0.435, 0.066, 0.076, 0.060, 0.042);
      dTorso = smin(dTorso, pecs, 0.030);
    }

    if (ax > 0.10 && y < 0.57) {
      const deltoid = sdEllipsoid(ax, y, pz, 0.184, 0.495, -0.006, 0.056, 0.060, 0.054);
      const upperArm = sdCapsule(ax, y, pz, 0.192, 0.482, -0.006, 0.228, 0.220, -0.018, 0.050, 0.041);
      const forearm = sdCapsule(ax, y, pz, 0.228, 0.220, -0.018, 0.248, -0.360, 0.020, 0.042, 0.034);
      dArms = smin(smin(deltoid, upperArm, 0.028), forearm, 0.024);
    }
  } else if (modelId === 'trump') {
    if (y > 0.54) {
      dHead = baseFaceSDF(ax, y, pz, {
        jawWidth: 1.12,
        chinWidth: 1.10,
        browHeavy: 1.12,
        eyeScale: 0.88,
        lipFullness: 1.05,
        cheekProminence: 1.14,
        noseWidth: 1.05,
      });
      // Fuller jowl/cheek contour + signature tall swept-forward pompadour
      const jowl = sdEllipsoid(ax, y, pz, 0.048, 0.695, 0.045, 0.024, 0.026, 0.026);
      const mainQuiff = sdEllipsoid(px - 0.010, y, pz, 0.008, 0.888, 0.034, 0.088, 0.052, 0.095);
      const frontCrest = sdCapsule(px, y, pz, -0.068, 0.866, 0.068, 0.070, 0.892, 0.074, 0.034, 0.038);
      const sideSweep = sdEllipsoid(ax, y, pz, 0.074, 0.818, -0.005, 0.028, 0.056, 0.076);
      dHead = smin(dHead, jowl, 0.016);
      dHead = smin(dHead, mainQuiff, 0.018);
      dHead = smin(dHead, frontCrest, 0.016);
      dHead = smin(dHead, sideSweep, 0.014);
    }

    if (y > 0.42 && y < 0.72) {
      const neckCol = sdCapsule(ax, y, pz, 0, 0.670, -0.008, 0, 0.535, -0.004, 0.054, 0.064);
      const trap = sdCapsule(ax, y, pz, 0.036, 0.600, -0.020, 0.178, 0.520, -0.008, 0.036, 0.038);
      dNeck = smin(neckCol, trap, 0.030);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      // Broad, fuller tailored suit-jacket build (not skinny)
      const rx = 0.194 - 0.010 * Math.sin(t * Math.PI * 0.75) + 0.016 * t;
      const rz = 0.128 + 0.012 * Math.sin(t * Math.PI * 0.85);
      const zCenter = 0.008 + 0.010 * Math.sin(t * Math.PI);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - zCenter) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.54, 0.055);

      // Wide suit lapels & signature long tie
      const lapel = sdCapsule(ax, y, pz, 0.068, 0.535, 0.082, 0.016, 0.275, 0.132, 0.020, 0.014);
      const tie = sdCapsule(ax, y, pz, 0, 0.525, 0.105, 0, 0.110, 0.134, 0.016, 0.022);
      dTorso = smin(dTorso, lapel, 0.010);
      dTorso = smin(dTorso, tie, 0.008);
    }

    if (ax > 0.12 && y < 0.57) {
      // Structured suit-jacket shoulders & sleeves
      const shoulderPad = sdEllipsoid(ax, y, pz, 0.208, 0.500, -0.004, 0.064, 0.060, 0.060);
      const sleeveUpper = sdCapsule(ax, y, pz, 0.214, 0.486, -0.004, 0.252, 0.220, -0.012, 0.058, 0.052);
      const sleeveLower = sdCapsule(ax, y, pz, 0.252, 0.220, -0.012, 0.270, -0.360, 0.024, 0.052, 0.044);
      dArms = smin(smin(shoulderPad, sleeveUpper, 0.026), sleeveLower, 0.024);
    }
  } else if (modelId === 'female') {
    if (y > 0.54) {
      dHead = baseFaceSDF(ax, y, pz, {
        jawWidth: 0.86,
        chinWidth: 0.82,
        browHeavy: 0.72,
        eyeScale: 1.08,
        lipFullness: 1.16,
        cheekProminence: 1.08,
        noseWidth: 0.84,
      });
      // Full wavy hair framing the face and cascading onto shoulders
      const hairCrown = sdEllipsoid(ax, y, pz, 0, 0.808, -0.022, 0.092, 0.102, 0.106);
      const hairSide = sdCapsule(ax, y, pz, 0.072, 0.790, -0.020, 0.094, 0.535, -0.028, 0.036, 0.032);
      const hairBack = sdEllipsoid(ax, y, pz, 0, 0.665, -0.076, 0.096, 0.145, 0.048);
      dHead = smin(dHead, hairCrown, 0.018);
      dHead = smin(dHead, hairSide, 0.020);
      dHead = smin(dHead, hairBack, 0.022);
    }

    if (y > 0.42 && y < 0.72) {
      const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.008, 0, 0.540, -0.004, 0.042, 0.048);
      const trap = sdCapsule(ax, y, pz, 0.030, 0.595, -0.018, 0.148, 0.520, -0.010, 0.028, 0.030);
      dNeck = smin(neckCol, trap, 0.028);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      // Realistic average female proportions: natural shoulders/ribcage, gentle waist, full hips
      const rx = 0.158 - 0.032 * Math.sin(t * Math.PI * 0.95) + 0.036 * Math.pow(t, 1.45);
      const rz = 0.104 - 0.016 * Math.sin(t * Math.PI * 0.9) + 0.022 * Math.pow(t, 1.45);
      const zCenter = 0.004 + 0.012 * Math.sin(t * Math.PI);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - zCenter) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.54, 0.052);

      // Natural bust & soft hip fullness
      const bust = sdEllipsoid(ax, y, pz, 0.064, 0.420, 0.072, 0.064, 0.058, 0.052);
      const hips = sdEllipsoid(ax, y, pz, 0.052, 0.020, 0.005, 0.132, 0.140, 0.112);
      dTorso = smin(dTorso, bust, 0.028);
      dTorso = smin(dTorso, hips, 0.042);
    }

    if (ax > 0.10 && y < 0.56) {
      const deltoid = sdEllipsoid(ax, y, pz, 0.172, 0.498, -0.006, 0.048, 0.052, 0.048);
      const upperArm = sdCapsule(ax, y, pz, 0.178, 0.486, -0.006, 0.210, 0.220, -0.015, 0.044, 0.038);
      const forearm = sdCapsule(ax, y, pz, 0.210, 0.220, -0.015, 0.228, -0.360, 0.018, 0.038, 0.030);
      dArms = smin(smin(deltoid, upperArm, 0.026), forearm, 0.022);
    }
  } else if (modelId === 'vader') {
    if (y > 0.54) {
      // Iconic Vader wide flared samurai helmet + triangular respirator grill + vertical ridge
      const dome = sdEllipsoid(ax, y, pz, 0, 0.816, -0.004, 0.094, 0.108, 0.108);
      const flareWing = sdCapsule(ax, y, pz, 0.046, 0.775, -0.018, 0.122, 0.625, -0.038, 0.048, 0.048);
      const centerRidge = sdCapsule(ax, y, pz, 0, 0.905, 0.045, 0, 0.775, 0.102, 0.010, 0.012);
      const brow = sdCapsule(ax, y, pz, 0, 0.778, 0.100, 0.072, 0.762, 0.068, 0.018, 0.015);
      const maskTri = sdCapsule(ax, y, pz, 0, 0.742, 0.098, 0, 0.648, 0.122, 0.032, 0.048);
      const cheekSlope = sdCapsule(ax, y, pz, 0.066, 0.725, 0.042, 0.028, 0.654, 0.104, 0.026, 0.024);
      const tusk = sdCapsule(ax, y, pz, 0.036, 0.675, 0.098, 0.018, 0.642, 0.120, 0.010, 0.009);
      dHead = smin(dome, flareWing, 0.024);
      dHead = smin(dHead, centerRidge, 0.008);
      dHead = smin(dHead, brow, 0.010);
      dHead = smin(dHead, maskTri, 0.016);
      dHead = smin(dHead, cheekSlope, 0.016);
      dHead = smin(dHead, tusk, 0.006);
      const lens = sdEllipsoid(ax, y, pz, 0.034, 0.752, 0.104, 0.022, 0.014, 0.016);
      const grillGroove = sdCapsule(ax, y, pz, 0.012, 0.692, 0.118, 0.012, 0.652, 0.125, 0.0035, 0.0035);
      dHead = smax(dHead, -lens, 0.005);
      dHead = smax(dHead, -grillGroove, 0.003);
    }

    if (y > 0.42 && y < 0.72) {
      dNeck = sdCapsule(ax, y, pz, 0, 0.670, -0.010, 0, 0.540, -0.005, 0.058, 0.072);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      const rx = 0.192 - 0.022 * Math.sin(t * Math.PI * 0.85) + 0.020 * t;
      const rz = 0.120;
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - 0.006) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.55, 0.050);

      // Iconic rectangular chest control box + wide sweeping cape
      const chestBox = sdBox(ax, y, pz, 0, 0.395, 0.122, 0.052, 0.056, 0.022, 0.008);
      const cape = sdEllipsoid(ax, y, pz, 0, 0.14, -0.098, 0.365 + t * 0.07, 0.48, 0.036);
      dTorso = smin(dTorso, chestBox, 0.008);
      dTorso = smin(dTorso, cape, 0.028);
    }

    if (ax > 0.12 && y < 0.58) {
      const pauldron = sdEllipsoid(ax, y, pz, 0.215, 0.508, -0.004, 0.076, 0.058, 0.070);
      const upperArm = sdCapsule(ax, y, pz, 0.222, 0.485, -0.006, 0.258, 0.220, -0.015, 0.056, 0.046);
      const forearm = sdCapsule(ax, y, pz, 0.258, 0.220, -0.015, 0.278, -0.360, 0.020, 0.048, 0.038);
      dArms = smin(smin(pauldron, upperArm, 0.024), forearm, 0.022);
    }
  } else if (modelId === 'hulk') {
    if (y > 0.54) {
      // Heavy square Hulk jaw, massive brow ridge, broad nose, tousled hair
      dHead = baseFaceSDF(ax, y, pz, {
        jawWidth: 1.32,
        chinWidth: 1.35,
        browHeavy: 1.60,
        eyeScale: 0.94,
        lipFullness: 1.15,
        cheekProminence: 1.25,
        noseWidth: 1.28,
      });
      const hair = sdEllipsoid(ax, y, pz, 0, 0.855, 0.005, 0.084, 0.054, 0.092);
      dHead = smin(dHead, hair, 0.018);
    }

    if (y > 0.38 && y < 0.72) {
      // Monstrous bull neck & giant trapezius mounds rising toward the ears
      const neckCol = sdCapsule(ax, y, pz, 0, 0.675, -0.010, 0, 0.520, -0.005, 0.082, 0.115);
      const trap = sdCapsule(ax, y, pz, 0.042, 0.675, -0.022, 0.275, 0.525, -0.010, 0.074, 0.072);
      dNeck = smin(neckCol, trap, 0.040);
    }

    if (y < 0.60) {
      const t = clamp((0.56 - y) / 0.91, 0.0, 1.0);
      // Massive barrel-chested superhero torso
      const rx = 0.280 - 0.055 * Math.sin(t * Math.PI * 0.82) + 0.020 * t;
      const rz = 0.175 - 0.022 * Math.sin(t * Math.PI * 0.8);
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - 0.015) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.57, 0.070);

      const pecs = sdEllipsoid(ax, y, pz, 0.122, 0.430, 0.124, 0.126, 0.095, 0.068);
      const abs = sdEllipsoid(ax, y, pz, 0.055, 0.210, 0.145, 0.068, 0.110, 0.040);
      dTorso = smin(dTorso, pecs, 0.036);
      dTorso = smin(dTorso, abs, 0.032);
    }

    if (ax > 0.16 && y < 0.60) {
      // Huge boulder deltoids, thick biceps & forearms
      const deltoid = sdEllipsoid(ax, y, pz, 0.305, 0.498, -0.004, 0.112, 0.110, 0.104);
      const upperArm = sdCapsule(ax, y, pz, 0.320, 0.478, -0.004, 0.368, 0.195, -0.012, 0.104, 0.090);
      const forearm = sdCapsule(ax, y, pz, 0.368, 0.195, -0.012, 0.392, -0.360, 0.030, 0.090, 0.072);
      dArms = smin(smin(deltoid, upperArm, 0.038), forearm, 0.034);
    }
  } else if (modelId === 'doom') {
    if (y > 0.54) {
      // Iconic pointed medieval hood framing a sharp riveted steel faceplate
      dHead = baseFaceSDF(ax, y, pz, {
        jawWidth: 1.06,
        chinWidth: 1.08,
        browHeavy: 1.35,
        eyeScale: 0.86,
        lipFullness: 0.72,
        cheekProminence: 1.18,
        noseWidth: 0.95,
      });
      const mouthGrill = sdBox(ax, y, pz, 0, 0.692, 0.094, 0.022, 0.011, 0.010, 0.003);
      const hoodPeak = sdCapsule(ax, y, pz, 0, 0.855, -0.012, 0, 0.935, 0.018, 0.106, 0.024);
      const hoodSide = sdCapsule(ax, y, pz, 0.082, 0.820, 0.014, 0.106, 0.570, -0.015, 0.040, 0.050);
      const hoodBack = sdEllipsoid(ax, y, pz, 0, 0.755, -0.048, 0.112, 0.165, 0.095);
      dHead = smin(dHead, mouthGrill, 0.004);
      dHead = smin(dHead, hoodPeak, 0.022);
      dHead = smin(dHead, hoodSide, 0.020);
      dHead = smin(dHead, hoodBack, 0.022);
    }

    if (y > 0.42 && y < 0.72) {
      dNeck = sdCapsule(ax, y, pz, 0, 0.670, -0.010, 0, 0.540, -0.005, 0.058, 0.076);
    }

    if (y < 0.58) {
      const t = clamp((0.55 - y) / 0.90, 0.0, 1.0);
      const rx = 0.188 - 0.024 * Math.sin(t * Math.PI * 0.85) + 0.020 * t;
      const rz = 0.118;
      const radial = Math.sqrt((ax / rx) ** 2 + ((pz - 0.006) / rz) ** 2);
      dTorso = smax((radial - 1.0) * Math.min(rx, rz), y - 0.55, 0.050);

      // Large twin cloak clasps + sweeping regal cape
      const clasp = sdSphere(ax, y, pz, 0.102, 0.492, 0.105, 0.032);
      const cloak = sdEllipsoid(ax, y, pz, 0, 0.14, -0.095, 0.370 + t * 0.07, 0.48, 0.040);
      dTorso = smin(dTorso, clasp, 0.010);
      dTorso = smin(dTorso, cloak, 0.030);
    }

    if (ax > 0.12 && y < 0.58) {
      const pauldron = sdEllipsoid(ax, y, pz, 0.210, 0.506, -0.004, 0.074, 0.066, 0.068);
      const upperArm = sdCapsule(ax, y, pz, 0.218, 0.485, -0.006, 0.254, 0.220, -0.015, 0.056, 0.046);
      const forearm = sdCapsule(ax, y, pz, 0.254, 0.220, -0.015, 0.274, -0.360, 0.020, 0.048, 0.038);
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
  const wide = modelId === 'hulk' ? 0.22 : modelId === 'vader' || modelId === 'doom' ? 0.14 : modelId === 'trump' ? 0.06 : 0.02;
  return [
    { minX: -0.115, maxX: 0.115, minY: 0.230, maxY: 0.560, minZ: 0.010, maxZ: 0.155, weight: 0.28, faceMask: 1.0 },
    { minX: -0.145, maxX: 0.145, minY: 0.210, maxY: 0.580, minZ: -0.145, maxZ: 0.055, weight: 0.10, faceMask: 0.45 },
    { minX: -0.185 - wide * 0.6, maxX: 0.185 + wide * 0.6, minY: 0.105, maxY: 0.295, minZ: -0.110, maxZ: 0.110, weight: 0.09, faceMask: 0.30 },
    { minX: -0.250 - wide, maxX: 0.250 + wide, minY: -0.740, maxY: 0.175, minZ: -0.195, maxZ: 0.195, weight: 0.33, faceMask: 0.15 },
    { minX: -0.340 - wide, maxX: -0.125, minY: -0.740, maxY: 0.200, minZ: -0.150, maxZ: 0.130, weight: 0.10, faceMask: 0.10 },
    { minX: 0.125, maxX: 0.340 + wide, minY: -0.740, maxY: 0.200, minZ: -0.150, maxZ: 0.130, weight: 0.10, faceMask: 0.10 },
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
  const maxAttempts = count * 20;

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
    if (d0 > 0.135 || d0 < -0.115) continue;

    let valid = true;
    for (let step = 0; step < 6; step++) {
      const d = humanSDF(x, y, z, modelId);
      if (Math.abs(d) < 0.0006) break;
      humanNormal(x, y, z, modelId, normalVec);
      x -= d * normalVec.x;
      y -= d * normalVec.y;
      z -= d * normalVec.z;
      if (Math.abs(x) > 0.65 || y < -0.82 || y > 0.65 || Math.abs(z) > 0.40) {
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
