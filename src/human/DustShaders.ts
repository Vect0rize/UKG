const GLSL_NOISE = /* glsl */ `
vec3 safeNorm(vec3 v) {
  float len = length(v);
  return len > 1e-5 ? v / len : vec3(0.0, 0.0, 1.0);
}

bool isBadVec(vec3 v) {
  return any(isnan(v)) || any(isinf(v)) || dot(v, v) > 36.0;
}

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 curlNoise(vec3 p) {
  const float e = 0.08;
  float n1 = snoise(p + vec3(0.0, e, 0.0));
  float n2 = snoise(p - vec3(0.0, e, 0.0));
  float n3 = snoise(p + vec3(0.0, 0.0, e));
  float n4 = snoise(p - vec3(0.0, 0.0, e));
  float n5 = snoise(p + vec3(e, 0.0, 0.0));
  float n6 = snoise(p - vec3(e, 0.0, 0.0));
  float x = (n1 - n2) - (n3 - n4);
  float y = (n3 - n4) - (n5 - n6);
  float z = (n5 - n6) - (n1 - n2);
  return safeNorm(vec3(x, y, z));
}
`;

const GLSL_ROTATION = /* glsl */ `
vec3 rotateYawPitch(vec3 p, vec3 pivot, float yaw, float pitch) {
  vec3 q = p - pivot;
  float cy = cos(yaw);
  float sy = sin(yaw);
  float cp = cos(pitch);
  float sp = sin(pitch);
  float y1 = q.y * cp - q.z * sp;
  float z1 = q.y * sp + q.z * cp;
  float x2 = q.x * cy + z1 * sy;
  float z2 = -q.x * sy + z1 * cy;
  return vec3(x2, y1, z2) + pivot;
}

vec3 computeArticulatedPos(vec3 restPos, vec4 weights, vec2 headRot, vec2 neckRot, vec2 torsoRot, float time, vec3 cursor3D, float cursorActive) {
  vec3 p = restPos;

  // Subtle organic breathing on ribcage/shoulders
  float breath = sin(time * 1.15) * 0.5 + 0.5;
  float chestMask = weights.z * smoothstep(-0.22, 0.08, restPos.y);
  p.z += chestMask * breath * 0.0045;
  p.y += chestMask * breath * 0.0025;

  // 1. Upper torso rotation around waist (0, -0.34, 0)
  vec3 pTorso = rotateYawPitch(p, vec3(0.0, -0.34, 0.0), torsoRot.x, torsoRot.y);
  p = mix(p, pTorso, weights.z);

  // 2. Neck rotation around C7 (0, 0.15, -0.005)
  vec3 pNeck = rotateYawPitch(p, vec3(0.0, 0.15, -0.005), neckRot.x, neckRot.y);
  p = mix(p, pNeck, weights.y);

  // 3. Head rotation around occipital/atlas pivot (0, 0.25, -0.008)
  vec3 pHead = rotateYawPitch(p, vec3(0.0, 0.25, -0.008), headRot.x, headRot.y);
  p = mix(p, pHead, weights.x);

  // 4. Eye gaze micro-tracking toward cursor
  if (weights.w > 0.05 && cursorActive > 0.01) {
    vec3 toCursor = safeNorm(cursor3D - vec3(0.0, 0.367, 0.08));
    p.x += toCursor.x * weights.w * 0.0065 * cursorActive;
    p.y += toCursor.y * weights.w * 0.0045 * cursorActive;
  }

  return p;
}
`;

