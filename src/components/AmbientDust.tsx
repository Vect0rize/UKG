import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PointerState } from './ParticleHuman';

const ambientVertexShader = /* glsl */ `
attribute vec4 aData; // x: size, y: speed, z: tint, w: phase

uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uCursor3D;
uniform float uCursorActive;

varying float vAlpha;
varying float vTint;

void main() {
  vec3 pos = position;

  // Slow atmospheric convection currents
  float t = uTime * (0.08 + aData.y * 0.06);
  pos.x += sin(t + aData.w) * 0.14;
  pos.y += cos(t * 0.8 + aData.w * 1.3) * 0.12 + mod(uTime * 0.015 * aData.y, 0.4) - 0.2;
  pos.z += sin(t * 0.6 + aData.w * 0.7) * 0.10;

  // Gentle displacement when cursor passes near ambient dust
  if (uCursorActive > 0.01) {
    vec3 diff = pos - uCursor3D;
    float d = length(diff);
    float r = 0.65;
    if (d < r) {
      float f = pow(1.0 - d / r, 2.0) * uCursorActive;
      pos += normalize(diff + vec3(0.001)) * f * 0.28;
    }
  }

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  float dist = max(-mvPosition.z, 0.5);

  gl_PointSize = clamp(aData.x * (1.0 / dist) * 11.0 * uPixelRatio, 1.0, 10.0 * uPixelRatio);

  float depthFade = smoothstep(5.5, 1.2, dist);
  vAlpha = (0.10 + 0.14 * sin(uTime * 0.9 + aData.w)) * depthFade;
  vTint = aData.z;

  gl_Position = projectionMatrix * mvPosition;
}
`;

const ambientFragmentShader = /* glsl */ `
precision highp float;

varying float vAlpha;
varying float vTint;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float r2 = dot(uv, uv);
  if (r2 > 0.25) discard;

  float shape = exp(-r2 * 16.0);
  vec3 warmWhite = vec3(0.95, 0.92, 0.86);
  vec3 silver    = vec3(0.76, 0.80, 0.86);
  vec3 champagne = vec3(0.88, 0.75, 0.56);

  vec3 col = mix(silver, warmWhite, vTint);
  col = mix(col, champagne, smoothstep(0.65, 1.0, vTint) * 0.6);

  gl_FragColor = vec4(col, shape * vAlpha);
}
`;

interface AmbientDustProps {
  pointerState: React.MutableRefObject<PointerState>;
}

export function AmbientDust({ pointerState }: AmbientDustProps) {
  const count = useMemo(() => {
    if (typeof window === 'undefined') return 1800;
    const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;
    return isMobile ? 1200 : 2800;
  }, []);

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const data = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      positions[i3] = (Math.random() - 0.5) * 5.2;
      positions[i3 + 1] = (Math.random() - 0.5) * 3.2;
      positions[i3 + 2] = (Math.random() - 0.5) * 3.2 - 0.3;

      data[i4] = 0.4 + Math.random() * 1.1;
      data[i4 + 1] = 0.3 + Math.random() * 0.9;
      data[i4 + 2] = Math.random();
      data[i4 + 3] = Math.random() * Math.PI * 2;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aData', new THREE.BufferAttribute(data, 4));
    return geo;
  }, [count]);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: ambientVertexShader,
      fragmentShader: ambientFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uCursor3D: { value: new THREE.Vector3() },
        uCursorActive: { value: 0 },
      },
    });
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((state) => {
    const pState = pointerState.current;
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uCursor3D.value.copy(pState.cursor3D);
    material.uniforms.uCursorActive.value = pState.cursorActive;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}
