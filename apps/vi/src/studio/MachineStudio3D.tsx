import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Eye, EyeOff, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import type { Schematic3D } from '../types/saathi';
import {
  buildProceduralScene,
  detectPresetKey,
  type BuiltProceduralScene,
  type ScenePresetKey,
} from './proceduralScenes3D';

export type DynamicShape3D =
  | 'box'
  | 'cylinder'
  | 'capsule'
  | 'cone'
  | 'torus'
  | 'spoked_wheel'
  | 'mesh_cage'
  | 'truss_beam'
  | 'tube_path'
  | 'hmi_panel'
  | 'dial_gauge'
  | 'push_button'
  | 'rotary_switch';

export interface DynamicPart3D {
  id: string;
  label: string;
  shape: DynamicShape3D;
  pos: [number, number, number];
  rot?: [number, number, number];
  size: [number, number, number];
  color: string;
  metalness?: number;
  roughness?: number;
  is_highlight?: boolean;
  edges?: boolean;
  points?: [number, number, number][];
  screen_title?: string;
  screen_lines?: string[];
  gauge_value?: string;
  instruction?: string;
}

export interface DynamicStep3D {
  title: string;
  instruction: string;
  target_part_id?: string;
  pointer_dir?: 'top' | 'front' | 'left' | 'right';
}

export interface DynamicScene3D {
  title: string;
  subtitle?: string;
  sop_reference?: string;
  camera_pos?: [number, number, number];
  camera_target?: [number, number, number];
  blueprint_url?: string;
  grounding_sources?: Array<{ title?: string; url?: string }>;
  generated_by?: string;
  steps?: DynamicStep3D[];
  parts: DynamicPart3D[];
}

interface Props {
  schematic?: Schematic3D | null;
  dynamicScene?: DynamicScene3D | null;
  /** Strictly deterministic 3D preset override (zero cross-contamination!) */
  presetKeyOverride?: ScenePresetKey | null;
  reusedFromCache?: boolean;
  highlightPartId?: string;
  compact?: boolean;
  onSelectPart?: (part: any) => void;
}

interface ProjectedTag {
  id: string;
  label: string;
  description: string;
  color: string;
  ax: number;
  ay: number;
  lx: number;
  ly: number;
  side: 'left' | 'right';
  visible: boolean;
}

const BUILD_STAGES = [
  'Grounding specs in Vedanta SOPs & live engineering references...',
  'Extracting CAD geometry, cages, wheels & button coordinates...',
  'Synthesizing PBR metallic finishes & blueprint crease lines...',
  'Calibrating 3D target pointer arrows onto active controls...',
];

function makeDynamicHmiTexture(title: string, lines: string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#071422';
  ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 304);
  ctx.fillStyle = '#0c233a';
  ctx.fillRect(14, 14, 484, 52);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 24px monospace';
  ctx.fillText((title || 'SCADA HMI').slice(0, 26), 24, 48);
  const shown = lines.length ? lines : ['STATUS: READY', 'MODE: OPERATOR', 'INTERLOCK: SAFE'];
  shown.slice(0, 4).forEach((ln, idx) => {
    ctx.fillStyle = idx === 0 ? '#4ade80' : '#facc15';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(String(ln).slice(0, 32), 26, 112 + idx * 46);
  });
  return new THREE.CanvasTexture(c);
}

function makeDynamicGaugeTexture(val: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(128, 128, 86, Math.PI * 0.9, Math.PI * 1.65);
  ctx.stroke();
  ctx.strokeStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(128, 128, 86, Math.PI * 1.68, Math.PI * 2.1);
  ctx.stroke();
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(-0.45);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-4, -84, 8, 92);
  ctx.restore();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText((val || 'OK').slice(0, 10), 128, 198);
  return new THREE.CanvasTexture(c);
}

function addCadEdges(mesh: THREE.Mesh, color = 0x0f172a, opacity = 0.55): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 26);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }),
  );
  mesh.add(line);
  return line;
}