export const simVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`;

export const velocityFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D tPosition;
uniform sampler2D tVelocity;
uniform sampler2D tRest;
uniform sampler2D tNormal;
uniform sampler2D tWeights;

uniform float uTime;
uniform float uDt;
uniform vec3 uCursor3D;
uniform vec3 uCursorVel3D;
uniform float uCursorSpeed;
uniform float uCursorActive;
uniform float uCursorStrength;
uniform float uForceMode;    // 0.0 = Repel, 1.0 = Attract, 2.0 = Vortex
uniform float uScatterPulse; // > 0.0 = Blast outward into dust nebula

uniform vec2 uHeadRot;
uniform vec2 uNeckRot;
uniform vec2 uTorsoRot;

varying vec2 vUv;

${GLSL_NOISE}
${GLSL_ROTATION}

void main() {
  vec4 posData = texture2D(tPosition, vUv);
  vec4 velData = texture2D(tVelocity, vUv);
  vec4 restData = texture2D(tRest, vUv);
  vec4 normData = texture2D(tNormal, vUv);
  vec4 weights = texture2D(tWeights, vUv);

  vec3 pos = posData.xyz;
  float energy = clamp(posData.w, 0.0, 1.0);
  vec3 vel = velData.xyz;
  float trail = clamp(velData.w, 0.0, 1.0);

  vec3 restPos = restData.xyz;
  float regionType = restData.w;

  // NaN / Inf safety recovery
  if (isBadVec(pos) || isBadVec(vel)) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  vec3 targetPos = computeArticulatedPos(
    restPos, weights, uHeadRot, uNeckRot, uTorsoRot, uTime, uCursor3D, uCursorActive
  );

  float driftAmp = regionType > 1.5 ? 0.012 : 0.0018;
  vec3 ambientDrift = curlNoise(restPos * 3.2 + vec3(0.0, uTime * 0.14, uTime * 0.09)) * driftAmp;
  targetPos += ambientDrift;

  float stiffness = mix(12.5, 4.5, energy);
  vec3 toTarget = targetPos - pos;
  vec3 springForce = toTarget * stiffness;

  // 3D Cursor Force Field
  vec3 cursorForce = vec3(0.0);
  if (uCursorActive > 0.001 && uCursorStrength > 0.001) {
    vec3 diff = pos - uCursor3D;
    float dist = length(diff);

    float fastFactor = clamp(uCursorSpeed * 0.42, 0.0, 1.0);
    float radiusScale = mix(0.75, 1.35, clamp(uCursorStrength / 2.5, 0.0, 1.0));
    float radius = mix(0.24, 0.46, fastFactor) * radiusScale;

    if (dist < radius) {
      float normDist = dist / radius;
      float falloff = pow(1.0 - normDist, 2.0) * uCursorActive * uCursorStrength;
      vec3 dir = dist > 0.0002 ? diff / dist : safeNorm(normData.xyz);

      // Mode 0: Repel | Mode 1: Attract | Mode 2: Vortex
      vec3 primaryForce = vec3(0.0);
      if (uForceMode < 0.5) {
        float repelStrength = mix(3.2, 8.2, fastFactor);
        primaryForce = dir * repelStrength * falloff;
      } else if (uForceMode < 1.5) {
        float attractStrength = mix(3.6, 8.8, fastFactor);
        primaryForce = -dir * attractStrength * falloff;
      } else {
        vec3 vortexAxis = safeNorm(cross(dir, vec3(0.0, 0.85, 0.52)));
        primaryForce = vortexAxis * (8.5 * falloff) - dir * (1.2 * falloff);
      }

      vec3 wakePush = uCursorVel3D * (1.75 * falloff * (0.35 + fastFactor * 1.4));
      vec3 velDir = uCursorSpeed > 0.01 ? safeNorm(uCursorVel3D) : vec3(0.0, 0.0, 1.0);
      vec3 swirlAxis = cross(dir, velDir);
      vec3 swirl = swirlAxis * (2.5 * fastFactor * falloff);
      vec3 turb = curlNoise(pos * 4.8 + vec3(uTime * 1.1)) * mix(0.75, 4.4, fastFactor) * falloff;

      cursorForce = primaryForce + wakePush + swirl + turb;
    }
  }

  // Scatter / Explode impulse across the entire figure
  vec3 scatterForce = vec3(0.0);
  if (uScatterPulse > 0.001) {
    vec3 outDir = safeNorm(pos - vec3(0.0, 0.02, 0.0));
    vec3 scatterCurl = curlNoise(pos * 3.8 + vec3(uTime * 2.3));
    scatterForce = (outDir * 14.0 + scatterCurl * 9.5) * uScatterPulse;
  }

  float speed = length(vel);
  vec3 flightCurl = vec3(0.0);
  if (speed > 0.03) {
    flightCurl = curlNoise(pos * 3.5 + vec3(uTime * 0.45)) * min(speed * 0.45, 0.9);
  }

  float dt = clamp(uDt, 0.0001, 0.033);
  vec3 totalForce = springForce + cursorForce + scatterForce + flightCurl;
  vel += totalForce * dt;

  float dampRate = mix(5.4, 3.8, energy);
  vel *= exp(-dampRate * dt);

  float maxSpeed = 3.5;
  float vLen = length(vel);
  if (vLen > maxSpeed) {
    vel = (vel / vLen) * maxSpeed;
  }

  float newTrail = clamp(max(trail * exp(-2.5 * dt), vLen * 0.45), 0.0, 1.0);
  if (isBadVec(vel)) vel = vec3(0.0);

  gl_FragColor = vec4(vel, newTrail);
}
`;

