import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { generateHumanParticles, type HumanModelId } from '../human/humanGeometry';
import { DustSimulation } from '../human/DustSimulation';
import { renderVertexShader, renderFragmentShader } from '../human/DustShaders';

export interface PointerState {
  ndc: THREE.Vector2;
  active: boolean;
  cursor3D: THREE.Vector3;
  cursorSpeed: number;
  cursorActive: number;
}

export interface ParticlePalette {
  id: string;
  label: string;
  primary: string;
  secondary: string;
  accent: string;
}

interface ParticleHumanProps {
  pointerState: React.MutableRefObject<PointerState>;
  cursorStrengthRef: React.MutableRefObject<number>;
  palette: ParticlePalette;
  modelId: HumanModelId;
  forceModeRef: React.MutableRefObject<number>;
  scatterPulseRef: React.MutableRefObject<number>;
}

function getOptimalTexSize(): number {
  if (typeof window === 'undefined') return 192;
  const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;
  const cores = navigator.hardwareConcurrency || 4;
  if (isMobile) return 144; // 20,736 particles
  if (cores >= 8 && window.innerWidth >= 1280) return 240; // 57,600 particles
  return 208; // 43,264 particles
}

export function ParticleHuman({
  pointerState,
  cursorStrengthRef,
  palette,
  modelId,
  forceModeRef,
  scatterPulseRef,
}: ParticleHumanProps) {
  const { gl, camera } = useThree();
  const pointsRef = useRef<THREE.Points>(null);
  const simRef = useRef<DustSimulation | null>(null);

  const texSize = useMemo(() => getOptimalTexSize(), []);
  const initialData = useMemo(() => generateHumanParticles(texSize, 'male'), [texSize]);

  const geometry = useMemo(() => {
    const count = initialData.count;
    const geo = new THREE.BufferGeometry();

    const positions = new Float32Array(count * 3);
    const simUvs = new Float32Array(count * 2);
    const randoms = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      positions[i3] = initialData.restPositions[i4];
      positions[i3 + 1] = initialData.restPositions[i4 + 1];
      positions[i3 + 2] = initialData.restPositions[i4 + 2];

      const col = i % texSize;
      const row = Math.floor(i / texSize);
      simUvs[i * 2] = (col + 0.5) / texSize;
      simUvs[i * 2 + 1] = (row + 0.5) / texSize;

      randoms[i4] = initialData.randoms[i4];
      randoms[i4 + 1] = initialData.randoms[i4 + 1];
      randoms[i4 + 2] = initialData.randoms[i4 + 2];
      randoms[i4 + 3] = initialData.randoms[i4 + 3];
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSimUv', new THREE.BufferAttribute(simUvs, 2));
    geo.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 4));
    return geo;
  }, [initialData, texSize]);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: renderVertexShader,
      fragmentShader: renderFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        tPosition: { value: null },
        tVelocity: { value: null },
        tNormal: { value: null },
        tWeights: { value: null },
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uHeadRot: { value: new THREE.Vector2() },
        uNeckRot: { value: new THREE.Vector2() },
        uTorsoRot: { value: new THREE.Vector2() },
        uColorPrimary: { value: new THREE.Color('#f5efe3') },
        uColorSecondary: { value: new THREE.Color('#c7d1e0') },
        uColorAccent: { value: new THREE.Color('#e3c294') },
      },
    });
  }, []);

  // Create & dispose GPGPU simulation strictly inside useEffect so React StrictMode never uses disposed FBOs
  useEffect(() => {
    const sim = new DustSimulation(gl, initialData);
    simRef.current = sim;
    material.uniforms.tPosition.value = sim.currentPositionTexture;
    material.uniforms.tVelocity.value = sim.currentVelocityTexture;
    material.uniforms.tNormal.value = sim.normalTexture;
    material.uniforms.tWeights.value = sim.weightsTexture;

    return () => {
      sim.dispose();
      simRef.current = null;
    };
  }, [gl, initialData, material]);

  // Morph live particles smoothly whenever the selected character model changes
  const isFirstModelMount = useRef(true);
  useEffect(() => {
    if (isFirstModelMount.current) {
      isFirstModelMount.current = false;
      if (modelId === 'male') return;
    }
    const sim = simRef.current;
    if (!sim) return;
    const nextData = generateHumanParticles(texSize, modelId);
    sim.updateTargetData(nextData);
    scatterPulseRef.current = Math.max(scatterPulseRef.current, 0.42);
  }, [modelId, texSize, scatterPulseRef]);

  // Persistent scratch math objects
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const camDir = useMemo(() => new THREE.Vector3(), []);
  const interactionPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.06), []);
  const rawHit = useMemo(() => new THREE.Vector3(), []);
  const smoothCursor = useRef(new THREE.Vector3(0, 0.25, 0.06));
  const prevCursor = useRef(new THREE.Vector3(0, 0.25, 0.06));
  const cursorVel = useRef(new THREE.Vector3());
  const smoothSpeed = useRef(0);
  const smoothActive = useRef(0);

  const headRot = useRef(new THREE.Vector2());
  const neckRot = useRef(new THREE.Vector2());
  const torsoRot = useRef(new THREE.Vector2());
  const targetPrimary = useMemo(() => new THREE.Color(palette.primary), [palette.primary]);
  const targetSecondary = useMemo(() => new THREE.Color(palette.secondary), [palette.secondary]);
  const targetAccent = useMemo(() => new THREE.Color(palette.accent), [palette.accent]);

  useFrame((state, delta) => {
    const sim = simRef.current;
    if (!sim) return;

    const dt = Math.min(Math.max(delta, 0.001), 0.033);
    const time = state.clock.elapsedTime;
    const pState = pointerState.current;

    const targetActive = pState.active ? 1.0 : 0.0;
    smoothActive.current += (targetActive - smoothActive.current) * (1.0 - Math.exp(-8.0 * dt));

    if (pState.active) {
      camera.getWorldDirection(camDir).negate();
      interactionPlane.set(camDir, -0.06);
      raycaster.setFromCamera(pState.ndc, camera);
      if (raycaster.ray.intersectPlane(interactionPlane, rawHit)) {
        const lerpAlpha = 1.0 - Math.exp(-24.0 * dt);
        smoothCursor.current.lerp(rawHit, lerpAlpha);
      }
    }

    cursorVel.current
      .subVectors(smoothCursor.current, prevCursor.current)
      .divideScalar(dt);
    prevCursor.current.copy(smoothCursor.current);

    const instSpeed = pState.active ? cursorVel.current.length() : 0.0;
    smoothSpeed.current += (instSpeed - smoothSpeed.current) * (1.0 - Math.exp(-10.0 * dt));

    pState.cursor3D.copy(smoothCursor.current);
    pState.cursorSpeed = smoothSpeed.current;
    pState.cursorActive = smoothActive.current;

    // Responsive head, neck & upper-body look-at toward cursor
    let targetHeadYaw = Math.sin(time * 0.35) * 0.04;
    let targetHeadPitch = Math.cos(time * 0.28) * 0.02;

    if (smoothActive.current > 0.01) {
      const dx = smoothCursor.current.x - 0.0;
      const dy = smoothCursor.current.y - 0.367; // centered upper-body eye level
      const dz = 0.72; // forward gaze focal depth

      const lookYaw = THREE.MathUtils.clamp(Math.atan2(dx, dz), -0.72, 0.72);
      const lookPitch = THREE.MathUtils.clamp(-Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)), -0.42, 0.38);

      targetHeadYaw = THREE.MathUtils.lerp(targetHeadYaw, lookYaw, smoothActive.current);
      targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, lookPitch, smoothActive.current);
    }

    const headLerp = 1.0 - Math.exp(-20.0 * dt);
    headRot.current.x += (targetHeadYaw - headRot.current.x) * headLerp;
    headRot.current.y += (targetHeadPitch - headRot.current.y) * headLerp;

    const neckLerp = 1.0 - Math.exp(-14.0 * dt);
    neckRot.current.x += (targetHeadYaw * 0.52 - neckRot.current.x) * neckLerp;
    neckRot.current.y += (targetHeadPitch * 0.48 - neckRot.current.y) * neckLerp;

    const torsoLerp = 1.0 - Math.exp(-9.0 * dt);
    torsoRot.current.x += (targetHeadYaw * 0.28 - torsoRot.current.x) * torsoLerp;
    torsoRot.current.y += (targetHeadPitch * 0.14 - torsoRot.current.y) * torsoLerp;

    const scatter = scatterPulseRef.current;
    scatterPulseRef.current = Math.max(0, scatter - dt * 2.4);

    sim.step(
      gl,
      time,
      dt,
      smoothCursor.current,
      cursorVel.current,
      smoothSpeed.current,
      smoothActive.current,
      cursorStrengthRef.current,
      forceModeRef.current,
      scatter,
      headRot.current,
      neckRot.current,
      torsoRot.current
    );

    const u = material.uniforms;
    u.tPosition.value = sim.currentPositionTexture;
    u.tVelocity.value = sim.currentVelocityTexture;
    u.uTime.value = time;
    u.uHeadRot.value.copy(headRot.current);
    u.uNeckRot.value.copy(neckRot.current);
    u.uTorsoRot.value.copy(torsoRot.current);

    const colorLerp = 1.0 - Math.exp(-8.0 * dt);
    (u.uColorPrimary.value as THREE.Color).lerp(targetPrimary, colorLerp);
    (u.uColorSecondary.value as THREE.Color).lerp(targetSecondary, colorLerp);
    (u.uColorAccent.value as THREE.Color).lerp(targetAccent, colorLerp);
  });

  return (
    <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />
  );
}