function createTargetPointerGroup(): { group: THREE.Group; ring: THREE.Mesh; arrow: THREE.Mesh; dispose: () => void } {
  const group = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.3,
    roughness: 0.2,
    metalness: 0.35,
  });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 20), arrowMat);
  arrow.rotation.x = Math.PI; // points downward (-Y) toward the target button
  arrow.position.y = 0.24;
  group.add(arrow);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.2, 16), arrowMat);
  shaft.position.y = 0.44;
  group.add(shaft);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.21, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);

  return {
    group,
    ring,
    arrow,
    dispose: () => {
      arrow.geometry.dispose();
      shaft.geometry.dispose();
      ring.geometry.dispose();
      arrowMat.dispose();
      ringMat.dispose();
    },
  };
}

/**
 * High-Detail Engineering PBR 3D Machine & Procedure Studio:
 * - Articulated 3D safety-gloved hands demonstrating real procedures (e.g., picking up yellow oil boom,
 *   laying ring, tying rope knot tight, sealing sump drain; pulling fire extinguisher pin P.A.S.S.; LOTO; PPE)
 * - Dynamic 3D-to-2D projected engineering leader-line callout tags tracking live as you orbit/zoom
 * - Progressive 2-second CAD build animation before reveal
 * - Full fallback to generic dynamic parts for custom Gemini-synthesized assemblies
 */
