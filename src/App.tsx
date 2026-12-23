import { useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { DustScene, type CameraTarget } from './components/DustScene';
import type { ParticlePalette, PointerState } from './components/ParticleHuman';
import { HUMAN_MODELS, type HumanModelId } from './human/humanGeometry';

const PALETTES: ParticlePalette[] = [
  { id: 'champagne', label: 'Champagne', primary: '#f5efe3', secondary: '#c7d1e0', accent: '#e3c294' },
  { id: 'ember', label: 'Ember', primary: '#ffcfb3', secondary: '#e85d2a', accent: '#ff2e00' },
  { id: 'cyan', label: 'Cyber Cyan', primary: '#e0fbff', secondary: '#38bdf8', accent: '#06b6d4' },
  { id: 'violet', label: 'Ultraviolet', primary: '#f3e8ff', secondary: '#a855f7', accent: '#ec4899' },
  { id: 'emerald', label: 'Jade', primary: '#dcfce7', secondary: '#34d399', accent: '#10b981' },
];

const FORCE_MODES = [
  { id: 0, label: 'REPEL' },
  { id: 1, label: 'ATTRACT' },
  { id: 2, label: 'VORTEX' },
];

const POSE_PRESETS = [
  { id: 'front', label: 'FRONT', azimuth: 0, polar: 0 },
  { id: 'three-quarter', label: '3/4', azimuth: 0.52, polar: 0.06 },
  { id: 'side', label: 'SIDE', azimuth: 1.32, polar: 0.02 },
];

export function App() {
  const [cursorStrength, setCursorStrength] = useState(1.0);
  const [selectedPaletteId, setSelectedPaletteId] = useState('champagne');
  const [customHex, setCustomHex] = useState('#ff6b3d');
  const [modelId, setModelId] = useState<HumanModelId>('male');
  const [forceMode, setForceMode] = useState(0);
  const [poseId, setPoseId] = useState('front');
  const [orbitMode, setOrbitMode] = useState(false);

  const cursorStrengthRef = useRef(1.0);
  const forceModeRef = useRef(0);
  const scatterPulseRef = useRef(0);
  const cameraTargetRef = useRef<CameraTarget>({ azimuth: 0, polar: 0 });
  const isOrbitDraggingRef = useRef(false);
  const lastDragPosRef = useRef({ x: 0, y: 0 });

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

  const triggerScatter = () => {
    scatterPulseRef.current = 1.0;
  };

  useEffect(() => {
    const isInsideControl = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('.hud-bar'));

    const updateNdc = (clientX: number, clientY: number) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerState.current.ndc.set(
        (clientX / w) * 2 - 1,
        -(clientY / h) * 2 + 1
      );
      pointerState.current.active = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isInsideControl(e.target)) {
        pointerState.current.active = false;
        return;
      }
      // Right-click drag OR Orbit Mode drag rotates the 3D camera
      if (e.button === 2 || orbitMode) {
        isOrbitDraggingRef.current = true;
        lastDragPosRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      updateNdc(e.clientX, e.clientY);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isOrbitDraggingRef.current) {
        const dx = e.clientX - lastDragPosRef.current.x;
        const dy = e.clientY - lastDragPosRef.current.y;
        lastDragPosRef.current = { x: e.clientX, y: e.clientY };
        cameraTargetRef.current.azimuth -= dx * 0.008;
        cameraTargetRef.current.polar = THREE.MathUtils.clamp(
          cameraTargetRef.current.polar + dy * 0.006,
          -0.45,
          0.55
        );
        setPoseId('custom');
        return;
      }
      if (isInsideControl(e.target)) {
        pointerState.current.active = false;
        return;
      }
      updateNdc(e.clientX, e.clientY);
    };

    const onPointerUp = () => {
      isOrbitDraggingRef.current = false;
    };

    const onPointerLeave = () => {
      isOrbitDraggingRef.current = false;
      pointerState.current.active = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        scatterPulseRef.current = 1.0;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (!isInsideControl(e.target)) e.preventDefault();
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('pointercancel', onPointerLeave);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('contextmenu', onContextMenu);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('pointercancel', onPointerLeave);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }, [orbitMode]);

  const handleSelectModel = (id: HumanModelId) => {
    setModelId(id);
    const meta = HUMAN_MODELS.find((m) => m.id === id);
    if (meta && selectedPaletteId !== 'custom') {
      setSelectedPaletteId(meta.defaultPaletteId);
    }
  };

  const handleSelectForceMode = (mode: number) => {
    setForceMode(mode);
    forceModeRef.current = mode;
  };

  const handleSelectPose = (pose: (typeof POSE_PRESETS)[number]) => {
    setPoseId(pose.id);
    cameraTargetRef.current = { azimuth: pose.azimuth, polar: pose.polar };
  };

  const handleStrengthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    cursorStrengthRef.current = val;
    setCursorStrength(val);
  };

  return (
    <main
      style={{
        position: 'relative',
        width: '100vw',
        height: '100dvh',
        background: '#020203',
        overflow: 'hidden',
        cursor: orbitMode ? 'grab' : 'default',
      }}
    >
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0.01, 1.46], fov: 44, near: 0.1, far: 20 }}
        gl={{
          antialias: false,
          powerPreference: 'high-performance',
          alpha: false,
          stencil: false,
        }}
      >
        <DustScene
          pointerState={pointerState}
          cursorStrengthRef={cursorStrengthRef}
          palette={activePalette}
          modelId={modelId}
          forceModeRef={forceModeRef}
          scatterPulseRef={scatterPulseRef}
          cameraTargetRef={cameraTargetRef}
        />
      </Canvas>

      {/* Top Model Selector */}
      <div className="hud-bar model-bar" role="group" aria-label="Character model selector">
        {HUMAN_MODELS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => handleSelectModel(m.id)}
            className={`hud-pill ${modelId === m.id ? 'is-active' : ''}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Bottom Interactive Dock */}
      <div className="hud-bar strength-control">
        {/* Force Modes */}
        <div className="hud-group" role="group" aria-label="Interaction mode">
          {FORCE_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleSelectForceMode(m.id)}
              className={`hud-pill ${forceMode === m.id ? 'is-active' : ''}`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <span className="control-divider" />

        {/* Scatter Trigger */}
        <button
          type="button"
          onClick={triggerScatter}
          title="Scatter & Reform (Spacebar)"
          className="hud-pill hud-action"
        >
          SCATTER
        </button>

        <span className="control-divider" />

        {/* Pose Presets & Orbit Toggle */}
        <div className="hud-group" role="group" aria-label="Camera pose presets">
          {POSE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPose(p)}
              className={`hud-pill ${poseId === p.id ? 'is-active' : ''}`}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setOrbitMode((v) => !v)}
            title="Drag anywhere to orbit 360° (or right-click drag)"
            className={`hud-pill ${orbitMode ? 'is-active' : ''}`}
          >
            ORBIT
          </button>
        </div>

        <span className="control-divider" />

        {/* Color Chooser */}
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

        {/* Force Strength Slider */}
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