export const positionFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D tPosition;
uniform sampler2D tVelocity;
uniform sampler2D tRest;
uniform sampler2D tWeights;

uniform float uTime;
uniform float uDt;
uniform vec3 uCursor3D;
uniform float uCursorSpeed;
uniform float uCursorActive;
uniform float uCursorStrength;
uniform float uForceMode;    // 0.0 = Repel, 1.0 = Attract, 2.0 = Vortex
uniform float uScatterPulse; // > 0.0 = Blast outward into dust nebula
uniform vec2 uHeadRot;
uniform vec2 uNeckRot;
uniform vec2 uTorsoRot;

varying vec2 vUv;

${GLSL_NOISE}
${GLSL_ROTATION}

void main() {
  vec4 posData = texture2D(tPosition, vUv);
  vec4 velData = texture2D(tVelocity, vUv);
  vec4 restData = texture2D(tRest, vUv);
  vec4 weights = texture2D(tWeights, vUv);

  vec3 pos = posData.xyz;
  float energy = clamp(posData.w, 0.0, 1.0);
  vec3 vel = velData.xyz;

  float dt = clamp(uDt, 0.0001, 0.033);

  if (isBadVec(pos) || isBadVec(vel)) {
    pos = computeArticulatedPos(
      restData.xyz, weights, uHeadRot, uNeckRot, uTorsoRot, uTime, uCursor3D, uCursorActive
    );
    gl_FragColor = vec4(pos, 0.0);
    return;
  }

  pos += vel * dt;

  float fastFactor = clamp(uCursorSpeed * 0.42, 0.0, 1.0);
  float radiusScale = mix(0.75, 1.35, clamp(uCursorStrength / 2.5, 0.0, 1.0));
  float radius = mix(0.24, 0.46, fastFactor) * radiusScale;
  float dist = length(pos - uCursor3D);
  float proxEnergy = (uCursorActive > 0.01 && uCursorStrength > 0.01) ? pow(clamp(1.0 - dist / radius, 0.0, 1.0), 1.5) * uCursorActive * clamp(uCursorStrength, 0.0, 1.5) : 0.0;
  float velEnergy = clamp(length(vel) * 0.55, 0.0, 1.0);

  float targetEnergy = max(proxEnergy, velEnergy);
  float decay = exp(-1.8 * dt);
  energy = clamp(max(energy * decay, targetEnergy), 0.0, 1.0);

  gl_FragColor = vec4(pos, energy);
}
`;

export const renderVertexShader = /* glsl */ `
precision highp float;

attribute vec2 aSimUv;
attribute vec4 aRandom;

uniform sampler2D tPosition;
uniform sampler2D tVelocity;
uniform sampler2D tNormal;
uniform sampler2D tWeights;

uniform float uTime;
uniform float uPixelRatio;
uniform vec2 uHeadRot;
uniform vec2 uNeckRot;
uniform vec2 uTorsoRot;

varying float vEnergy;
varying float vTrail;
varying float vLight;
varying float vRim;
varying float vTint;
varying float vAlpha;
varying float vEyeMask;

vec3 safeNormV(vec3 v) {
  float l = length(v);
  return l > 1e-5 ? v / l : vec3(0.0, 0.0, 1.0);
}

vec3 rotYP(vec3 v, float yaw, float pitch) {
  float cy = cos(yaw); float sy = sin(yaw);
  float cp = cos(pitch); float sp = sin(pitch);
  float y1 = v.y * cp - v.z * sp;
  float z1 = v.y * sp + v.z * cp;
  return vec3(v.x * cy + z1 * sy, y1, -v.x * sy + z1 * cy);
}