export const MachineStudio3D: React.FC<Props> = ({
  schematic,
  dynamicScene,
  presetKeyOverride,
  reusedFromCache,
  highlightPartId,
  compact = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const sceneTitle = dynamicScene?.title || schematic?.name || 'Crusher Control Panel & LOTO — 3D Studio';
  const sceneSop = dynamicScene?.sop_reference || schematic?.sop_reference || 'VSI-LOTO-SOP-01';
  const hasDynamicParts = Boolean(dynamicScene && Array.isArray(dynamicScene.parts) && dynamicScene.parts.length >= 2);
  const presetKey = useMemo(
    () => presetKeyOverride ?? (hasDynamicParts ? null : detectPresetKey(sceneTitle, sceneSop)),
    [presetKeyOverride, hasDynamicParts, sceneTitle, sceneSop],
  );

  const [buildProgress, setBuildProgress] = useState(0);
  const [building, setBuilding] = useState(true);
  const [playing, setPlaying] = useState(true);
  // In compact mobile phone mode, keep 3D viewport 100% clear with ZERO overlapping floating text pills!
  const [showLabels, setShowLabels] = useState(!compact);
  const [activeStep, setActiveStep] = useState(0);
  const [selectedTagId, setSelectedTagId] = useState<string>('');
  const [projectedTags, setProjectedTags] = useState<ProjectedTag[]>([]);
  const [stepsList, setStepsList] = useState<Array<{ title: string; instruction: string }>>([]);

  // Refs shared with rAF loop without re-creating WebGL context
  const playingRef = useRef(playing);
  const activeStepRef = useRef(activeStep);
  const stepElapsedRef = useRef(0);
  const showLabelsRef = useRef(showLabels);
  const resetCamRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    activeStepRef.current = activeStep;
    stepElapsedRef.current = 0;
  }, [activeStep]);

  useEffect(() => {
    showLabelsRef.current = showLabels;
  }, [showLabels]);

  // 2.0-second progressive "Building Engineering 3D Model..." animation whenever scene changes
  useEffect(() => {
    setBuilding(true);
    setBuildProgress(6);
    setActiveStep(0);
    setSelectedTagId('');
    const start = performance.now();
    const duration = compact ? 450 : 1200;
    let raf = 0;
    const tick = (now: number) => {
      const pct = Math.min(100, Math.round(((now - start) / duration) * 100));
      setBuildProgress(pct);
      if (pct < 100) {
        raf = requestAnimationFrame(tick);
      } else {
        setTimeout(() => setBuilding(false), 180);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sceneTitle, presetKey]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || (compact ? 336 : 640);
    const height = compact ? 305 : 420;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1426');
    scene.fog = new THREE.FogExp2('#0c1426', 0.055);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio IBL environment map for photorealistic metallic brass, steel, clearcoat red & glossy oil reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.42;
    controls.maxPolarAngle = Math.PI * 0.49;

    // Pause gentle orbit while user drags
    const onControlStart = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener('start', onControlStart);

    // Rich Studio 3-Point + Hemisphere Lighting with Soft Shadows
    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(4.5, 7.2, 5.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimLight.position.set(-5.5, 4.0, -4.5);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight(0xfde68a, 0.75, 16);
    fillLight.position.set(2.5, 1.6, 3.8);
    scene.add(fillLight);

    // Subtle CAD floor reference grid
    const grid = new THREE.GridHelper(10, 20, 0x334155, 0x1e293b);
    grid.position.y = -1.12;
    scene.add(grid);

    let procedural: BuiltProceduralScene | null = null;
    const dynamicPartObjs: Record<string, THREE.Object3D> = {};
    const dynamicMeshes: Record<string, THREE.Mesh[]> = {};
    const dynamicDisposables: Array<{ dispose: () => void }> = [];
    let dynamicSteps: DynamicStep3D[] = [];
    let dynamicPointer: ReturnType<typeof createTargetPointerGroup> | null = null;
    const fallbackCallouts: Array<{ id: string; label: string; description: string; obj: THREE.Object3D; color: string; side: 'left' | 'right'; slot: number }> = [];

    if (presetKey) {
      procedural = buildProceduralScene(presetKey);
      scene.add(procedural.root);
      camera.position.set(...procedural.cameraPos);
      controls.target.set(...procedural.cameraTarget);
      controls.update();
      setStepsList(procedural.steps);

      resetCamRef.current = () => {
        if (!procedural) return;
        camera.position.set(...procedural.cameraPos);
        controls.target.set(...procedural.cameraTarget);
        controls.autoRotate = true;
        controls.update();
      };
    } else if (dynamicScene && dynamicScene.parts?.length > 0) {
      // Rich CAD-grade renderer for live Blueprint-to-3D Gemini-synthesized assemblies!
      const root = new THREE.Group();
      const camPos = dynamicScene.camera_pos || [2.8, 1.9, 3.3];
      const camTarget = dynamicScene.camera_target || [0, 0.1, 0];
      camera.position.set(camPos[0], camPos[1], camPos[2]);
      controls.target.set(camTarget[0], camTarget[1], camTarget[2]);
      controls.update();
      dynamicSteps = Array.isArray(dynamicScene.steps) ? dynamicScene.steps : [];
      setStepsList(dynamicSteps.map((s) => ({ title: s.title, instruction: s.instruction })));

      dynamicScene.parts.forEach((p, idx) => {
        const [a, b, c] = p.size || [0.3, 0.3, 0.3];
        const partGroup = new THREE.Group();
        partGroup.position.set(p.pos[0], p.pos[1], p.pos[2]);
        if (p.rot) partGroup.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
        const baseColor = new THREE.Color(p.color || '#64748b');
        const stdMat = new THREE.MeshStandardMaterial({
          color: baseColor,
          metalness: p.metalness ?? 0.58,
          roughness: p.roughness ?? 0.32,
          emissive: p.is_highlight ? baseColor : new THREE.Color(0x000000),
          emissiveIntensity: p.is_highlight ? 0.35 : 0,
        });
        dynamicDisposables.push(stdMat);
        const childMeshes: THREE.Mesh[] = [];

        if (p.shape === 'spoked_wheel') {
          const R = Math.max(0.08, a);
          const tubeR = Math.max(0.02, b || R * 0.14);
          const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(R, tubeR, 14, 32), stdMat);
          rimMesh.castShadow = true;
          partGroup.add(rimMesh);
          childMeshes.push(rimMesh);
          const hubMesh = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.24, R * 0.24, Math.max(0.06, c || tubeR * 2.2), 20), stdMat);
          hubMesh.rotation.x = Math.PI / 2;
          partGroup.add(hubMesh);
          childMeshes.push(hubMesh);
          for (let s = 0; s < 6; s++) {
            const spoke = new THREE.Mesh(new THREE.CylinderGeometry(tubeR * 0.5, tubeR * 0.5, R * 1.9, 8), stdMat);
            spoke.rotation.z = (s * Math.PI) / 3;
            partGroup.add(spoke);
          }
        } else if (p.shape === 'mesh_cage') {
          const [wx, wy, wz] = [Math.max(0.1, a), Math.max(0.1, b), Math.max(0.05, c)];
          const gridMat = new THREE.MeshStandardMaterial({
            color: baseColor,
            wireframe: true,
            transparent: true,
            opacity: 0.72,
          });
          dynamicDisposables.push(gridMat);
          const cageBox = new THREE.Mesh(new THREE.BoxGeometry(wx, wy, wz, Math.max(3, Math.round(wx * 8)), Math.max(3, Math.round(wy * 8)), 1), gridMat);
          partGroup.add(cageBox);
          // Frame rails
          const frameBox = new THREE.Mesh(new THREE.BoxGeometry(wx, wy, wz), stdMat);
          frameBox.visible = false;
          const border = new THREE.LineSegments(new THREE.EdgesGeometry(frameBox.geometry), new THREE.LineBasicMaterial({ color: baseColor }));
          partGroup.add(border);
          childMeshes.push(cageBox);
        } else if (p.shape === 'truss_beam') {
          const [wx, wy, wz] = [Math.max(0.12, a), Math.max(0.12, b), Math.max(0.2, c)];
          const railPositions = [
            [-wx * 0.45, wy * 0.45],
            [wx * 0.45, wy * 0.45],
            [-wx * 0.45, -wy * 0.45],
            [wx * 0.45, -wy * 0.45],
          ];
          railPositions.forEach(([rx, ry]) => {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, wz), stdMat);
            rail.position.set(rx, ry, 0);
            rail.castShadow = true;
            partGroup.add(rail);
            childMeshes.push(rail);
          });
          const rungs = Math.max(3, Math.round(wz / 0.25));
          for (let r = 0; r <= rungs; r++) {
            const zPos = -wz / 2 + (r / rungs) * wz;
            const cross = new THREE.Mesh(new THREE.BoxGeometry(wx, 0.025, 0.025), stdMat);
            cross.position.set(0, -wy * 0.45, zPos);
            partGroup.add(cross);
            const postL = new THREE.Mesh(new THREE.BoxGeometry(0.025, wy, 0.025), stdMat);
            postL.position.set(-wx * 0.45, 0, zPos);
            partGroup.add(postL);
            const postR = new THREE.Mesh(new THREE.BoxGeometry(0.025, wy, 0.025), stdMat);
            postR.position.set(wx * 0.45, 0, zPos);
            partGroup.add(postR);
          }
        } else if (p.shape === 'tube_path' && Array.isArray(p.points) && p.points.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(p.points.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)));
          const tubeMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, Math.max(0.015, a || 0.04), 12, false), stdMat);
          tubeMesh.castShadow = true;
          partGroup.add(tubeMesh);
          childMeshes.push(tubeMesh);
        } else if (p.shape === 'hmi_panel') {
          const tex = makeDynamicHmiTexture(p.screen_title || p.label, p.screen_lines || []);
          dynamicDisposables.push(tex);
          const bezel = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.15, a), Math.max(0.12, b), Math.max(0.03, c)), stdMat);
          addCadEdges(bezel);
          partGroup.add(bezel);
          const screen = new THREE.Mesh(
            new THREE.PlaneGeometry(Math.max(0.12, a * 0.86), Math.max(0.09, b * 0.8)),
            new THREE.MeshBasicMaterial({ map: tex }),
          );
          screen.position.z = Math.max(0.03, c) * 0.52;
          partGroup.add(screen);
          childMeshes.push(bezel);
        } else if (p.shape === 'dial_gauge') {
          const R = Math.max(0.05, a);
          const gTex = makeDynamicGaugeTexture(p.gauge_value || '56 bar');
          dynamicDisposables.push(gTex);
          const housing = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Math.max(0.03, b || 0.04), 24), stdMat);
          housing.rotation.x = Math.PI / 2;
          partGroup.add(housing);
          const dial = new THREE.Mesh(new THREE.CircleGeometry(R * 0.86, 24), new THREE.MeshBasicMaterial({ map: gTex }));
          dial.position.z = Math.max(0.03, b || 0.04) * 0.52;
          partGroup.add(dial);
          childMeshes.push(housing);
        } else if (p.shape === 'push_button') {
          const collarMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
          dynamicDisposables.push(collarMat);
          const collar = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.12, a * 2.3), Math.max(0.12, a * 2.3), 0.03), collarMat);
          addCadEdges(collar);
          partGroup.add(collar);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(0.04, a), Math.max(0.035, a * 0.85), Math.max(0.05, b || 0.06), 24), stdMat);
          cap.rotation.x = Math.PI / 2;
          cap.position.z = 0.035;
          partGroup.add(cap);
          childMeshes.push(cap);
        } else if (p.shape === 'rotary_switch') {
          const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.14, a), Math.max(0.18, b), Math.max(0.08, c)), stdMat);
          addCadEdges(boxMesh);
          partGroup.add(boxMesh);
          const handleMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 });
          dynamicDisposables.push(handleMat);
          const knob = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.04, a * 0.25), Math.max(0.1, b * 0.55), 0.06), handleMat);
          knob.position.z = Math.max(0.08, c) * 0.55;
          knob.rotation.z = 0.4;
          partGroup.add(knob);
          childMeshes.push(boxMesh);
        } else {
          let geom: THREE.BufferGeometry;
          if (p.shape === 'cylinder') geom = new THREE.CylinderGeometry(Math.max(0.02, a), Math.max(0.02, b), Math.max(0.04, c), 28);
          else if (p.shape === 'capsule') geom = new THREE.CapsuleGeometry(Math.max(0.02, a), Math.max(0.04, b), 8, 18);
          else if (p.shape === 'cone') geom = new THREE.ConeGeometry(Math.max(0.02, a), Math.max(0.04, b), 24);
          else if (p.shape === 'torus') geom = new THREE.TorusGeometry(Math.max(0.05, a), Math.max(0.015, b || 0.03), 14, 32);
          else geom = new THREE.BoxGeometry(Math.max(0.02, a), Math.max(0.02, b), Math.max(0.02, c));
          const mesh = new THREE.Mesh(geom, stdMat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          if (p.edges !== false && p.shape === 'box') addCadEdges(mesh);
          partGroup.add(mesh);
          childMeshes.push(mesh);
        }

        root.add(partGroup);
        dynamicPartObjs[p.id] = partGroup;
        dynamicMeshes[p.id] = childMeshes;

        if (idx < 8) {
          fallbackCallouts.push({
            id: p.id,
            label: p.label,
            description: p.instruction || p.label,
            obj: partGroup,
            color: p.color || '#38bdf8',
            side: idx % 2 === 0 ? 'left' : 'right',
            slot: Math.floor(idx / 2),
          });
        }
      });

      if (dynamicSteps.some((s) => s.target_part_id) || dynamicScene.parts.some((p) => p.is_highlight)) {
        dynamicPointer = createTargetPointerGroup();
        root.add(dynamicPointer.group);
      }
      scene.add(root);

      resetCamRef.current = () => {
        camera.position.set(camPos[0], camPos[1], camPos[2]);
        controls.target.set(camTarget[0], camTarget[1], camTarget[2]);
        controls.autoRotate = true;
        controls.update();
      };
    }

    const STEP_DURATION_SEC = 3.4;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let frameCount = 0;
    let rafId = 0;
    const tmpVec = new THREE.Vector3();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsedSec += dt;
      frameCount++;

      if (procedural) {
        if (playingRef.current) {
          stepElapsedRef.current += dt;
          if (stepElapsedRef.current >= STEP_DURATION_SEC) {
            stepElapsedRef.current = 0;
            const nextIdx = (activeStepRef.current + 1) % procedural.steps.length;
            activeStepRef.current = nextIdx;
            setActiveStep(nextIdx);
          }
        }
        const progress = playingRef.current
          ? Math.min(1, stepElapsedRef.current / STEP_DURATION_SEC)
          : 0.72;
        procedural.update(activeStepRef.current, progress, elapsedSec);
      } else if (dynamicPointer) {
        if (playingRef.current && dynamicSteps.length > 0) {
          stepElapsedRef.current += dt;
          if (stepElapsedRef.current >= STEP_DURATION_SEC) {
            stepElapsedRef.current = 0;
            const nextIdx = (activeStepRef.current + 1) % dynamicSteps.length;
            activeStepRef.current = nextIdx;
            setActiveStep(nextIdx);
          }
        }
        const curStep = dynamicSteps[activeStepRef.current];
        const targetId = curStep?.target_part_id || dynamicScene?.parts?.find((pt) => pt.is_highlight)?.id || '';
        const targetObj = dynamicPartObjs[targetId];
        if (targetObj) {
          dynamicPointer.group.visible = true;
          dynamicPointer.group.position.copy(targetObj.position).add(new THREE.Vector3(0, 0.25, 0));
          dynamicPointer.arrow.position.y = 0.24 + Math.sin(elapsedSec * 5.2) * 0.06;
          const ringScale = 0.9 + Math.abs(Math.sin(elapsedSec * 3.8)) * 0.45;
          dynamicPointer.ring.scale.set(ringScale, ringScale, 1);
          Object.entries(dynamicMeshes).forEach(([id, meshes]) => {
            meshes.forEach((m) => {
              const std = m.material as THREE.MeshStandardMaterial;
              if (std && 'emissiveIntensity' in std) {
                std.emissiveIntensity = id === targetId ? 0.55 + Math.abs(Math.sin(elapsedSec * 5)) * 0.65 : 0;
              }
            });
          });
        } else {
          dynamicPointer.group.visible = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Update projected 3D -> 2D callout leader lines at ~30fps to stay butter-smooth
      if (showLabelsRef.current && frameCount % 2 === 0) {
        const w = renderer.domElement.clientWidth || width;
        const h = renderer.domElement.clientHeight || height;
        const marginX = compact ? 8 : 14;
        const topStart = compact ? 38 : 48;
        const slotGap = compact ? 42 : 52;

        const nextTags: ProjectedTag[] = [];
        if (procedural) {
          procedural.callouts.forEach((c) => {
            c.anchorObject.getWorldPosition(tmpVec);
            if (c.localOffset) tmpVec.add(c.localOffset);
            tmpVec.project(camera);
            const visible = tmpVec.z < 1.0 && tmpVec.z > -1.0;
            const ax = (tmpVec.x * 0.5 + 0.5) * w;
            const ay = (-tmpVec.y * 0.5 + 0.5) * h;
            const lx = c.side === 'left' ? marginX : w - marginX;
            const ly = Math.min(h - 24, topStart + c.slotIndex * slotGap);
            nextTags.push({
              id: c.id,
              label: c.label,
              description: c.description,
              color: c.color,
              ax,
              ay,
              lx,
              ly,
              side: c.side,
              visible,
            });
          });
        } else {
          fallbackCallouts.forEach((c) => {
            c.obj.getWorldPosition(tmpVec);
            tmpVec.project(camera);
            const visible = tmpVec.z < 1.0 && tmpVec.z > -1.0;
            const ax = (tmpVec.x * 0.5 + 0.5) * w;
            const ay = (-tmpVec.y * 0.5 + 0.5) * h;
            const lx = c.side === 'left' ? marginX : w - marginX;
            const ly = Math.min(h - 24, topStart + c.slot * slotGap);
            nextTags.push({
              id: c.id,
              label: c.label,
              description: c.description,
              color: c.color,
              ax,
              ay,
              lx,
              ly,
              side: c.side,
              visible,
            });
          });
        }
        setProjectedTags(nextTags);
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      procedural?.dispose();
      dynamicPointer?.dispose();
      dynamicDisposables.forEach((d) => d.dispose());
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [presetKey, dynamicScene, schematic, highlightPartId, compact]);

  const activeStepObj = stepsList[activeStep];
  const selectedTag = projectedTags.find((t) => t.id === selectedTagId) || projectedTags[0];
  const stageIdx = Math.min(BUILD_STAGES.length - 1, Math.floor((buildProgress / 100) * BUILD_STAGES.length));

  return (
    <div className="bg-[#0b1220] rounded-2xl overflow-hidden border border-[#1e293b] shadow-xl text-white">
      {/* Top Studio Header */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-white/10 bg-[#0f172a]">
        <div className="min-w-0">
          <div className="text-xs font-extrabold truncate text-white">{sceneTitle}</div>
          <div className="text-[10px] text-[#94a3b8] truncate">
            {sceneSop} • PBR 3D • Articulated Hands &amp; Leader-Line Tags
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {stepsList.length > 0 && (
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                playing ? 'bg-[#00A651] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
              title={playing ? 'Pause 3D Hands Animation' : 'Play 3D Hands Animation'}
            >
              {playing ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
              {playing ? 'Live' : 'Play'}
            </button>
          )}
          <button
            onClick={() => setShowLabels((v) => !v)}
            className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
              showLabels ? 'bg-[#00529B] text-white' : 'bg-white/10 text-slate-300'
            }`}
            title="Toggle 3D Engineering Callout Tags"
          >
            {showLabels ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5" />}
            Tags
          </button>
          <button
            onClick={() => resetCamRef.current?.()}
            className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
            title="Reset 3D Camera View"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 3D WebGL Canvas + Dynamic Projected SVG Leader-Line Callout Overlay + Progressive Build Overlay */}
      <div className={`relative w-full overflow-hidden ${compact ? 'h-[305px]' : 'h-[420px]'}`}>
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Dynamic Engineering Callout Leader Lines & Clickable Object Tags */}
        {!building && showLabels && projectedTags.length > 0 && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <svg ref={svgRef} className="w-full h-full absolute inset-0">
              {projectedTags.map((t) => {
                if (!t.visible) return null;
                const isSel = selectedTagId === t.id;
                const elbowX = t.side === 'left' ? t.lx + (compact ? 98 : 138) : t.lx - (compact ? 98 : 138);
                return (
                  <g key={t.id}>
                    {/* Leader line: 3D Object Pin -> Elbow -> Tag Edge */}
                    <polyline
                      points={`${t.ax},${t.ay} ${elbowX},${t.ly} ${t.lx},${t.ly}`}
                      fill="none"
                      stroke={isSel ? '#ffffff' : t.color}
                      strokeWidth={isSel ? 2.2 : 1.4}
                      strokeOpacity={isSel ? 0.95 : 0.78}
                      strokeDasharray={isSel ? undefined : '3 2'}
                    />
                    {/* Glowing 3D Surface Anchor Ring */}
                    <circle cx={t.ax} cy={t.ay} r={isSel ? 5.5 : 4} fill={t.color} stroke="#0f172a" strokeWidth="1.5" />
                    <circle cx={t.ax} cy={t.ay} r={isSel ? 9 : 6.5} fill="none" stroke={t.color} strokeWidth="1" strokeOpacity="0.55" />
                  </g>
                );
              })}
            </svg>

            {/* Clickable Floating Object Name Pills */}
            {projectedTags.map((t) => {
              if (!t.visible) return null;
              const isSel = selectedTagId === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSelectedTagId(t.id)}
                  style={{
                    top: `${t.ly}px`,
                    left: t.side === 'left' ? `${t.lx}px` : undefined,
                    right: t.side === 'right' ? `${compact ? 8 : 14}px` : undefined,
                    transform: 'translateY(-50%)',
                    borderColor: isSel ? '#ffffff' : `${t.color}99`,
                  }}
                  className={`pointer-events-auto absolute px-2 py-0.5 rounded-md border backdrop-blur-md text-left transition cursor-pointer shadow-lg ${
                    compact ? 'max-w-[116px] text-[9px]' : 'max-w-[162px] text-[10.5px]'
                  } font-extrabold leading-tight truncate ${
                    isSel ? 'bg-[#00529B] text-white scale-105' : 'bg-[#0f172a]/90 text-slate-100 hover:bg-[#1e293b]'
                  }`}
                  title={`${t.label}: ${t.description}`}
                >
                  <span
                    className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle"
                    style={{ backgroundColor: t.color }}
                  />
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Progressive "Building High-Detail 3D Model..." Animation */}
        {building && (
          <div className="absolute inset-0 z-30 bg-[#0b1220]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-3.5">
            <div className="relative w-14 h-14 flex items-center justify-center">
              <div className="absolute inset-0 rounded-2xl border-2 border-[#38bdf8]/40 animate-spin" />
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#00529B] to-[#00A651] flex items-center justify-center shadow-lg">
                <Sparkles className="w-5 h-5 text-white animate-pulse" />
              </div>
            </div>
            <div>
              <div className="text-xs font-extrabold tracking-wide text-white">
                Building Engineering 3D Model &amp; Hand Animation ({buildProgress}%)
              </div>
              <div className="text-[11px] text-[#7dd3fc] mt-1 font-medium">{BUILD_STAGES[stageIdx]}</div>
            </div>
            <div className="w-64 max-w-full h-2 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#38bdf8] via-[#00A651] to-[#facc15] transition-all duration-150"
                style={{ width: `${buildProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Interactive Step-by-Step 3D Hands Procedure Scrubber */}
      {stepsList.length > 0 && (
        <div className="px-3.5 py-2.5 bg-[#0f172a] border-t border-white/10 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {stepsList.map((st, idx) => (
              <button
                key={st.title}
                onClick={() => {
                  setActiveStep(idx);
                  stepElapsedRef.current = 0;
                }}
                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold transition cursor-pointer ${
                  activeStep === idx
                    ? 'bg-[#00A651] text-white shadow-sm'
                    : 'bg-white/10 text-[#cbd5e1] hover:bg-white/20'
                }`}
              >
                {st.title}
              </button>
            ))}
          </div>
          {activeStepObj && (
            <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-[11px] text-[#e2e8f0] leading-snug">
              <span className="font-extrabold text-[#5eead4]">{activeStepObj.title}:</span> {activeStepObj.instruction}
            </div>
          )}
        </div>
      )}

      {/* Selected Object Tag Explanation Bar */}
      {selectedTag && (
        <div className="px-3.5 py-2 bg-[#090f1d] border-t border-white/10 flex items-start justify-between gap-2 text-[11px]">
          <div className="text-[#cbd5e1] leading-snug">
            <span className="font-extrabold" style={{ color: selectedTag.color }}>
              ● {selectedTag.label}:
            </span>{' '}
            {selectedTag.description}
          </div>
          {reusedFromCache && (
            <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#1e3a8a] text-[#93c5fd] shrink-0">
              PBR 3D
            </span>
          )}
        </div>
      )}
      {dynamicScene?.grounding_sources && dynamicScene.grounding_sources.length > 0 && (
        <div className="px-3.5 py-2 bg-[#0b1326] border-t border-white/10 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="font-extrabold text-[#7dd3fc]">Grounded Sources:</span>
          {dynamicScene.grounding_sources.slice(0, 4).map((gs, gi) =>
            gs.url ? (
              <a
                key={gi}
                href={gs.url}
                target="_blank"
                rel="noreferrer"
                className="px-2 py-0.5 rounded-full bg-white/10 text-[#93c5fd] hover:text-white underline truncate max-w-[180px]"
              >
                {gs.title || gs.url}
              </a>
            ) : (
              <span key={gi} className="px-2 py-0.5 rounded-full bg-white/10 text-[#cbd5e1] truncate max-w-[180px]">
                {gs.title}
              </span>
            ),
          )}
        </div>
      )}
    </div>
  );
};
