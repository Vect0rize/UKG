import { useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { DustScene } from './components/DustScene';
import type { ParticlePalette, PointerState } from './components/ParticleHuman';

const PALETTES: ParticlePalette[] = [
  { id: 'champagne', label: 'Champagne', primary: '#f5efe3', secondary: '#c7d1e0', accent: '#e3c294' },
  { id: 'ember', label: 'Ember', primary: '#ffcfb3', secondary: '#e85d2a', accent: '#ff2e00' },
  { id: 'cyan', label: 'Cyber Cyan', primary: '#e0fbff', secondary: '#38bdf8', accent: '#06b6d4' },
  { id: 'violet', label: 'Ultraviolet', primary: '#f3e8ff', secondary: '#a855f7', accent: '#ec4899' },
  { id: 'emerald', label: 'Jade', primary: '#dcfce7', secondary: '#34d399', accent: '#10b981' },
];

export function App() {
  const [cursorStrength, setCursorStrength] = useState(1.0);
  const [selectedPaletteId, setSelectedPaletteId] = useState('champagne');
  const [customHex, setCustomHex] = useState('#ff6b3d');
  const cursorStrengthRef = useRef(1.0);

  const activePalette: ParticlePalette =
    selectedPaletteId === 'custom'
      ? { id: 'custom', label: 'Custom', primary: '#ffffff', secondary: customHex, accent: customHex }
      : PALETTES.find((p) => p.id === selectedPaletteId) ?? PALETTES[0];

  const pointerState = useRef<PointerState>({
    ndc: new THREE.Vector2(0, 0),
    active: false,
    cursor3D: new THREE.Vector3(0, 0.25, 0.06),
    cursorSpeed: 0,
    cursorActive: 0,
  });

  useEffect(() => {
    const isInsideControl = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('.strength-control'));

    const updateNdc = (clientX: number, clientY: number) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerState.current.ndc.set(
        (clientX / w) * 2 - 1,
        -(clientY / h) * 2 + 1
      );
      pointerState.current.active = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isInsideControl(e.target)) {
        pointerState.current.active = false;
        return;
      }
      updateNdc(e.clientX, e.clientY);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isInsideControl(e.target)) {
        pointerState.current.active = false;
        return;
      }
      updateNdc(e.clientX, e.clientY);
    };

    const onPointerLeave = () => {
      pointerState.current.active = false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isInsideControl(e.target)) return;
      if (e.touches.length > 0) {
        updateNdc(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isInsideControl(e.target)) return;
      if (e.touches.length > 0) {
        updateNdc(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const onTouchEnd = () => {
      pointerState.current.active = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('pointercancel', onPointerLeave);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('pointercancel', onPointerLeave);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const handleStrengthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    cursorStrengthRef.current = val;
    setCursorStrength(val);
  };

  return (
    <main style={{ position: 'relative', width: '100vw', height: '100dvh', background: '#020203', overflow: 'hidden' }}>
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0.08, 1.52], fov: 44, near: 0.1, far: 20 }}
        gl={{
          antialias: false,
          powerPreference: 'high-performance',
          alpha: false,
          stencil: false,
        }}
      >
        <DustScene pointerState={pointerState} cursorStrengthRef={cursorStrengthRef} palette={activePalette} />
      </Canvas>

      <div className="strength-control">
        <div className="color-chooser" role="group" aria-label="Particle color theme">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.label}
              aria-label={p.label}
              onClick={() => setSelectedPaletteId(p.id)}
              className={`color-swatch ${selectedPaletteId === p.id ? 'is-active' : ''}`}
              style={{ background: `linear-gradient(135deg, ${p.primary}, ${p.accent})` }}
            />
          ))}
          <label className={`color-swatch color-custom ${selectedPaletteId === 'custom' ? 'is-active' : ''}`} title="Custom color">
            <input
              type="color"
              value={customHex}
              onChange={(e) => {
                setCustomHex(e.target.value);
                setSelectedPaletteId('custom');
              }}
              aria-label="Pick custom particle color"
            />
            <span style={{ background: customHex }} />
          </label>
        </div>

        <span className="control-divider" />

        <label htmlFor="cursor-strength" className="strength-label">
          FORCE
        </label>
        <input
          id="cursor-strength"
          type="range"
          min="0"
          max="2.5"
          step="0.05"
          value={cursorStrength}
          onChange={handleStrengthChange}
          className="strength-slider"
        />
        <span className="strength-value">{cursorStrength.toFixed(2)}</span>
      </div>
    </main>
  );
}

export default App;