void main() {
  vec4 posData = texture2D(tPosition, aSimUv);
  vec4 velData = texture2D(tVelocity, aSimUv);
  vec4 normData = texture2D(tNormal, aSimUv);
  vec4 weights = texture2D(tWeights, aSimUv);

  vec3 pos = posData.xyz;
  float energy = clamp(posData.w, 0.0, 1.0);
  float trail = clamp(velData.w, 0.0, 1.0);

  // Rotate surface normal to match current articulated head/neck/torso pose
  vec3 n = normData.xyz;
  vec3 nTorso = rotYP(n, uTorsoRot.x, uTorsoRot.y);
  n = safeNormV(mix(n, nTorso, weights.z));
  vec3 nNeck = rotYP(n, uNeckRot.x, uNeckRot.y);
  n = safeNormV(mix(n, nNeck, weights.y));
  vec3 nHead = rotYP(n, uHeadRot.x, uHeadRot.y);
  n = safeNormV(mix(n, nHead, weights.x));

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  vec3 viewDir = safeNormV(-mvPosition.xyz);

  // Cinematic 3-point lighting so facial planes (nose, brow, cheekbones, lips) sculpt clearly
  vec3 keyLightDir = normalize(vec3(-0.48, 0.62, 0.72));
  vec3 rimLightDir = normalize(vec3(0.65, 0.25, -0.70));

  float keyDiff = max(dot(n, keyLightDir), 0.0);
  float rimDiff = max(dot(n, rimLightDir), 0.0);
  float fresnel = pow(1.0 - abs(dot(n, viewDir)), 2.2);

  vLight = 0.22 + keyDiff * 0.78;
  vRim = clamp(fresnel * 0.80 + rimDiff * 0.42, 0.0, 1.0);
  vEnergy = energy;
  vTrail = trail;
  vTint = aRandom.z;
  vEyeMask = weights.w;

  float shimmer = 0.88 + 0.12 * sin(uTime * 1.8 + aRandom.w);
  float faceDetail = normData.w;

  // Finer particles on the face so facial features stay crisp and never bloom into a blob
  float baseSize = aRandom.y * mix(1.05, 0.62, faceDetail);
  float energyExpand = 1.0 + energy * 0.70;
  float distScale = 1.0 / max(-mvPosition.z, 0.5);

  gl_PointSize = clamp(baseSize * energyExpand * distScale * 10.5 * uPixelRatio, 1.1, 11.5 * uPixelRatio);

  // Calibrated opacity: lower per-particle alpha in dense face region so additive stacking reveals anatomy
  float baseAlpha = mix(0.28, 0.18, faceDetail) * shimmer;
  vAlpha = clamp(baseAlpha + vRim * 0.18 + energy * 0.34, 0.08, 0.85);

  gl_Position = projectionMatrix * mvPosition;
}
`;

export const renderFragmentShader = /* glsl */ `
precision highp float;

uniform vec3 uColorPrimary;
uniform vec3 uColorSecondary;
uniform vec3 uColorAccent;

varying float vEnergy;
varying float vTrail;
varying float vLight;
varying float vRim;
varying float vTint;
varying float vAlpha;
varying float vEyeMask;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float r2 = dot(uv, uv);
  if (r2 > 0.25) discard;

  float soft = exp(-r2 * 14.5);
  float core = exp(-r2 * 40.0) * 0.40;
  float shape = clamp(soft + core, 0.0, 1.0);

  vec3 baseColor = mix(uColorSecondary, uColorPrimary, smoothstep(0.15, 0.75, vTint));
  baseColor = mix(baseColor, uColorAccent, smoothstep(0.62, 1.0, vTint) * 0.72);

  vec3 litColor = baseColor * vLight + mix(uColorSecondary, uColorAccent, 0.5) * vRim * 0.45;
  vec3 disturbedColor = mix(uColorPrimary, uColorAccent, 0.65) * 1.18;
  vec3 finalColor = mix(litColor, disturbedColor, clamp(vEnergy * 0.75 + vTrail * 0.35, 0.0, 1.0));

  // Subtle alive eye catchlight
  finalColor += uColorPrimary * vEyeMask * 0.22;

  float alpha = shape * vAlpha;
  gl_FragColor = vec4(finalColor, alpha);
}
`;
