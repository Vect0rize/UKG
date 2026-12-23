import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { ParticleHuman, type ParticlePalette, type PointerState } from './ParticleHuman';
import { AmbientDust } from './AmbientDust';

interface DustSceneProps {
  pointerState: React.MutableRefObject<PointerState>;
  cursorStrengthRef: React.MutableRefObject<number>;
  palette: ParticlePalette;
}

function ResponsiveCamera() {
  const { camera, size } = useThree();

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(size.height, 1);
    // Frame head cleanly near top while torso touches the bottom edge of the screen
    const targetZ = aspect < 0.75 ? 2.05 : aspect < 1.1 ? 1.72 : 1.46;
    cam.position.set(0, 0.01, targetZ);
    cam.lookAt(0, 0.0, 0);
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  return null;
}

export function DustScene({ pointerState, cursorStrengthRef, palette }: DustSceneProps) {
  return (
    <>
      <color attach="background" args={['#020203']} />
      <ResponsiveCamera />
      <ParticleHuman pointerState={pointerState} cursorStrengthRef={cursorStrengthRef} palette={palette} />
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
