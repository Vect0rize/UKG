import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { HumanModelId } from '../human/humanGeometry';
import { ParticleHuman, type ParticlePalette, type PointerState } from './ParticleHuman';
import { AmbientDust } from './AmbientDust';

export interface CameraTarget {
  azimuth: number;
  polar: number;
}

interface DustSceneProps {
  pointerState: React.MutableRefObject<PointerState>;
  cursorStrengthRef: React.MutableRefObject<number>;
  palette: ParticlePalette;
  modelId: HumanModelId;
  forceModeRef: React.MutableRefObject<number>;
  scatterPulseRef: React.MutableRefObject<number>;
  cameraTargetRef: React.MutableRefObject<CameraTarget>;
}

function OrbitCameraRig({ cameraTargetRef }: { cameraTargetRef: React.MutableRefObject<CameraTarget> }) {
  const { camera, size } = useThree();
  const currentAzimuth = useRef(0);
  const currentPolar = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(size.height, 1);
    const radius = aspect < 0.75 ? 2.05 : aspect < 1.1 ? 1.72 : 1.46;

    const lerp = 1.0 - Math.exp(-8.5 * dt);
    currentAzimuth.current += (cameraTargetRef.current.azimuth - currentAzimuth.current) * lerp;
    currentPolar.current += (cameraTargetRef.current.polar - currentPolar.current) * lerp;

    const az = currentAzimuth.current;
    const pol = currentPolar.current;
    const cosP = Math.cos(pol);

    cam.position.set(
      radius * Math.sin(az) * cosP,
      0.01 + radius * Math.sin(pol),
      radius * Math.cos(az) * cosP
    );
    cam.lookAt(0, 0.0, 0);
  });

  return null;
}

export function DustScene({
  pointerState,
  cursorStrengthRef,
  palette,
  modelId,
  forceModeRef,
  scatterPulseRef,
  cameraTargetRef,
}: DustSceneProps) {
  return (
    <>
      <color attach="background" args={['#020203']} />
      <OrbitCameraRig cameraTargetRef={cameraTargetRef} />
      <ParticleHuman
        pointerState={pointerState}
        cursorStrengthRef={cursorStrengthRef}
        palette={palette}
        modelId={modelId}
        forceModeRef={forceModeRef}
        scatterPulseRef={scatterPulseRef}
      />
      <AmbientDust pointerState={pointerState} />
      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.68}
          luminanceSmoothing={0.42}
          intensity={0.42}
        />
        <Vignette eskil={false} offset={0.22} darkness={0.78} />
      </EffectComposer>
    </>
  );
}
