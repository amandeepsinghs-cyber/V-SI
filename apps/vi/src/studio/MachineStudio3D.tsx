import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Schematic3D } from '../types/saathi';

export interface DynamicPart3D {
  id: string;
  label: string;
  shape: 'box' | 'cylinder' | 'capsule' | 'cone' | 'torus';
  pos: [number, number, number];
  rot?: [number, number, number];
  size: [number, number, number];
  color: string;
  metalness?: number;
  roughness?: number;
  is_highlight?: boolean;
  instruction?: string;
}

export interface DynamicScene3D {
  title: string;
  subtitle?: string;
  sop_reference?: string;
  camera_pos?: [number, number, number];
  generated_by?: string;
  parts: DynamicPart3D[];
}

interface Props {
  schematic?: Schematic3D | null;
  dynamicScene?: DynamicScene3D | null;
  reusedFromCache?: boolean;
  highlightPartId?: string;
  compact?: boolean;
  onSelectPart?: (part: any) => void;
}

/**
 * Universal PBR Three.js 3D Industrial Machine Studio:
 * - Renders ANY real-time Gemini-synthesized multi-part 3D mechanical assembly (`dynamicScene`)
 *   such as Atlas Copco TEX 280PE Jackhammer, STIHL MS 382 Chainsaw, or any field equipment.
 * - Falls back cleanly to `schematic` (Crusher Panel 04) when inspecting the default demo panel.
 */
export const MachineStudio3D: React.FC<Props> = ({
  schematic,
  dynamicScene,
  reusedFromCache,
  highlightPartId,
  compact = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedPart, setSelectedPart] = useState<string>('');

  const activeHighlight = selectedPart || highlightPartId || '';

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 360;
    const height = compact ? 250 : 340;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f1f5f9');

    const camPos = dynamicScene?.camera_pos || [2.8, 1.8, 3.2];
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(camPos[0], camPos[1], camPos[2]);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.9;

    // 3-Point Studio Industrial Lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.75));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.9);
    rimLight.position.set(-5, 3, -4);
    scene.add(rimLight);
    const warmFill = new THREE.PointLight(0xfbbf24, 0.7, 12);
    warmFill.position.set(2, -1, 3);
    scene.add(warmFill);

    // Subtle Studio Floor Grid
    const grid = new THREE.GridHelper(9, 18, 0x94a3b8, 0xcbd5e1);
    grid.position.y = -1.35;
    scene.add(grid);

    const pulseMeshes: THREE.Mesh[] = [];

    if (dynamicScene && dynamicScene.parts?.length > 0) {
      // ===== REAL-TIME DYNAMIC PROCEDURAL 3D ASSEMBLY =====
      const root = new THREE.Group();
      dynamicScene.parts.forEach((p) => {
        const [a, b, c] = p.size || [0.3, 0.3, 0.3];
        let geom: THREE.BufferGeometry;
        if (p.shape === 'cylinder') {
          geom = new THREE.CylinderGeometry(Math.max(0.02, a), Math.max(0.02, b), Math.max(0.04, c), 24);
        } else if (p.shape === 'capsule') {
          geom = new THREE.CapsuleGeometry(Math.max(0.02, a), Math.max(0.04, b), 8, 16);
        } else if (p.shape === 'cone') {
          geom = new THREE.ConeGeometry(Math.max(0.02, a), Math.max(0.04, b), 20);
        } else if (p.shape === 'torus') {
          geom = new THREE.TorusGeometry(Math.max(0.05, a), Math.max(0.015, b || 0.03), 12, 28);
        } else {
          geom = new THREE.BoxGeometry(Math.max(0.02, a), Math.max(0.02, b), Math.max(0.02, c));
        }

        const isGlow = activeHighlight ? p.id === activeHighlight : Boolean(p.is_highlight);
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(p.color || '#64748b'),
          metalness: p.metalness ?? 0.55,
          roughness: p.roughness ?? 0.35,
          emissive: isGlow ? new THREE.Color(p.color || '#facc15') : new THREE.Color('#000000'),
          emissiveIntensity: isGlow ? 0.55 : 0.0,
        });

        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
        if (p.rot) mesh.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
        root.add(mesh);
        if (isGlow) pulseMeshes.push(mesh);
      });
      scene.add(root);
    } else {
      // ===== DEFAULT CRUSHER CONTROL CABINET FALLBACK =====
      const steelDark = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.32 });
      const steelLight = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 0.52), steelDark);
      scene.add(body);
      const hmi = new THREE.Mesh(
        new THREE.PlaneGeometry(0.68, 0.38),
        new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.65 }),
      );
      hmi.position.set(-0.45, 0.38, 0.27);
      scene.add(hmi);
      const lever = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 0.42, 16),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.4, roughness: 0.35, emissive: 0xca8a04, emissiveIntensity: 0.4 }),
      );
      lever.position.set(0.55, 0.25, 0.34);
      lever.rotation.z = -0.35;
      scene.add(lever);
      pulseMeshes.push(lever);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 20), steelLight);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, -0.95, 0);
      scene.add(pipe);
    }

    let raf = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      pulseMeshes.forEach((m) => {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.4 + Math.sin(t * 4.5) * 0.35;
      });
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      controls.dispose();
      renderer.dispose();
    };
  }, [dynamicScene, schematic, activeHighlight, compact]);

  const partsList = dynamicScene?.parts || schematic?.parts || [];
  const activePartObj = partsList.find((p) => p.id === activeHighlight) || partsList.find((p: any) => p.is_highlight) || partsList[0];

  return (
    <div className="bg-white border border-[#e2e8f0] rounded-3xl overflow-hidden shadow-sm text-[#0f172a]">
      <div className="px-3.5 py-2.5 border-b border-[#e2e8f0] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-[#0f172a] truncate">
            {dynamicScene?.title || schematic?.name || 'Interactive 3D Machine Studio'}
          </div>
          <div className="text-[9.5px] text-[#64748b] truncate">
            {dynamicScene ? 'AI-generated 3D view, not an engineering drawing' : 'Block view from the asset register'} · drag to turn, pinch to zoom
          </div>
        </div>
        {dynamicScene && (
          <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8] shrink-0">
            {reusedFromCache ? 'AI-generated (reused)' : 'AI-generated'}
          </span>
        )}
      </div>

      <div ref={mountRef} className="w-full" style={{ height: compact ? 250 : 340 }} />

      {/* Interactive Part Selector Pills & Live Safety Instruction */}
      {partsList.length > 0 && (
        <div className="p-3 bg-[#f8fafc] border-t border-[#e2e8f0] space-y-2">
          <div className="flex flex-wrap gap-1">
            {partsList.slice(0, 8).map((p: any) => {
              const active = p.id === activePartObj?.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPart(p.id)}
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold transition cursor-pointer ${
                    active ? 'bg-[#005298] text-white' : 'bg-white border border-[#e2e8f0] text-[#334155] hover:border-[#005298]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          {activePartObj?.instruction && (
            <div className="text-[10.5px] text-[#334155] leading-snug bg-white border border-[#e2e8f0] rounded-xl px-2.5 py-1.5">
              <strong className="text-[#005298]">{activePartObj.label}:</strong> {activePartObj.instruction}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
