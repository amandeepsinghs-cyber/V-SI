import * as THREE from 'three';

export type ScenePresetKey =
  | 'ppe_safety_gear'
  | 'caustic_acid_spill'
  | 'molten_metal_spill'
  | 'pit_ramp_flooding'
  | 'oil_spill'
  | 'fire_extinguisher'
  | 'miner_cap_lamp'
  | 'gas_leak'
  | 'loto_panel'
  | 'working_at_height'
  | 'jaw_crusher'
  | 'overhead_jib_crane'
  | 'hydraulic_torque_wrench'
  | 'jackhammer';

export interface CalloutAnchor {
  id: string;
  label: string;
  description: string;
  anchorObject: THREE.Object3D;
  localOffset?: THREE.Vector3;
  side: 'left' | 'right';
  slotIndex: number;
  color: string;
}

export interface ProcedureStepInfo {
  title: string;
  instruction: string;
}

export interface BuiltProceduralScene {
  presetKey: ScenePresetKey;
  root: THREE.Group;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  callouts: CalloutAnchor[];
  steps: ProcedureStepInfo[];
  update: (stepIndex: number, stepProgress: number, elapsedSec: number) => void;
  dispose: () => void;
}

export function detectPresetKey(title: string, sopRef?: string): ScenePresetKey | null {
  const s = `${title || ''} ${sopRef || ''}`.toLowerCase();
  if (s.includes('caustic') || s.includes('acid') || s.includes('chem-sop') || s.includes('chemical spill') || s.includes('alkali')) return 'caustic_acid_spill';
  if (s.includes('molten') || s.includes('crucible') || s.includes('ladle') || s.includes('casthouse') || s.includes('furnace') || s.includes('molten-sop')) return 'molten_metal_spill';
  if (s.includes('flood') || s.includes('dewater') || s.includes('ramp') || s.includes('inflow') || s.includes('flood-sop') || s.includes('slope')) return 'pit_ramp_flooding';
  if (s.includes('ppe-sop') || s.includes('safety gear') || s.includes('hard hat') || s.includes('chinstrap') || s.includes('donning') || s.includes('ppe')) return 'ppe_safety_gear';
  if (s.includes('oil') || s.includes('boom') || s.includes('spill') || s.includes('hse-014')) return 'oil_spill';
  if (s.includes('fire') || s.includes('extinguisher') || s.includes('pass') || s.includes('fire-sop') || s.includes('fire-01')) return 'fire_extinguisher';
  if (s.includes('gas') || s.includes('h2s') || s.includes('so2') || s.includes('respirator') || s.includes('gas-sop')) return 'gas_leak';
  if (s.includes('height') || s.includes('harness') || s.includes('lanyard') || s.includes('guardrail') || s.includes('wah-sop')) return 'working_at_height';
  if (s.includes('lamp') || s.includes('helmet') || s.includes('4-gas') || s.includes('ug-08')) return 'miner_cap_lamp';
  if (s.includes('crane') || s.includes('hoist') || s.includes('pendant') || s.includes('jc-02') || s.includes('crane-sop')) return 'overhead_jib_crane';
  if (s.includes('torque') || s.includes('wrench') || s.includes('tw-85') || s.includes('flange bolt') || s.includes('torque-sop')) return 'hydraulic_torque_wrench';
  if (s.includes('jaw') || s.includes('crush-sop') || s.includes('cr-04') || s.includes('primary crusher')) return 'jaw_crusher';
  if (s.includes('loto') || s.includes('crusher') || s.includes('interlock') || s.includes('padlock') || s.includes('hasp') || s.includes('loto-sop') || s.includes('loto-01')) return 'loto_panel';
  if (s.includes('jackhammer') || s.includes('tex 280') || s.includes('brk-280')) return 'jackhammer';
  return null;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeInOut(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Adds razor-sharp dark CAD blueprint crease lines to any industrial mesh. */
function addCadLineEdges(mesh: THREE.Mesh, color = 0x0f172a, opacity = 0.65): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 26);
  const seg = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }),
  );
  mesh.add(seg);
  return seg;
}

/** Glowing 3D Step Pointer Arrow + Pulsing Halo Ring pointing right at active controls/buttons. */
function createStepPointer(accent = 0x38bdf8): {
  group: THREE.Group;
  aimAt: (target: THREE.Vector3, elapsedSec: number, dir?: 'top' | 'front' | 'left' | 'right') => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const arrowGroup = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.45,
    roughness: 0.2,
    metalness: 0.35,
  });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.2, 20), arrowMat);
  cone.rotation.x = Math.PI; // points straight -Y onto target
  cone.position.y = 0.14;
  arrowGroup.add(cone);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.18, 16), arrowMat);
  shaft.position.y = 0.32;
  arrowGroup.add(shaft);
  group.add(arrowGroup);

  const ringMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.14, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);

  const aimAt = (target: THREE.Vector3, elapsedSec: number, dir: 'top' | 'front' | 'left' | 'right' = 'top') => {
    group.position.copy(target);
    const bob = Math.sin(elapsedSec * 5.2) * 0.045;
    if (dir === 'front') {
      arrowGroup.rotation.set(Math.PI / 2, 0, 0);
      arrowGroup.position.set(0, 0, bob);
      ring.rotation.set(0, 0, 0);
      ring.position.set(0, 0, 0.02);
    } else if (dir === 'left') {
      arrowGroup.rotation.set(0, 0, -Math.PI / 2);
      arrowGroup.position.set(-bob, 0, 0);
      ring.rotation.set(0, Math.PI / 2, 0);
      ring.position.set(-0.02, 0, 0);
    } else if (dir === 'right') {
      arrowGroup.rotation.set(0, 0, Math.PI / 2);
      arrowGroup.position.set(bob, 0, 0);
      ring.rotation.set(0, Math.PI / 2, 0);
      ring.position.set(0.02, 0, 0);
    } else {
      arrowGroup.rotation.set(0, 0, 0);
      arrowGroup.position.set(0, bob, 0);
      ring.rotation.set(-Math.PI / 2, 0, 0);
      ring.position.set(0, 0.02, 0);
    }
    const sc = 0.9 + Math.abs(Math.sin(elapsedSec * 3.8)) * 0.4;
    ring.scale.set(sc, sc, 1);
  };

  return {
    group,
    aimAt,
    dispose: () => {
      cone.geometry.dispose();
      shaft.geometry.dispose();
      ring.geometry.dispose();
      arrowMat.dispose();
      ringMat.dispose();
    },
  };
}

function createSpokedFlywheel(radius: number, thickness: number, rimMat: THREE.Material, hubMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness * 0.42, 16, 36), rimMat);
  rim.castShadow = true;
  addCadLineEdges(rim, 0x0f172a, 0.45);
  g.add(rim);

  const innerWeb = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.92, radius * 0.92, thickness * 0.25, 32), hubMat);
  innerWeb.rotation.x = Math.PI / 2;
  g.add(innerWeb);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, thickness * 1.15, 22), hubMat);
  hub.rotation.x = Math.PI / 2;
  addCadLineEdges(hub);
  g.add(hub);

  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(thickness * 0.35, radius * 1.78, thickness * 0.48), rimMat);
    spoke.rotation.z = (i * Math.PI) / 3;
    g.add(spoke);
  }
  return g;
}

function createWireMeshGuardPanel(width: number, height: number, railMat: THREE.Material, wireColor = 0xfacc15): THREE.Group {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(width, 0.045, 0.045), railMat);
  top.position.y = height / 2;
  addCadLineEdges(top);
  g.add(top);

  const bot = new THREE.Mesh(new THREE.BoxGeometry(width, 0.045, 0.045), railMat);
  bot.position.y = -height / 2;
  addCadLineEdges(bot);
  g.add(bot);

  [-width / 2, 0, width / 2].forEach((px) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, height + 0.08, 0.05), railMat);
    post.position.set(px, 0, 0);
    addCadLineEdges(post);
    g.add(post);
  });

  const gridMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.05, height - 0.05, Math.max(6, Math.round(width * 8)), Math.max(5, Math.round(height * 8))),
    new THREE.MeshBasicMaterial({ color: wireColor, wireframe: true, transparent: true, opacity: 0.45 }),
  );
  g.add(gridMesh);
  return g;
}

// ===== PROCEDURAL CANVAS PBR TEXTURES (ZERO EXTERNAL NETWORK ASSETS NEEDED!) =====

function createConcreteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle industrial concrete grain & expansion joints
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const g = 60 + Math.floor(Math.random() * 36);
    ctx.fillStyle = `rgba(${g},${g + 5},${g + 12},0.32)`;
    ctx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  ctx.strokeStyle = 'rgba(15,23,42,0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 508, 508);
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.stroke();
  // Safety yellow hazard stripe edge
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillStyle = '#0f172a';
  for (let x = -20; x < 540; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 18, 0);
    ctx.lineTo(x + 6, 16);
    ctx.lineTo(x - 12, 16);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBraidedBoomTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 256, 256);
  // Diagonal woven polypropylene mesh sleeve pattern
  ctx.strokeStyle = 'rgba(161, 98, 7, 0.45)';
  ctx.lineWidth = 4;
  for (let i = -256; i < 512; i += 18) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 256, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
  }
  // Subtle highlight ribs
  ctx.strokeStyle = 'rgba(254, 249, 195, 0.42)';
  ctx.lineWidth = 2;
  for (let y = 8; y < 256; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpillBinLabelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(16, 42, 224, 150);
  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OIL SPILL', 128, 96);
  ctx.fillText('KIT 240L', 128, 138);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('VEDANTA HSE-014', 128, 174);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPressureGaugeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  // Red undercharge arc
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(128, 128, 86, Math.PI * 0.85, Math.PI * 1.32);
  ctx.stroke();
  // Green safe operating arc
  ctx.strokeStyle = '#16a34a';
  ctx.beginPath();
  ctx.arc(128, 128, 86, Math.PI * 1.32, Math.PI * 1.68);
  ctx.stroke();
  // Red overcharge arc
  ctx.strokeStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(128, 128, 86, Math.PI * 1.68, Math.PI * 2.15);
  ctx.stroke();
  // Needle pointing cleanly into green zone
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128, 42);
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(128, 128, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OK • 15 BAR', 128, 198);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGasDetectorScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 244, 180);
  ctx.fillStyle = '#a7f3d0';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('O2  20.9%', 22, 54);
  ctx.fillText('CO   0ppm', 22, 92);
  ctx.fillText('H2S  0ppm', 22, 130);
  ctx.fillStyle = '#4ade80';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('LEL  0% OK', 22, 166);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHmiScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0c192c';
  ctx.fillRect(0, 0, 320, 192);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 320, 36);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('CRUSHER-PANEL-04 SCADA', 16, 24);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('MOTOR: 0.0 kW', 18, 84);
  ctx.fillText('HYD:   0.0 BAR', 18, 120);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(16, 140, 288, 36);
  ctx.fillStyle = '#052e16';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('LOTO ZERO-ENERGY READY', 36, 164);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ===== ARTICULATED 3D SAFETY-GLOVED WORKER HAND RIG =====
interface GlovedHandRig {
  group: THREE.Group;
  fingers: THREE.Group[];
  thumb: THREE.Group;
  setGrip: (amount: number) => void; // 0 = open hand, 1 = gripping/pinching
}

function createGlovedHand(side: 'left' | 'right'): GlovedHandRig {
  const s = side === 'left' ? -1 : 1;
  const group = new THREE.Group();

  // Industrial blue/slate Kevlar-nitrile safety glove materials + hi-vis cuff
  const gloveBackMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.08, roughness: 0.58 });
  const glovePalmMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.12, roughness: 0.72 });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.05, roughness: 0.65 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xca8a04, emissiveIntensity: 0.25, roughness: 0.35 });

  // Forearm sleeve / safety cuff
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.28, 16), cuffMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, 0.01, -0.24);
  cuff.castShadow = true;
  group.add(cuff);

  const reflector = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.114, 0.045, 16), stripeMat);
  reflector.rotation.x = Math.PI / 2;
  reflector.position.set(0, 0.01, -0.15);
  group.add(reflector);

  // Sculpted palm (two-tone: royal blue knuckle guard + dark nitrile grip palm)
  const palmBack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.24), gloveBackMat);
  palmBack.position.set(0, 0.025, 0);
  palmBack.castShadow = true;
  group.add(palmBack);

  const palmGrip = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.045, 0.23), glovePalmMat);
  palmGrip.position.set(0, -0.02, 0.005);
  palmGrip.castShadow = true;
  group.add(palmGrip);

  // 4 Articulated jointed fingers
  const fingers: THREE.Group[] = [];
  const fingerSpecs = [
    { x: -0.082 * s, len: 0.155, r: 0.024 },
    { x: -0.028 * s, len: 0.175, r: 0.025 },
    { x: 0.028 * s, len: 0.165, r: 0.024 },
    { x: 0.082 * s, len: 0.135, r: 0.021 },
  ];
  fingerSpecs.forEach((f) => {
    const fg = new THREE.Group();
    fg.position.set(f.x, 0.0, 0.115);

    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(f.r, f.len * 0.45, 6, 10), gloveBackMat);
    prox.rotation.x = Math.PI / 2;
    prox.position.set(0, 0, f.len * 0.28);
    prox.castShadow = true;
    fg.add(prox);

    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * 0.9, f.len * 0.42, 6, 10), glovePalmMat);
    dist.rotation.x = Math.PI / 2 + 0.35;
    dist.position.set(0, -0.024, f.len * 0.72);
    dist.castShadow = true;
    fg.add(dist);

    group.add(fg);
    fingers.push(fg);
  });

  // Opposable articulated thumb
  const thumb = new THREE.Group();
  thumb.position.set(-0.125 * s, -0.01, 0.02);
  thumb.rotation.y = -0.55 * s;
  const thumbMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.027, 0.11, 6, 10), glovePalmMat);
  thumbMesh.rotation.x = Math.PI / 2;
  thumbMesh.position.set(0, -0.015, 0.075);
  thumbMesh.castShadow = true;
  thumb.add(thumbMesh);
  group.add(thumb);

  const setGrip = (amount: number) => {
    const g = clamp01(amount);
    fingers.forEach((fg, idx) => {
      fg.rotation.x = lerp(0.15, 1.15 + idx * 0.04, g);
    });
    thumb.rotation.x = lerp(0.1, 0.75, g);
    thumb.rotation.z = lerp(0.0, 0.38 * s, g);
  };
  setGrip(0.3);

  return { group, fingers, thumb, setGrip };
}

// ===== SCENE 1: OIL SPILL CONTAINMENT — YELLOW ABSORBENT BOOM & ROPE TIE-UP =====
function buildOilSpillScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const concreteTex = createConcreteTexture();
  const boomTex = createBraidedBoomTexture();
  const binTex = createSpillBinLabelTexture();
  disposables.push(concreteTex, boomTex, binTex);

  // Industrial Concrete Plant Floor
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.16, 4.4),
    new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.85, metalness: 0.08 }),
  );
  floor.position.set(0, -0.58, 0);
  floor.receiveShadow = true;
  root.add(floor);

  // Realistic Glossy Dark Hydraulic Oil Slick (Iridescent Organic Pool)
  const slickGroup = new THREE.Group();
  slickGroup.position.set(-0.22, -0.492, 0.15);
  const oilMat = new THREE.MeshPhysicalMaterial({
    color: 0x090d16,
    roughness: 0.06,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 1.0,
  });
  const mainPool = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.014, 48), oilMat);
  mainPool.scale.set(1.12, 1, 0.86);
  slickGroup.add(mainPool);
  const lobe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.48, 0.013, 32), oilMat);
  lobe1.position.set(0.55, 0, 0.25);
  slickGroup.add(lobe1);
  const lobe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.013, 32), oilMat);
  lobe2.position.set(-0.52, 0, -0.35);
  slickGroup.add(lobe2);
  root.add(slickGroup);

  // Grated Cast-Iron Dewatering Sump Drain + Protective Red Neoprene Drain Seal Mat
  const sumpGroup = new THREE.Group();
  sumpGroup.position.set(1.25, -0.495, 0.85);
  const sumpFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.03, 0.76),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.38 }),
  );
  sumpGroup.add(sumpFrame);
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.036, 0.035),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.3 }),
    );
    bar.position.set(0, 0.005, i * 0.095);
    sumpGroup.add(bar);
  }
  root.add(sumpGroup);

  const drainMat = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.025, 0.84),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65, metalness: 0.05 }),
  );
  drainMat.position.set(1.65, -0.44, -0.55); // Starts near kit, animates onto sump in Step 4!
  drainMat.castShadow = true;
  root.add(drainMat);

  // Wheeled 240L Yellow Spill Kit Bin (with hinged lid, wheels & stenciled label)
  const kitGroup = new THREE.Group();
  kitGroup.position.set(1.85, -0.02, -0.95);
  const binBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.78, 0.96, 0.72),
    new THREE.MeshStandardMaterial({ map: binTex, roughness: 0.42, metalness: 0.1 }),
  );
  binBody.castShadow = true;
  kitGroup.add(binBody);
  const binLid = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.09, 0.78),
    new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.45, metalness: 0.1 }),
  );
  binLid.position.set(0, 0.52, -0.02);
  binLid.rotation.x = -0.35; // Lid propped open during emergency!
  kitGroup.add(binLid);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  [-0.32, 0.32].forEach((wx) => {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 18), wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, -0.42, -0.34);
    kitGroup.add(wheel);
  });
  root.add(kitGroup);

  // Upstream Industrial Hydraulic Pipe + Flanges + Red Wheel Shutoff Valve
  const pipeGroup = new THREE.Group();
  pipeGroup.position.set(-0.35, -0.18, -1.45);
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.25 });
  const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 2.8, 24), pipeMat);
  mainPipe.rotation.z = Math.PI / 2;
  mainPipe.castShadow = true;
  pipeGroup.add(mainPipe);
  [-0.85, 0.85].forEach((fx) => {
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.06, 20), pipeMat);
    flange.rotation.z = Math.PI / 2;
    flange.position.set(fx, 0, 0);
    pipeGroup.add(flange);
  });
  const valveStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.28, 14),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.2 }),
  );
  valveStem.position.set(0, 0.17, 0);
  pipeGroup.add(valveStem);

  const valveWheel = new THREE.Group();
  valveWheel.position.set(0, 0.31, 0);
  const wheelMatRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.45, roughness: 0.32 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.026, 12, 28), wheelMatRed);
  rim.rotation.x = Math.PI / 2;
  rim.castShadow = true;
  valveWheel.add(rim);
  [0, Math.PI / 3, (2 * Math.PI) / 3].forEach((ang) => {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 8), wheelMatRed);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = ang;
    valveWheel.add(spoke);
  });
  pipeGroup.add(valveWheel);
  root.add(pipeGroup);

  // ===== ARTICULATED MULTI-SEGMENT YELLOW BRAIDED ABSORBENT BOOM + ROPE TIE KNOT =====
  const SEG_COUNT = 32;
  const boomSegments: THREE.Mesh[] = [];
  const boomMat = new THREE.MeshStandardMaterial({
    map: boomTex,
    color: 0xfde047,
    roughness: 0.62,
    metalness: 0.06,
  });
  const clampMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.3 });

  const boomGroup = new THREE.Group();
  for (let i = 0; i < SEG_COUNT; i++) {
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(0.112, 0.21, 10, 18), boomMat);
    seg.castShadow = true;
    seg.receiveShadow = true;
    // Black nylon compression strap every 4th segment for ultra-authentic look
    if (i % 4 === 0) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.015, 8, 20), clampMat);
      strap.rotation.x = Math.PI / 2;
      seg.add(strap);
    }
    boomGroup.add(seg);
    boomSegments.push(seg);
  }
  root.add(boomGroup);

  // Rope Tie-Up Knot & End Cords (at front of the boom ring — animates cinching tight in Step 3!)
  const knotGroup = new THREE.Group();
  knotGroup.position.set(-0.22, -0.41, 1.15);
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.85, metalness: 0.05 });
  const clipMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.75, roughness: 0.25 });

  const knotCore = new THREE.Mesh(new THREE.TorusKnotGeometry(0.068, 0.022, 48, 8, 2, 3), ropeMat);
  knotCore.castShadow = true;
  knotGroup.add(knotCore);

  const ropeTailL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.32, 10), ropeMat);
  ropeTailL.position.set(-0.14, 0.04, 0.04);
  ropeTailL.rotation.z = 1.15;
  knotGroup.add(ropeTailL);

  const ropeTailR = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.32, 10), ropeMat);
  ropeTailR.position.set(0.14, 0.04, 0.04);
  ropeTailR.rotation.z = -1.15;
  knotGroup.add(ropeTailR);

  const carabinerClip = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.011, 8, 18), clipMat);
  carabinerClip.position.set(0, 0.06, 0.05);
  knotGroup.add(carabinerClip);
  root.add(knotGroup);

  // Quilted White Oil-Only Absorbent Pads (drop onto slick in Step 4)
  const padMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9, metalness: 0.0 });
  const pads: THREE.Mesh[] = [];
  const padTargets: Array<[number, number, number, number]> = [
    [-0.55, -0.472, 0.02, 0.2],
    [-0.12, -0.472, 0.28, -0.35],
    [0.24, -0.472, -0.08, 0.5],
  ];
  padTargets.forEach((_, idx) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.32), padMat);
    pad.position.set(1.65, -0.25 + idx * 0.03, -0.92);
    pad.castShadow = true;
    root.add(pad);
    pads.push(pad);
  });

  // Left & Right Articulated Safety-Gloved Hands
  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group);
  root.add(rightHand.group);

  // Anchors & CAD Step Pointer + Red Hazmat Disposal Drum + Exclusion Cones (matching bp_oil_spill.jpg!)
  const hazmatDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.54, 24),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.25 }),
  );
  hazmatDrum.position.set(1.18, -0.23, -1.02);
  hazmatDrum.castShadow = true;
  addCadLineEdges(hazmatDrum);
  root.add(hazmatDrum);
  [[-1.72, -1.15], [-1.72, 1.32], [1.62, 1.32]].forEach(([cxp, czp]) => {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.36, 16),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }),
    );
    cone.position.set(cxp, -0.32, czp);
    addCadLineEdges(cone, 0x0f172a, 0.35);
    root.add(cone);
  });

  const oilPtr = createStepPointer(0xfacc15);
  disposables.push(oilPtr);
  root.add(oilPtr.group);

  // Anchor dummy objects for clean leader-line callouts
  const boomLabelAnchor = new THREE.Object3D();
  boomLabelAnchor.position.set(-1.32, -0.38, 0.25);
  root.add(boomLabelAnchor);

  const padsLabelAnchor = new THREE.Object3D();
  padsLabelAnchor.position.set(-0.18, -0.44, 0.22);
  root.add(padsLabelAnchor);

  const steps: ProcedureStepInfo[] = [
    {
      title: '1. Lift Yellow Boom',
      instruction: 'Both gloved hands pick up the braided yellow oleophilic absorbent boom sock from the 240L Spill Kit.',
    },
    {
      title: '2. Lay Closed Ring',
      instruction: 'Hands lower and curve the yellow boom tightly around the hydraulic oil slick — NEVER wash with water.',
    },
    {
      title: '3. Tie Rope Knot Tight',
      instruction: 'Overlap boom ends by 30cm, lock the red clip, and cinch the yellow braided tie-rope knot tight so zero oil escapes.',
    },
    {
      title: '4. Seal Sump & Valve',
      instruction: 'Place the red neoprene seal mat over the dewatering sump grate, drop white oil pads, and close the hydraulic shutoff valve.',
    },
  ];

  // Helper to compute exact ring position for boom segment i
  const cx = -0.22;
  const cz = 0.15;
  const rx = 1.24;
  const rz = 1.02;

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);

    // Subtle specular oil shimmer + visibly shrinks as white pads absorb oil in Step 4!
    oilMat.roughness = 0.05 + Math.sin(elapsedSec * 2.2) * 0.02;
    const oilScale = stepIndex === 3 ? lerp(1.0, 0.42, p) : 1.0;
    slickGroup.scale.set(oilScale, 1, oilScale);

    if (stepIndex === 0) {
      // STEP 1: Hands pick up folded yellow boom from the 240L Spill Kit and lift it over the spill
      const liftY = lerp(-0.18, 0.58, p);
      const liftX = lerp(1.62, -0.15, p);
      const liftZ = lerp(-0.85, 0.22, p);

      for (let i = 0; i < SEG_COUNT; i++) {
        const u = i / (SEG_COUNT - 1) - 0.5; // -0.5..0.5
        const sag = -Math.cos(u * Math.PI) * 0.28 * p;
        const spread = lerp(0.55, 1.45, p);
        boomSegments[i].position.set(liftX + u * spread, liftY + sag, liftZ + Math.sin(u * Math.PI) * 0.22);
        boomSegments[i].rotation.set(0, 0, Math.PI / 2 + u * 0.5 * p);
      }
      knotGroup.visible = false;

      // Hands grip both ends of the lifted yellow boom!
      leftHand.group.position.set(liftX - lerp(0.28, 0.72, p), liftY + 0.12, liftZ + 0.08);
      leftHand.group.rotation.set(0.55, 0.35, -0.15);
      leftHand.setGrip(0.92);

      rightHand.group.position.set(liftX + lerp(0.28, 0.72, p), liftY + 0.12, liftZ + 0.08);
      rightHand.group.rotation.set(0.55, -0.35, 0.15);
      rightHand.setGrip(0.92);

      // Reset mat, pads, valve & aim CAD pointer at 240L Spill Kit Bin
      drainMat.position.set(1.65, -0.44, -0.42);
      pads.forEach((pad, idx) => pad.position.set(1.65, -0.22 + idx * 0.03, -0.92));
      valveWheel.rotation.y = 0;
      oilPtr.aimAt(new THREE.Vector3(1.85, 0.62, -0.95), elapsedSec, 'top');
    } else if (stepIndex === 1) {
      // STEP 2: Hands lower & unfurl the yellow boom into a full 360° perimeter ring around the oil spill
      for (let i = 0; i < SEG_COUNT; i++) {
        const frac = i / (SEG_COUNT - 1);
        const angle = Math.PI * 0.5 + frac * Math.PI * 2; // starts & closes at front (z = +rz)
        const ringX = cx + Math.cos(angle) * rx;
        const ringZ = cz + Math.sin(angle) * rz;
        // Start lifted in an arc -> smoothly settle onto concrete floor segment by segment
        const localP = easeInOut(clamp01((p * 1.35) - frac * 0.35));
        const startX = cx + (frac - 0.5) * 1.45;
        const startZ = cz + 0.15;
        const x = lerp(startX, ringX, localP);
        const z = lerp(startZ, ringZ, localP);
        const y = lerp(0.42, -0.41, localP);
        boomSegments[i].position.set(x, y, z);
        // Tangent alignment around ellipse
        const tx = -Math.sin(angle) * rx;
        const tz = Math.cos(angle) * rz;
        const yaw = Math.atan2(tx, tz);
        boomSegments[i].rotation.set(Math.PI / 2, 0, -yaw);
      }
      knotGroup.visible = p > 0.78;
      knotGroup.scale.setScalar(p > 0.78 ? clamp01((p - 0.78) / 0.22) : 0.01);

      // Hands glide around the left & right flanks guiding the yellow boom down onto the concrete!
      const sweepAng = lerp(Math.PI * 1.15, Math.PI * 0.55, p);
      leftHand.group.position.set(cx - Math.cos(sweepAng - Math.PI * 0.5) * rx, lerp(0.32, -0.22, p), cz + Math.sin(sweepAng) * rz);
      leftHand.group.rotation.set(0.85, 0.25, 0);
      leftHand.setGrip(0.85);

      rightHand.group.position.set(cx + Math.cos(sweepAng - Math.PI * 0.5) * rx, lerp(0.32, -0.22, p), cz + Math.sin(sweepAng) * rz);
      rightHand.group.rotation.set(0.85, -0.25, 0);
      rightHand.setGrip(0.85);

      drainMat.position.set(1.65, -0.44, -0.42);
      pads.forEach((pad, idx) => pad.position.set(1.65, -0.22 + idx * 0.03, -0.92));
      valveWheel.rotation.y = 0;
      oilPtr.aimAt(new THREE.Vector3(-1.32, -0.18, 0.25), elapsedSec, 'top');
    } else if (stepIndex === 2) {
      // STEP 3: Both hands overlap the boom ends & tie/cinch the braided yellow rope knot tight!
      for (let i = 0; i < SEG_COUNT; i++) {
        const frac = i / (SEG_COUNT - 1);
        const angle = Math.PI * 0.5 + frac * Math.PI * 2;
        const ringX = cx + Math.cos(angle) * rx;
        const ringZ = cz + Math.sin(angle) * rz;
        boomSegments[i].position.set(ringX, -0.41, ringZ);
        const tx = -Math.sin(angle) * rx;
        const tz = Math.cos(angle) * rz;
        boomSegments[i].rotation.set(Math.PI / 2, 0, -Math.atan2(tx, tz));
      }

      knotGroup.visible = true;
      knotGroup.position.set(cx, -0.36, cz + rz + 0.02);
      // Cinch animation: knot tightens & rope tails pull smoothly outward twice!
      const pullCycle = Math.sin(p * Math.PI * 2);
      const cinch = 0.78 + 0.35 * p;
      knotCore.scale.set(cinch, cinch, cinch);
      knotCore.rotation.y = p * Math.PI * 2;
      const pullOut = 0.16 + Math.abs(pullCycle) * 0.18 + p * 0.12;
      ropeTailL.position.set(-pullOut, 0.04 + Math.abs(pullCycle) * 0.05, 0.05);
      ropeTailR.position.set(pullOut, 0.04 + Math.abs(pullCycle) * 0.05, 0.05);

      // Hands physically hold the left & right rope ends, cross/tie, and pull tight!
      leftHand.group.position.set(cx - pullOut - 0.12, -0.18 + Math.abs(pullCycle) * 0.08, cz + rz + 0.12);
      leftHand.group.rotation.set(0.75, 0.55, -0.2 * pullCycle);
      leftHand.setGrip(1.0);

      rightHand.group.position.set(cx + pullOut + 0.12, -0.18 + Math.abs(pullCycle) * 0.08, cz + rz + 0.12);
      rightHand.group.rotation.set(0.75, -0.55, 0.2 * pullCycle);
      rightHand.setGrip(1.0);

      drainMat.position.set(1.65, -0.44, -0.42);
      pads.forEach((pad, idx) => pad.position.set(1.65, -0.22 + idx * 0.03, -0.92));
      valveWheel.rotation.y = 0;
      oilPtr.aimAt(new THREE.Vector3(cx, -0.12, cz + rz + 0.02), elapsedSec, 'top');
    } else {
      // STEP 4: Seal Sump Drain with red neoprene mat + Drop White Oil Pads + Twist Shutoff Valve Closed!
      for (let i = 0; i < SEG_COUNT; i++) {
        const frac = i / (SEG_COUNT - 1);
        const angle = Math.PI * 0.5 + frac * Math.PI * 2;
        boomSegments[i].position.set(cx + Math.cos(angle) * rx, -0.41, cz + Math.sin(angle) * rz);
        const tx = -Math.sin(angle) * rx;
        const tz = Math.cos(angle) * rz;
        boomSegments[i].rotation.set(Math.PI / 2, 0, -Math.atan2(tx, tz));
      }
      knotGroup.visible = true;
      knotGroup.position.set(cx, -0.36, cz + rz + 0.02);

      // Red sump drain cover slides cleanly onto the dewatering sump grate
      const matP = easeInOut(clamp01(p * 1.6));
      drainMat.position.set(lerp(1.65, 1.25, matP), lerp(-0.22, -0.468, matP), lerp(-0.42, 0.85, matP));

      // White absorbent pads drop sequentially onto the contained oil pool
      pads.forEach((pad, idx) => {
        const padP = easeInOut(clamp01((p - idx * 0.15) * 2.0));
        const [tx, ty, tz, rotY] = padTargets[idx];
        pad.position.set(lerp(1.25, tx, padP), lerp(0.18, ty, padP), lerp(-0.55, tz, padP));
        pad.rotation.y = rotY * padP;
      });

      // Left hand places red sump drain mat
      leftHand.group.position.set(drainMat.position.x - 0.15, drainMat.position.y + 0.22, drainMat.position.z + 0.15);
      leftHand.group.rotation.set(0.95, 0.15, 0);
      leftHand.setGrip(matP < 0.85 ? 0.9 : 0.2);

      // Right hand moves to upstream red valve wheel and twists it clockwise CLOSED!
      const valveP = easeInOut(clamp01((p - 0.35) / 0.65));
      valveWheel.rotation.y = -valveP * Math.PI * 2.5;
      rightHand.group.position.set(
        lerp(0.15, -0.35 + Math.cos(valveP * 4) * 0.08, clamp01(p * 2)),
        lerp(0.1, 0.24, clamp01(p * 2)),
        lerp(0.1, -1.32, clamp01(p * 2)),
      );
      rightHand.group.rotation.set(1.05, -valveP * 0.8, 0);
      rightHand.setGrip(0.95);
      oilPtr.aimAt(new THREE.Vector3(-0.35, 0.34, -1.45), elapsedSec, 'top');
    }
  };

  const callouts: CalloutAnchor[] = [
    {
      id: 'yellow_boom',
      label: 'Yellow Oleophilic Boom',
      description: 'Braided oil-only absorbent sock placed in a closed 360° perimeter ring to block oil spread without absorbing water.',
      anchorObject: boomLabelAnchor,
      side: 'left',
      slotIndex: 0,
      color: '#facc15',
    },
    {
      id: 'rope_knot',
      label: 'Overlap & Rope Tie Knot',
      description: 'Overlap boom ends by 30cm, latch the red steel clip, and cinch the yellow tie-rope knot tightly to eliminate seepage gaps.',
      anchorObject: knotGroup,
      side: 'left',
      slotIndex: 1,
      color: '#f59e0b',
    },
    {
      id: 'oil_slick',
      label: 'Hydraulic Oil Slick',
      description: 'Dark Class-B hydrocarbon pool — NEVER wash down with water; contain first and absorb using white oleophilic pads.',
      anchorObject: padsLabelAnchor,
      side: 'left',
      slotIndex: 2,
      color: '#38bdf8',
    },
    {
      id: 'shutoff_valve',
      label: 'Hydraulic Shutoff Valve',
      description: 'Close the upstream red handwheel isolation valve immediately to stop active hydraulic pressure feed.',
      anchorObject: valveWheel,
      side: 'right',
      slotIndex: 0,
      color: '#ef4444',
    },
    {
      id: 'spill_kit',
      label: '240L Oil Spill Kit Bin',
      description: 'Mobile yellow HazMat wheelie bin stocked with yellow booms, white oil-only pads, neoprene drain mat & disposal bags.',
      anchorObject: kitGroup,
      localOffset: new THREE.Vector3(0, 0.35, 0),
      side: 'right',
      slotIndex: 1,
      color: '#eab308',
    },
    {
      id: 'sump_drain',
      label: 'Sump Drain & Seal Mat',
      description: 'Seal the dewatering sump grate with the red neoprene drain cover mat so hydrocarbons never enter mine water drainage.',
      anchorObject: sumpGroup,
      side: 'right',
      slotIndex: 2,
      color: '#fb7185',
    },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'oil_spill',
    root,
    cameraPos: [0.35, 2.35, 3.65],
    cameraTarget: [0.05, -0.35, 0.05],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

function createExtinguisherLabelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 26, 512, 54);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CO2  •  CLASS B / ELECTRICAL', 256, 62);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(76, 94, 360, 134);
  ctx.fillStyle = '#005298';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('VEDANTA FIRE SAFETY', 256, 126);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('1. PULL PIN   2. AIM LOW', 256, 162);
  ctx.fillText('3. SQUEEZE   4. SWEEP', 256, 192);
  ctx.fillStyle = '#dc2626';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('NO WATER ON LIVE PANELS', 256, 218);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ===== SCENE 2: FIRE EXTINGUISHER (P.A.S.S. METHOD + BREAKAWAY SEAL + VOLUMETRIC CO2 + MOTOR BOX) =====
function buildFireExtinguisherScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const gaugeTex = createPressureGaugeTexture();
  const labelTex = createExtinguisherLabelTexture();
  disposables.push(gaugeTex, labelTex);

  // Clean concrete industrial bay floor pad
  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(2.35, 2.45, 0.08, 48),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.14 }),
  );
  floor.position.set(0.32, -1.04, 0);
  floor.receiveShadow = true;
  root.add(floor);

  // Pressurized Red Steel Extinguisher Assembly
  const extGroup = new THREE.Group();
  extGroup.position.set(-0.68, -0.15, 0);

  const redPaint = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    metalness: 0.35,
    roughness: 0.2,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
  });
  const bodyLabelMat = new THREE.MeshPhysicalMaterial({
    map: labelTex,
    metalness: 0.25,
    roughness: 0.25,
    clearcoat: 0.85,
  });
  const blackBandMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42, metalness: 0.28 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.92, roughness: 0.18 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.86, roughness: 0.25 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.32, 40), bodyLabelMat);
  body.rotation.y = -Math.PI * 0.5;
  body.castShadow = true;
  extGroup.add(body);

  const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.36, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.5), redPaint);
  shoulder.position.set(0, 0.66, 0);
  shoulder.castShadow = true;
  extGroup.add(shoulder);

  const baseSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.378, 0.39, 0.14, 36), blackBandMat);
  baseSkirt.position.set(0, -0.72, 0);
  extGroup.add(baseSkirt);

  const classBand = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.365, 0.16, 36), blackBandMat);
  classBand.position.set(0, 0.44, 0);
  extGroup.add(classBand);

  const brassCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 0.24, 24), brassMat);
  brassCollar.position.set(0, 1.06, 0);
  extGroup.add(brassCollar);

  // Dial Pressure Gauge
  const gaugeHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.045, 24), brassMat);
  gaugeHousing.rotation.x = Math.PI / 2;
  gaugeHousing.position.set(0, 1.04, 0.125);
  extGroup.add(gaugeHousing);
  const gaugeFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.074, 24),
    new THREE.MeshBasicMaterial({ map: gaugeTex }),
  );
  gaugeFace.position.set(0, 1.04, 0.148);
  extGroup.add(gaugeFace);

  // Lower Carry Handle & Pivoting Upper Squeeze Lever
  const lowerHandle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.06), steelMat);
  lowerHandle.position.set(-0.26, 1.08, 0);
  lowerHandle.rotation.z = 0.08;
  extGroup.add(lowerHandle);

  const leverPivot = new THREE.Group();
  leverPivot.position.set(-0.04, 1.16, 0);
  const upperLever = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.048, 0.065), new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.48, roughness: 0.28 }));
  upperLever.position.set(-0.22, 0.08, 0);
  upperLever.rotation.z = -0.32;
  leverPivot.add(upperLever);
  extGroup.add(leverPivot);

  // Red Plastic Breakaway Tamper Seal (visibly snaps & falls when Pin is pulled!)
  const tamperSeal = new THREE.Mesh(
    new THREE.TorusGeometry(0.042, 0.008, 8, 16),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 }),
  );
  tamperSeal.position.set(-0.02, 1.13, 0.07);
  extGroup.add(tamperSeal);

  // Yellow Metal Ring Safety Pull-Pin (animates pulling out in Step 1!)
  const pinGroup = new THREE.Group();
  pinGroup.position.set(0.04, 1.14, 0.09);
  const pinShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.23, 12), new THREE.MeshStandardMaterial({ color: 0xfde047, metalness: 0.85, roughness: 0.18 }));
  pinShaft.rotation.x = Math.PI / 2;
  pinGroup.add(pinShaft);
  const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.017, 12, 24), new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.82, roughness: 0.2 }));
  pinRing.position.set(0, 0, 0.145);
  pinGroup.add(pinRing);
  extGroup.add(pinGroup);

  // Flexible Discharge Hose + Insulated Grip + CO2 Horn Nozzle
  const nozzlePivot = new THREE.Group();
  nozzlePivot.position.set(0.12, 1.04, 0);
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.32, -0.22, 0.08),
    new THREE.Vector3(0.58, -0.58, 0.12),
    new THREE.Vector3(0.85, -0.68, 0.05),
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 28, 0.038, 14, false), blackBandMat);
  hose.castShadow = true;
  nozzlePivot.add(hose);

  const gripSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.056, 0.2, 18),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.65 }),
  );
  gripSleeve.rotation.z = Math.PI / 2;
  gripSleeve.position.set(0.84, -0.68, 0.05);
  nozzlePivot.add(gripSleeve);

  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.155, 0.4, 28, 1, true), blackBandMat);
  horn.rotation.z = Math.PI / 2;
  horn.position.set(1.09, -0.68, 0.05);
  nozzlePivot.add(horn);

  // Multi-Layer Volumetric CO2 Frost Cloud (28 animated swirling puffs + core jet!)
  const sprayGroup = new THREE.Group();
  sprayGroup.position.set(1.26, -0.68, 0.05);
  const sprayCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.36, 1.25, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.34, side: THREE.DoubleSide }),
  );
  sprayCone.rotation.z = Math.PI / 2;
  sprayCone.position.set(0.58, 0, 0);
  sprayGroup.add(sprayCone);

  const sprayPuffs: THREE.Mesh[] = [];
  const puffMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff, transparent: true, opacity: 0.55 });
  for (let i = 0; i < 24; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.07 + (i % 5) * 0.026, 10, 10), puffMat);
    sprayGroup.add(puff);
    sprayPuffs.push(puff);
  }
  sprayGroup.visible = false;
  nozzlePivot.add(sprayGroup);
  extGroup.add(nozzlePivot);
  root.add(extGroup);

  // Realistic Burning Industrial Motor Terminal Box (right side target!)
  const motorBox = new THREE.Group();
  motorBox.position.set(1.42, -0.78, 0.05);
  const statorBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.52, 24),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.36 }),
  );
  statorBody.rotation.z = Math.PI / 2;
  statorBody.position.set(0.08, 0.06, 0);
  statorBody.castShadow = true;
  motorBox.add(statorBody);
  const termBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.24, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.4 }),
  );
  termBox.position.set(0, 0.26, 0);
  termBox.castShadow = true;
  motorBox.add(termBox);
  const hazardStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.04, 0.32),
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4 }),
  );
  hazardStripe.position.set(0, 0.14, 0);
  motorBox.add(hazardStripe);
  root.add(motorBox);

  // Animated 3D Incipient Electrical Flames + Point Light Glow + Cooling Steam
  const fireGroup = new THREE.Group();
  fireGroup.position.set(1.42, -0.45, 0.05);
  const flameOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.72, 18),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.86 }),
  );
  flameOuter.position.y = 0.32;
  fireGroup.add(flameOuter);
  const flameInner = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.48, 16),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.94 }),
  );
  flameInner.position.y = 0.22;
  fireGroup.add(flameInner);
  const fireLight = new THREE.PointLight(0xff7b00, 1.8, 3.8);
  fireLight.position.set(0, 0.35, 0.25);
  fireGroup.add(fireLight);
  root.add(fireGroup);

  // Companion ABC Dry Powder (Blue Band) Cylinder in Rack + Water Cylinder Crossed-Out Reference (matching EXTINGUISHER-LINEUP!)
  const abcStand = new THREE.Group();
  abcStand.position.set(-1.38, -0.22, -0.58);
  const abcCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.96, 28), redPaint);
  abcCyl.castShadow = true;
  addCadLineEdges(abcCyl, 0x0f172a, 0.3);
  abcStand.add(abcCyl);
  const abcBlueBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.244, 0.244, 0.14, 28),
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4 }),
  );
  abcBlueBand.position.y = 0.24;
  abcStand.add(abcBlueBand);
  const abcNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 18), brassMat);
  abcNeck.position.y = 0.56;
  abcStand.add(abcNeck);
  root.add(abcStand);

  // Add CAD edges on Motor Housing + Terminal Box for Blueprint-matched technical fidelity
  addCadLineEdges(statorBody, 0x0f172a, 0.45);
  addCadLineEdges(termBox);

  const firePtr = createStepPointer(0x38bdf8);
  disposables.push(firePtr);
  root.add(firePtr.group);

  // Gloved Hands
  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group);
  root.add(rightHand.group);

  const steps: ProcedureStepInfo[] = [
    {
      title: '1. P — Pull Safety Pin',
      instruction: 'Hold the extinguisher neck steady with left hand; right gloved hand twists & pulls the yellow ring pin out, snapping the red tamper seal.',
    },
    {
      title: '2. A — Aim Low at Base',
      instruction: 'Stand 2–3m upwind and grip the blue insulated collar behind the CO2 horn, aiming directly at the BASE of the motor flames.',
    },
    {
      title: '3. S — Squeeze Lever',
      instruction: 'Left gloved hand squeezes the yellow operating lever down firmly against the carry handle to release the CO2 frost jet.',
    },
    {
      title: '4. S — Sweep Side-to-Side',
      instruction: 'Right hand sweeps the CO2 discharge horn smoothly side-to-side across the burning motor box base until completely extinguished.',
    },
  ];

  const animatePuffs = (elapsedSec: number) => {
    sprayPuffs.forEach((pf, idx) => {
      const t = ((elapsedSec * 2.8 + idx / sprayPuffs.length) % 1);
      const spread = t * 0.34;
      const angle = idx * 2.1 + elapsedSec * 5;
      pf.position.set(t * 1.15, Math.sin(angle) * spread, Math.cos(angle) * spread);
      pf.scale.setScalar(0.55 + t * 1.35);
    });
  };
  const tmpPtrVec = new THREE.Vector3();

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    const flicker = 0.9 + Math.sin(elapsedSec * 16) * 0.14;

    if (stepIndex === 0) {
      // P: Twist & Pull Pin -> Snap Red Tamper Seal!
      pinGroup.position.set(0.04, 1.14, lerp(0.09, 0.62, p));
      pinGroup.rotation.z = p * 1.6;
      tamperSeal.visible = p < 0.45;
      tamperSeal.position.set(-0.02, lerp(1.13, 0.92, clamp01(p * 2.2)), lerp(0.07, 0.18, clamp01(p * 2.2)));
      leverPivot.rotation.z = 0;
      nozzlePivot.rotation.set(0, 0, 0);
      sprayGroup.visible = false;
      fireGroup.scale.set(1, flicker, 1);
      fireLight.intensity = 1.8 * flicker;

      leftHand.group.position.set(-1.0, 0.94, 0.02);
      leftHand.group.rotation.set(0.2, 1.25, 0);
      leftHand.setGrip(0.85);

      rightHand.group.position.set(-0.56, 0.98, lerp(0.28, 0.78, p));
      rightHand.group.rotation.set(0.15, -0.25, 0);
      rightHand.setGrip(0.95);
      pinGroup.getWorldPosition(tmpPtrVec);
      tmpPtrVec.y += 0.14;
      firePtr.aimAt(tmpPtrVec, elapsedSec, 'top');
    } else if (stepIndex === 1) {
      // A: Aim Low at Motor Box Base
      pinGroup.position.set(0.04, 1.14, 0.62);
      tamperSeal.visible = false;
      leverPivot.rotation.z = 0;
      nozzlePivot.rotation.set(0, 0, lerp(0.0, -0.14, p));
      sprayGroup.visible = false;
      fireGroup.scale.set(1, flicker, 1);
      fireLight.intensity = 1.8 * flicker;

      leftHand.group.position.set(-0.98, 1.0, 0.02);
      leftHand.group.rotation.set(0.25, 1.35, 0);
      leftHand.setGrip(0.75);

      rightHand.group.position.set(lerp(0.0, 0.16, p), lerp(0.32, 0.18, p), 0.18);
      rightHand.group.rotation.set(0.4, -0.35, 0);
      rightHand.setGrip(0.92);
      horn.getWorldPosition(tmpPtrVec);
      tmpPtrVec.y += 0.22;
      firePtr.aimAt(tmpPtrVec, elapsedSec, 'top');
    } else if (stepIndex === 2) {
      // S: Squeeze Lever -> Blast Volumetric CO2 Frost Jet!
      pinGroup.position.set(0.04, 1.14, 0.62);
      tamperSeal.visible = false;
      leverPivot.rotation.z = lerp(0, 0.28, p);
      nozzlePivot.rotation.set(0, 0, -0.14);
      sprayGroup.visible = p > 0.2;
      if (sprayGroup.visible) animatePuffs(elapsedSec);
      fireGroup.scale.set(lerp(1, 0.68, p), lerp(1, 0.65, p) * flicker, lerp(1, 0.68, p));
      fireLight.intensity = lerp(1.8, 0.9, p);

      leftHand.group.position.set(-0.96, lerp(1.06, 0.98, p), 0.02);
      leftHand.group.rotation.set(0.3, 1.4, 0);
      leftHand.setGrip(lerp(0.6, 1.0, p));

      rightHand.group.position.set(0.16, 0.18, 0.18);
      rightHand.group.rotation.set(0.4, -0.35, 0);
      rightHand.setGrip(0.95);
      upperLever.getWorldPosition(tmpPtrVec);
      tmpPtrVec.y += 0.18;
      firePtr.aimAt(tmpPtrVec, elapsedSec, 'top');
    } else {
      // S: Sweep Side-to-Side -> Extinguish Motor Box Flames!
      pinGroup.position.set(0.04, 1.14, 0.62);
      tamperSeal.visible = false;
      leverPivot.rotation.z = 0.28;
      const sweep = Math.sin(p * Math.PI * 4) * 0.28;
      nozzlePivot.rotation.set(0, sweep, -0.14);
      sprayGroup.visible = true;
      animatePuffs(elapsedSec);
      const shrink = Math.max(0.03, 0.68 * (1 - p * 0.96));
      fireGroup.scale.set(shrink, shrink * flicker, shrink);
      fireLight.intensity = Math.max(0.05, 0.9 * (1 - p));

      leftHand.group.position.set(-0.96, 0.98, 0.02);
      leftHand.group.rotation.set(0.3, 1.4, 0);
      leftHand.setGrip(1.0);

      rightHand.group.position.set(0.16, 0.18, 0.18 - sweep * 0.55);
      rightHand.group.rotation.set(0.4, -0.35 + sweep, 0);
      rightHand.setGrip(0.95);
      firePtr.aimAt(new THREE.Vector3(1.42, -0.15, 0.05), elapsedSec, 'top');
    }
  };

  const callouts: CalloutAnchor[] = [
    {
      id: 'pull_pin',
      label: 'Safety Pull-Pin (STEP 1)',
      description: 'Twist & pull this yellow metal ring pin cleanly out to snap the red tamper seal before squeezing.',
      anchorObject: pinGroup,
      side: 'left',
      slotIndex: 0,
      color: '#facc15',
    },
    {
      id: 'squeeze_lever',
      label: 'Operating Squeeze Lever',
      description: 'Squeeze smoothly downward against the carry handle to discharge extinguishing agent.',
      anchorObject: leverPivot,
      localOffset: new THREE.Vector3(-0.22, 0.06, 0),
      side: 'left',
      slotIndex: 1,
      color: '#fbbf24',
    },
    {
      id: 'class_band',
      label: 'CO2 Black Class Band',
      description: 'CO2 (Black Band) for live electrical fires; Class D ONLY for Aluminium/Zinc metal fires — strictly ZERO water.',
      anchorObject: classBand,
      side: 'left',
      slotIndex: 2,
      color: '#94a3b8',
    },
    {
      id: 'pressure_gauge',
      label: 'Green Pressure Gauge',
      description: 'Confirm needle sits inside the GREEN operating arc before approaching an incipient fire.',
      anchorObject: gaugeHousing,
      side: 'right',
      slotIndex: 0,
      color: '#22c55e',
    },
    {
      id: 'discharge_horn',
      label: 'CO2 Discharge Horn',
      description: 'Hold insulated grip behind the horn (never bare barrel — freeze burn risk) and aim low.',
      anchorObject: horn,
      side: 'right',
      slotIndex: 1,
      color: '#38bdf8',
    },
    {
      id: 'fire_base',
      label: 'Aim Low at Fire Base',
      description: 'Sweep side-to-side across the burning fuel base from 2–3m upwind; evacuate immediately if uncontrolled.',
      anchorObject: fireGroup,
      side: 'right',
      slotIndex: 2,
      color: '#f97316',
    },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'fire_extinguisher',
    root,
    cameraPos: [0.45, 0.95, 3.65],
    cameraTarget: [0.1, -0.05, 0.05],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

// ===== SCENE 3: MINER HELMET, LED CAP LAMP, RESERVE TORCH & 4-GAS DETECTOR =====
function buildMinerPpeScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const gasTex = createGasDetectorScreenTexture();
  disposables.push(gasTex);

  const stand = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.2, 0.08, 48),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.15 }),
  );
  stand.position.set(0.1, -0.78, 0);
  stand.receiveShadow = true;
  root.add(stand);

  // Sculpted Yellow IS-2925 Mining Hard Hat
  const helmetGroup = new THREE.Group();
  helmetGroup.position.set(-0.52, -0.35, 0);
  const helmetMat = new THREE.MeshPhysicalMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.08, clearcoat: 0.7 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.56, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.54), helmetMat);
  dome.castShadow = true;
  helmetGroup.add(dome);
  const crownRib = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.82), helmetMat);
  crownRib.position.set(0, 0.51, 0);
  helmetGroup.add(crownRib);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.65, 0.045, 36), helmetMat);
  brim.scale.set(1.0, 1, 1.16);
  brim.position.set(0, -0.04, 0.08);
  helmetGroup.add(brim);

  const lampBracket = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.2, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.35 }),
  );
  lampBracket.position.set(0, 0.24, 0.56);
  helmetGroup.add(lampBracket);
  root.add(helmetGroup);

  // Cordless LED Miner Cap Lamp + Volumetric Beam Cone
  const lampGroup = new THREE.Group();
  const lampBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.125, 0.115, 0.22, 24),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.3 }),
  );
  lampBody.rotation.x = Math.PI / 2;
  lampBody.castShadow = true;
  lampGroup.add(lampBody);
  const lampLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.105, 24),
    new THREE.MeshBasicMaterial({ color: 0xbae6fd }),
  );
  lampLens.position.set(0, 0, 0.112);
  lampGroup.add(lampLens);
  const beamCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 1.5, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
  );
  beamCone.rotation.x = -Math.PI / 2;
  beamCone.position.set(0, 0, 0.86);
  lampGroup.add(beamCone);
  root.add(lampGroup);

  // Ruggedized Orange 4-Gas Detector (O2 / CO / H2S / LEL)
  const gasGroup = new THREE.Group();
  gasGroup.position.set(0.85, 0.02, 0.15);
  gasGroup.rotation.y = -0.35;
  const gasBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.68, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45, metalness: 0.12 }),
  );
  gasBody.castShadow = true;
  gasGroup.add(gasBody);
  const gasScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), new THREE.MeshBasicMaterial({ map: gasTex }));
  gasScreen.position.set(0, 0.12, 0.095);
  gasGroup.add(gasScreen);
  const gasLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.8 }),
  );
  gasLed.position.set(0.13, -0.15, 0.095);
  gasGroup.add(gasLed);
  root.add(gasGroup);

  // ATEX Reserve Emergency Torch
  const torchGroup = new THREE.Group();
  torchGroup.position.set(0.75, -0.62, 0.65);
  torchGroup.rotation.y = 0.25;
  const torchTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.068, 0.72, 24),
    new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.35, roughness: 0.38 }),
  );
  torchTube.rotation.z = Math.PI / 2;
  torchTube.castShadow = true;
  torchGroup.add(torchTube);
  const torchBeam = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.75, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
  );
  torchBeam.rotation.z = -Math.PI / 2;
  torchBeam.position.set(0.72, 0, 0);
  torchGroup.add(torchBeam);
  root.add(torchGroup);

  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group);
  root.add(rightHand.group);

  const steps: ProcedureStepInfo[] = [
    {
      title: '1. Clip Cordless Cap Lamp',
      instruction: 'Slide the IP68 cordless LED cap lamp firmly onto the helmet front bracket until the latch clicks locked.',
    },
    {
      title: '2. Test Beam & Reserve Torch',
      instruction: 'Verify >90% green charge, cycle High → Low → SOS Strobe beam, and test your ATEX reserve emergency torch.',
    },
    {
      title: '3. Bump-Test 4-Gas Detector',
      instruction: 'Zero the 4-gas detector in fresh air (O2 20.9%, CO 0ppm, H2S 0ppm, LEL 0%) and clip inside the collar breathing zone.',
    },
  ];

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    if (stepIndex === 0) {
      lampGroup.position.set(-0.52, lerp(0.32, -0.11, p), lerp(0.78, 0.66, p));
      beamCone.visible = false;
      torchBeam.visible = false;
      leftHand.group.position.set(-0.52, lampGroup.position.y + 0.14, lampGroup.position.z + 0.18);
      leftHand.group.rotation.set(0.5, 0.1, 0);
      leftHand.setGrip(0.9);
      rightHand.group.position.set(1.25, -0.2, 0.72);
      rightHand.group.rotation.set(0.2, -0.4, 0);
      rightHand.setGrip(0.25);
    } else if (stepIndex === 1) {
      lampGroup.position.set(-0.52, -0.11, 0.66);
      beamCone.visible = true;
      (beamCone.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.abs(Math.sin(elapsedSec * 7)) * 0.22;
      torchBeam.visible = p > 0.3;
      leftHand.group.position.set(-0.32, -0.08, 0.78);
      leftHand.group.rotation.set(0.3, -0.6, 0);
      leftHand.setGrip(0.75);
      rightHand.group.position.set(0.68, -0.42, 0.76);
      rightHand.group.rotation.set(0.85, -0.25, 0);
      rightHand.setGrip(0.88);
    } else {
      lampGroup.position.set(-0.52, -0.11, 0.66);
      beamCone.visible = true;
      torchBeam.visible = false;
      gasGroup.position.set(0.85, lerp(0.02, 0.22, p), 0.15);
      (gasLed.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + Math.sin(elapsedSec * 10) * 0.5;
      leftHand.group.position.set(-1.18, -0.18, 0.4);
      leftHand.setGrip(0.3);
      rightHand.group.position.set(0.95, gasGroup.position.y - 0.12, 0.42);
      rightHand.group.rotation.set(0.25, -0.45, 0);
      rightHand.setGrip(0.9);
    }
  };

  const callouts: CalloutAnchor[] = [
    {
      id: 'hard_hat',
      label: 'IS-2925 Mining Hard Hat',
      description: 'Inspect shell for cracks and fasten chin strap snugly before entering underground headings.',
      anchorObject: dome,
      localOffset: new THREE.Vector3(0, 0.35, 0),
      side: 'left',
      slotIndex: 0,
      color: '#facc15',
    },
    {
      id: 'cap_lamp',
      label: 'Cordless LED Cap Lamp',
      description: 'IP68 intrinsically safe LED beam with 14+ hr runtime; cycle High → Low → SOS Strobe.',
      anchorObject: lampGroup,
      side: 'left',
      slotIndex: 1,
      color: '#38bdf8',
    },
    {
      id: 'gas_detector',
      label: '4-Gas Detector (O2/CO/H2S)',
      description: 'Fresh-air zero check must confirm O2 20.9%, CO 0ppm, H2S 0ppm, LEL 0% before shift entry.',
      anchorObject: gasGroup,
      localOffset: new THREE.Vector3(0, 0.25, 0),
      side: 'right',
      slotIndex: 0,
      color: '#f97316',
    },
    {
      id: 'reserve_torch',
      label: 'ATEX Reserve Torch',
      description: 'Mandatory backup intrinsically safe emergency torch kept in vest pocket for power-outage egress.',
      anchorObject: torchGroup,
      side: 'right',
      slotIndex: 1,
      color: '#eab308',
    },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'miner_cap_lamp',
    root,
    cameraPos: [0.35, 1.05, 3.25],
    cameraTarget: [0.1, -0.15, 0.1],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

// ===== SCENE 4: CRUSHER CONTROL PANEL & ONE-MAN-ONE-LOCK LOTO =====
function buildLotoPanelScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const hmiTex = createHmiScreenTexture();
  disposables.push(hmiTex);

  const cabinetMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.32 });
  const cabinet = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.65, 0.56), cabinetMat);
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  root.add(cabinet);

  // SCADA HMI Screen
  const hmi = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.52), new THREE.MeshBasicMaterial({ map: hmiTex }));
  hmi.position.set(-0.48, 0.38, 0.285);
  root.add(hmi);

  // Red Mushroom E-STOP
  const estopGroup = new THREE.Group();
  estopGroup.position.set(-0.62, -0.26, 0.31);
  const estopCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 24), new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 }));
  estopCollar.rotation.x = Math.PI / 2;
  estopGroup.add(estopCollar);
  const estopCap = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.11, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.25, roughness: 0.3 }));
  estopCap.rotation.x = Math.PI / 2;
  estopCap.position.z = 0.06;
  estopGroup.add(estopCap);
  root.add(estopGroup);

  // Green START Button (Try-Start)
  const startBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.08, 24),
    new THREE.MeshStandardMaterial({ color: 0x16a34a, metalness: 0.25, roughness: 0.3 }),
  );
  startBtn.rotation.x = Math.PI / 2;
  startBtn.position.set(-0.14, -0.26, 0.3);
  root.add(startBtn);

  // Yellow Rotary Interlock Switch
  const interlockBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.42, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.4 }),
  );
  interlockBase.position.set(0.55, 0.18, 0.3);
  root.add(interlockBase);

  const interlockLever = new THREE.Group();
  interlockLever.position.set(0.55, 0.18, 0.36);
  const leverBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.42, 0.09),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.35, roughness: 0.3 }),
  );
  interlockLever.add(leverBar);
  root.add(interlockLever);

  // Steel Scissor Hasp + Personal Red Padlock
  const hasp = new THREE.Mesh(
    new THREE.TorusGeometry(0.12, 0.025, 10, 24),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.2 }),
  );
  hasp.position.set(0.55, -0.14, 0.38);
  root.add(hasp);

  const padlockGroup = new THREE.Group();
  padlockGroup.position.set(0.55, -0.4, 0.39);
  const lockBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.26, 0.1),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.45, roughness: 0.3 }),
  );
  padlockGroup.add(lockBody);
  const lockShackle = new THREE.Mesh(
    new THREE.TorusGeometry(0.075, 0.018, 8, 18, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.18 }),
  );
  lockShackle.position.set(0, 0.13, 0);
  padlockGroup.add(lockShackle);
  root.add(padlockGroup);

  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group);
  root.add(rightHand.group);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Press Red E-STOP', instruction: 'Press the red mushroom E-STOP cleanly inward to halt crusher drive.' },
    { title: '2. Twist Interlock 90° OFF', instruction: 'Grip the red/yellow rotary disconnect lever and twist 90° clockwise to OFF/ISOLATED.' },
    { title: '3. Lock Hasp & Red Padlock', instruction: 'Insert the steel scissor hasp and snap your personal red One-Man-One-Lock padlock shut.' },
    { title: '4. Try-Start Zero Energy', instruction: 'Press green START to verify 0.0 kW / 0.0 bar zero stored energy on SCADA HMI.' },
  ];

  const update = (stepIndex: number, stepProgress: number) => {
    const p = easeInOut(stepProgress);
    if (stepIndex === 0) {
      estopCap.position.z = lerp(0.06, 0.025, p);
      interlockLever.rotation.z = 0;
      hasp.visible = false;
      padlockGroup.visible = false;
      leftHand.group.position.set(-0.62, -0.26, lerp(0.75, 0.52, p));
      leftHand.group.rotation.set(0, Math.PI, 0);
      leftHand.setGrip(0.4);
      rightHand.group.position.set(1.3, -0.5, 0.7);
      rightHand.setGrip(0.2);
    } else if (stepIndex === 1) {
      estopCap.position.z = 0.025;
      interlockLever.rotation.z = lerp(0, -Math.PI / 2, p);
      hasp.visible = false;
      padlockGroup.visible = false;
      leftHand.group.position.set(-1.3, -0.5, 0.7);
      rightHand.group.position.set(0.55, 0.18, 0.56);
      rightHand.group.rotation.set(0, Math.PI, -p * Math.PI * 0.45);
      rightHand.setGrip(0.95);
    } else if (stepIndex === 2) {
      estopCap.position.z = 0.025;
      interlockLever.rotation.z = -Math.PI / 2;
      hasp.visible = true;
      padlockGroup.visible = true;
      padlockGroup.position.set(0.55, lerp(-0.72, -0.4, p), lerp(0.65, 0.39, p));
      leftHand.group.position.set(0.32, -0.14, 0.58);
      leftHand.group.rotation.set(0, Math.PI + 0.3, 0);
      leftHand.setGrip(0.85);
      rightHand.group.position.set(0.62, padlockGroup.position.y - 0.05, padlockGroup.position.z + 0.22);
      rightHand.group.rotation.set(0, Math.PI - 0.2, 0);
      rightHand.setGrip(0.95);
    } else {
      estopCap.position.z = 0.025;
      interlockLever.rotation.z = -Math.PI / 2;
      hasp.visible = true;
      padlockGroup.visible = true;
      padlockGroup.position.set(0.55, -0.4, 0.39);
      startBtn.position.z = lerp(0.3, 0.275, Math.sin(p * Math.PI));
      leftHand.group.position.set(-0.14, -0.26, lerp(0.68, 0.5, Math.sin(p * Math.PI)));
      leftHand.group.rotation.set(0, Math.PI, 0);
      leftHand.setGrip(0.5);
      rightHand.group.position.set(1.25, -0.45, 0.7);
      rightHand.setGrip(0.2);
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'hmi', label: 'SCADA Zero-Energy HMI', description: 'Verify 0.0 kW and 0.0 bar on the live HMI before opening guard doors.', anchorObject: hmi, side: 'left', slotIndex: 0, color: '#38bdf8' },
    { id: 'estop', label: 'Red Mushroom E-STOP', description: 'Press first to cut power before mechanical isolation.', anchorObject: estopGroup, side: 'left', slotIndex: 1, color: '#ef4444' },
    { id: 'interlock', label: 'Yellow Rotary Interlock', description: 'Twist 90° clockwise to OFF/ISOLATED to expose the lockout hasp slot.', anchorObject: interlockLever, side: 'right', slotIndex: 0, color: '#facc15' },
    { id: 'padlock', label: 'Personal Red LOTO Padlock', description: 'One Man, One Lock — keep your personal key in your pocket until clear.', anchorObject: padlockGroup, side: 'right', slotIndex: 1, color: '#fb7185' },
  ];

  update(0, 0.5);

  return {
    presetKey: 'loto_panel',
    root,
    cameraPos: [0.2, 0.45, 3.6],
    cameraTarget: [0, 0, 0.1],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

// ===== SCENE 5: ATLAS COPCO TEX 280PE PNEUMATIC JACKHAMMER (WITH CAD EDGES & POINTER!) =====
function buildJackhammerScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.26 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.35 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.25, roughness: 0.38 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.88, roughness: 0.22 });

  const rockSlab = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.25, 0.16, 24),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.92 }),
  );
  rockSlab.position.set(0, -1.28, 0);
  rockSlab.receiveShadow = true;
  addCadLineEdges(rockSlab, 0x0f172a, 0.35);
  root.add(rockSlab);

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.08, 20), yellowMat);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0, 1.05, 0);
  addCadLineEdges(handle, 0x0f172a, 0.3);
  root.add(handle);

  const triggerBtn = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.055, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 }),
  );
  triggerBtn.position.set(0.24, 0.98, 0.02);
  addCadLineEdges(triggerBtn);
  root.add(triggerBtn);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 1.05, 28), steelMat);
  body.position.set(0, 0.32, 0);
  body.castShadow = true;
  addCadLineEdges(body, 0x0f172a, 0.4);
  root.add(body);

  for (let i = 0; i < 5; i++) {
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.035, 24), darkMetal);
    fin.position.set(0, 0.65 - i * 0.14, 0);
    root.add(fin);
  }

  const swivel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.32, 16), brassMat);
  swivel.rotation.z = Math.PI / 2;
  swivel.position.set(0.32, 0.62, 0);
  addCadLineEdges(swivel);
  root.add(swivel);

  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.14), yellowMat);
  latch.position.set(0.16, -0.32, 0.06);
  addCadLineEdges(latch);
  root.add(latch);

  const chisel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.015, 0.95, 12), steelMat);
  chisel.position.set(0, -0.82, 0);
  addCadLineEdges(chisel, 0x0f172a, 0.4);
  root.add(chisel);

  const jackPtr = createStepPointer(0x38bdf8);
  disposables.push(jackPtr);
  root.add(jackPtr.group);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Air Swivel & Whip Check', instruction: 'Confirm 6.0 bar line pressure at brass swivel, bleed water trap & lock whip-check cable.' },
    { title: '2. Front Retainer Latch', instruction: 'Flip the front yellow steel retainer latch cleanly to ensure hex chisel collar is locked.' },
    { title: '3. HAPS Trigger & Grip', instruction: 'Grip vibration-damped yellow HAPS T-handle firmly with both hands and squeeze red throttle lever.' },
  ];

  const wp = new THREE.Vector3();
  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    if (stepIndex === 0) {
      latch.rotation.z = 0;
      swivel.getWorldPosition(wp);
      wp.y += 0.16;
      jackPtr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 1) {
      latch.rotation.z = Math.sin(p * Math.PI) * 0.65;
      latch.getWorldPosition(wp);
      wp.y += 0.16;
      jackPtr.aimAt(wp, elapsedSec, 'top');
    } else {
      latch.rotation.z = 0;
      triggerBtn.getWorldPosition(wp);
      wp.y += 0.16;
      jackPtr.aimAt(wp, elapsedSec, 'top');
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'haps', label: 'Yellow HAPS T-Handle & Trigger', description: 'Keep both hands firmly on vibration-damped grip when squeezing the red air trigger.', anchorObject: triggerBtn, side: 'left', slotIndex: 0, color: '#facc15' },
    { id: 'swivel', label: 'Brass Air Inlet Swivel', description: 'Check whip-check cable & bleed upstream water trap to prevent exhaust icing.', anchorObject: swivel, side: 'right', slotIndex: 0, color: '#f59e0b' },
    { id: 'latch', label: 'Front Retainer Latch', description: 'Secures the hex moil-point chisel collar inside the front head.', anchorObject: latch, side: 'right', slotIndex: 1, color: '#38bdf8' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'jackhammer',
    root,
    cameraPos: [0.45, 0.55, 3.6],
    cameraTarget: [0, 0.0, 0],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

// =========================================================================
// SCENE 5: WORKING AT HEIGHT — FULL-BODY HARNESS & 100% DOUBLE-LANYARD TIE-OFF
// =========================================================================
function buildWorkingAtHeightScene(): BuiltProceduralScene {
  const root = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.78, roughness: 0.3 });
  const yellowRailMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.35, roughness: 0.35 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.22 });
  const harnessYellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.08, roughness: 0.65 });
  const harnessBlackMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.12, roughness: 0.72 });
  const hookSteelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.18 });
  const shockPackMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.1, roughness: 0.55 });
  const torsoMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.15, roughness: 0.75 });

  // Elevated steel catwalk grating deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 1.8), steelMat);
  deck.position.set(0, -1.15, 0);
  deck.receiveShadow = true;
  root.add(deck);

  // Yellow toe-board & left guardrail post (showing protected vs open edge)
  const toeBoard = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.06), yellowRailMat);
  toeBoard.position.set(0, -1.0, -0.86);
  root.add(toeBoard);

  // Overhead horizontal rated steel lifeline & stanchions
  for (const sx of [-1.65, 1.65]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.75, 16), steelMat);
    post.position.set(sx, 0.22, -0.78);
    root.add(post);
  }
  const lifeline = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 3.3, 18), cableMat);
  lifeline.rotation.z = Math.PI / 2;
  lifeline.position.set(0, 1.38, -0.78);
  root.add(lifeline);

  const anchorRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 14, 28), yellowRailMat);
  anchorRing.position.set(0.18, 1.32, -0.78);
  root.add(anchorRing);

  // Torso harness mannequin stand showing Full-Body Harness + Dorsal D-Ring + Shock Pack
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.72, 10, 20), torsoMat);
  torso.position.set(0, -0.1, 0.25);
  root.add(torso);

  for (const sx of [-0.16, 0.16]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.92, 0.72), harnessYellowMat);
    strap.position.set(sx, -0.05, 0.25);
    root.add(strap);
  }
  const chestBelt = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.74), harnessBlackMat);
  chestBelt.position.set(0, 0.02, 0.25);
  root.add(chestBelt);

  const dorsalRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 12, 24), hookSteelMat);
  dorsalRing.position.set(0, 0.28, -0.12);
  root.add(dorsalRing);

  const shockPack = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.08), shockPackMat);
  shockPack.position.set(0, 0.44, -0.2);
  root.add(shockPack);

  // Animated Double-Lanyard Leg 1 (clips to overhead lifeline anchor ring)
  const hook1Group = new THREE.Group();
  const hookBody = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 12, 22, Math.PI * 1.45), hookSteelMat);
  hookBody.rotation.z = -0.4;
  hook1Group.add(hookBody);
  const hookGate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.03), yellowRailMat);
  hookGate.position.set(0.07, -0.02, 0);
  hook1Group.add(hookGate);
  const lanyard1 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.78, 12), harnessYellowMat);
  lanyard1.position.set(0, -0.42, 0.14);
  lanyard1.rotation.x = 0.3;
  hook1Group.add(lanyard1);
  hook1Group.position.set(0.18, 0.86, -0.45);
  root.add(hook1Group);

  // Secondary Lanyard Hook 2 (backup 100% tie-off leg)
  const hook2 = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 12, 22, Math.PI * 1.45), hookSteelMat);
  hook2.position.set(-0.34, 0.94, -0.58);
  root.add(hook2);

  // Articulated safety-gloved hands
  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group, rightHand.group);

  const steps: ProcedureStepInfo[] = [
    {
      title: '1. Inspect Harness Webbing & Shock Pack',
      instruction: 'Check yellow harness straps for cuts/fraying and confirm the red energy-absorber pack is intact and undeployed.',
    },
    {
      title: '2. Verify Dorsal D-Ring & Snug Fit',
      instruction: 'Confirm dorsal D-ring sits centered between shoulder blades with snug two-finger chest and leg strap tension.',
    },
    {
      title: '3. Clip Scaffold Hook #1 Above Shoulder',
      instruction: 'Lift double-lanyard steel scaffold hook and snap the self-locking gate securely onto the overhead rated lifeline.',
    },
    {
      title: '4. Maintain 100% Double-Lanyard Tie-Off',
      instruction: 'Never unclip Hook #1 until Hook #2 is locked onto the next anchor; verify drop-zone barricade below catwalk.',
    },
  ];

  const update = (stepIndex: number, stepProgress: number) => {
    const p = easeInOut(stepProgress);
    if (stepIndex === 0) {
      hook1Group.position.set(0.18, 0.75, -0.35);
      hookGate.rotation.z = 0;
      leftHand.group.position.set(-0.24, 0.42, lerp(-0.08, -0.18, Math.sin(p * Math.PI)));
      leftHand.group.rotation.set(0.3, 0.4, 0);
      leftHand.setGrip(0.75);
      rightHand.group.position.set(0.24, 0.08, 0.56);
      rightHand.group.rotation.set(-0.2, -0.5, 0);
      rightHand.setGrip(0.8);
    } else if (stepIndex === 1) {
      hook1Group.position.set(0.18, 0.85, -0.42);
      leftHand.group.position.set(-0.18, 0.28, -0.26);
      leftHand.group.rotation.set(0.5, 0.2, 0);
      leftHand.setGrip(0.9);
      rightHand.group.position.set(0.18, 0.28, -0.26);
      rightHand.group.rotation.set(0.5, -0.2, 0);
      rightHand.setGrip(0.9);
    } else if (stepIndex === 2) {
      hook1Group.position.set(0.18, lerp(0.85, 1.28, p), lerp(-0.42, -0.78, p));
      hookGate.rotation.z = p > 0.35 && p < 0.85 ? -0.45 : 0;
      rightHand.group.position.set(0.28, lerp(0.78, 1.22, p), lerp(-0.34, -0.68, p));
      rightHand.group.rotation.set(0.2, -0.4, 0);
      rightHand.setGrip(0.95);
      leftHand.group.position.set(-0.32, 0.88, -0.52);
      leftHand.group.rotation.set(0.2, 0.4, 0);
      leftHand.setGrip(0.85);
    } else {
      hook1Group.position.set(0.18, 1.28, -0.78);
      hookGate.rotation.z = 0;
      hook2.position.set(-0.34, lerp(0.96, 1.32, Math.sin(p * Math.PI * 0.5)), lerp(-0.58, -0.78, Math.sin(p * Math.PI * 0.5)));
      leftHand.group.position.set(-0.42, lerp(0.92, 1.28, Math.sin(p * Math.PI * 0.5)), lerp(-0.48, -0.68, Math.sin(p * Math.PI * 0.5)));
      leftHand.setGrip(0.95);
      rightHand.group.position.set(0.32, 1.22, -0.68);
      rightHand.setGrip(0.9);
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'lifeline', label: 'Overhead Rated Lifeline', description: 'Attach scaffold hooks above shoulder height to minimise free-fall arrest distance.', anchorObject: anchorRing, side: 'right', slotIndex: 0, color: '#eab308' },
    { id: 'hook1', label: 'Double-Lanyard Scaffold Hook', description: 'Self-locking gate — maintain 100% tie-off at all times above 1.8 metres.', anchorObject: hook1Group, side: 'right', slotIndex: 1, color: '#38bdf8' },
    { id: 'shock', label: 'Red Energy-Absorber Pack', description: 'Inspect before use — tear-webbing pack must be intact and undeployed.', anchorObject: shockPack, side: 'left', slotIndex: 0, color: '#ef4444' },
    { id: 'dorsal', label: 'Full-Body Harness Dorsal D-Ring', description: 'Must sit snugly centered between shoulder blades (IS 3521 / EN 361).', anchorObject: dorsalRing, side: 'left', slotIndex: 1, color: '#22c55e' },
  ];

  update(0, 0.5);

  return {
    presetKey: 'working_at_height',
    root,
    cameraPos: [0.6, 0.75, 3.8],
    cameraTarget: [0, 0.2, -0.2],
    callouts,
    steps,
    update,
    dispose: () => {},
  };
}

// ===== SCENE 7: PRIMARY JAW CRUSHER (CR-04) & FEEDER CONVEYOR DAILY OPERATIONS =====
function buildJawCrusherScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const hmiTex = createHmiScreenTexture();
  const gaugeTex = createPressureGaugeTexture();
  const concreteTex = createConcreteTexture();
  const stepPtr = createStepPointer(0x38bdf8);
  disposables.push(hmiTex, gaugeTex, concreteTex, stepPtr);
  root.add(stepPtr.group);

  // Clean CAD Industrial Floor Pad
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 0.14, 4.4),
    new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.88, metalness: 0.08 }),
  );
  floor.position.set(0.15, -1.02, -0.15);
  floor.receiveShadow = true;
  root.add(floor);

  const cadSteel = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.34 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.32 });
  const cabinetMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.38, roughness: 0.42 });
  const trimSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.38 });
  const guardYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.32, roughness: 0.36 });
  const flywheelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.82, roughness: 0.28 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.28, roughness: 0.25 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, metalness: 0.28, roughness: 0.25 });

  // ===== LEFT-CENTER: PRIMARY JAW CRUSHER CR-04 (MATCHING bp_jaw_crusher.jpg!) =====
  const crusherGroup = new THREE.Group();
  crusherGroup.position.set(-0.92, -0.12, -0.35);

  // Structural Open H-Beam Skid Frame + 4 Anchor Pads
  [
    [-0.65, -0.45],
    [0.65, -0.45],
    [-0.65, 0.45],
    [0.65, 0.45],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.86, 0.11), darkSteel);
    leg.position.set(lx, -0.4, lz);
    leg.castShadow = true;
    addCadLineEdges(leg);
    crusherGroup.add(leg);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), trimSteel);
    pad.position.set(lx, -0.81, lz);
    addCadLineEdges(pad);
    crusherGroup.add(pad);
  });
  [-0.45, 0.45].forEach((bz) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.1, 0.1), darkSteel);
    rail.position.set(0, -0.02, bz);
    addCadLineEdges(rail);
    crusherGroup.add(rail);
  });

  // Ribbed Steel Jaw Crusher Housing (Open Top & Front Ribbed Casting)
  const backJawWall = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.82, 0.14), cadSteel);
  backJawWall.position.set(0, 0.36, -0.38);
  addCadLineEdges(backJawWall);
  crusherGroup.add(backJawWall);

  [-0.46, 0.46].forEach((sx) => {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.82, 0.88), cadSteel);
    sideWall.position.set(sx, 0.36, 0);
    sideWall.castShadow = true;
    addCadLineEdges(sideWall);
    crusherGroup.add(sideWall);
  });

  const frontRibBox = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.72, 0.2), cadSteel);
  frontRibBox.position.set(0, 0.25, 0.36);
  addCadLineEdges(frontRibBox);
  crusherGroup.add(frontRibBox);
  for (let r = 0; r < 4; r++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.055, 0.08), trimSteel);
    rib.position.set(0, 0.0 + r * 0.18, 0.48);
    addCadLineEdges(rib);
    crusherGroup.add(rib);
  }

  // Corrugated Fixed Jaw + Oscillating Swing Jaw Plate
  const fixedJaw = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.62, 0.09), trimSteel);
  fixedJaw.position.set(0, 0.38, -0.25);
  addCadLineEdges(fixedJaw);
  crusherGroup.add(fixedJaw);

  const swingJaw = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.1), darkSteel);
  swingJaw.position.set(0, 0.38, 0.15);
  addCadLineEdges(swingJaw);
  crusherGroup.add(swingJaw);

  // Flared Trapezoidal Steel Ore Feed Hopper + Vertical Stiffener Ribs [Callout 1]
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.46, 0.56, 4), cadSteel);
  hopper.rotation.y = Math.PI / 4;
  hopper.position.set(0, 1.02, 0);
  hopper.castShadow = true;
  addCadLineEdges(hopper);
  crusherGroup.add(hopper);

  const hopperCollar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.06, 1.16), trimSteel);
  hopperCollar.position.set(0, 1.3, 0);
  addCadLineEdges(hopperCollar);
  crusherGroup.add(hopperCollar);

  const oreRocks: THREE.Mesh[] = [];
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.92, metalness: 0.08 });
  [[-0.18, 1.02, 0], [0.16, 1.08, 0.06], [0, 0.96, -0.14]].forEach(([rx, ry, rz]) => {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), rockMat);
    r.position.set(rx, ry, rz);
    crusherGroup.add(r);
    oreRocks.push(r);
  });

  // Twin Large Spoked Industrial Flywheels (Left & Right Shaft Ends)
  const leftFlywheel = createSpokedFlywheel(0.46, 0.14, flywheelMat, darkSteel);
  leftFlywheel.rotation.y = Math.PI / 2;
  leftFlywheel.position.set(-0.62, 0.34, 0.0);
  crusherGroup.add(leftFlywheel);

  const rightFlywheel = createSpokedFlywheel(0.46, 0.14, flywheelMat, darkSteel);
  rightFlywheel.rotation.y = Math.PI / 2;
  rightFlywheel.position.set(0.62, 0.34, 0.0);
  crusherGroup.add(rightFlywheel);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.44, 16), cadSteel);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(0, 0.34, 0);
  crusherGroup.add(shaft);

  // 3-Sided Yellow Wire-Mesh Pinch-Point Guard Cage [Callout 2]
  const cageGroup = new THREE.Group();
  const cageLeft = createWireMeshGuardPanel(1.36, 1.24, guardYellow);
  cageLeft.rotation.y = Math.PI / 2;
  cageLeft.position.set(-0.92, -0.08, 0.02);
  cageGroup.add(cageLeft);

  const cageFront = createWireMeshGuardPanel(1.84, 1.24, guardYellow);
  cageFront.position.set(0, -0.08, 0.7);
  cageGroup.add(cageFront);

  const cageRight = createWireMeshGuardPanel(1.36, 1.24, guardYellow);
  cageRight.rotation.y = Math.PI / 2;
  cageRight.position.set(0.92, -0.08, 0.02);
  cageGroup.add(cageRight);
  crusherGroup.add(cageGroup);
  root.add(crusherGroup);

  // ===== BACK-RIGHT: INCLINED TRUSS FEEDER CONVEYOR CV-12 =====
  const convGroup = new THREE.Group();
  convGroup.position.set(1.32, 0.24, -1.22);
  convGroup.rotation.set(0.18, -0.48, 0.22);

  const convSideL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 2.35), cadSteel);
  convSideL.position.set(-0.26, 0, 0);
  addCadLineEdges(convSideL);
  convGroup.add(convSideL);
  const convSideR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 2.35), cadSteel);
  convSideR.position.set(0.26, 0, 0);
  addCadLineEdges(convSideR);
  convGroup.add(convSideR);

  const convBelt = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 2.32), trimSteel);
  convBelt.position.set(0, 0.04, 0);
  addCadLineEdges(convBelt);
  convGroup.add(convBelt);

  const conveyorRollers: THREE.Mesh[] = [];
  for (let ri = -4; ri <= 4; ri++) {
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.56, 12), guardYellow);
    roller.rotation.z = Math.PI / 2;
    roller.position.set(0, -0.04, ri * 0.25);
    convGroup.add(roller);
    conveyorRollers.push(roller);
  }
  root.add(convGroup);

  // A-Frame Support Leg Under Tail of Conveyor CV-12
  const convStand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.48, 0.09), cadSteel);
  convStand.position.set(1.98, -0.22, -1.68);
  addCadLineEdges(convStand);
  root.add(convStand);
  const convFoot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.26), trimSteel);
  convFoot.position.set(1.98, -0.94, -1.68);
  addCadLineEdges(convFoot);
  root.add(convFoot);

  // ===== FOREGROUND RIGHT: MULTI-PART OPERATOR CONTROL STATION CABINET [Callouts 3, 4, 5, 6] =====
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(1.12, -0.18, 0.55);
  consoleGroup.rotation.y = -0.38;

  // Main Tall Steel Enclosure
  const cabinetBase = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.52), cabinetMat);
  cabinetBase.position.set(0, -0.32, 0);
  cabinetBase.castShadow = true;
  addCadLineEdges(cabinetBase);
  consoleGroup.add(cabinetBase);

  const cabinetPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.1, 0.56), trimSteel);
  cabinetPlinth.position.set(0, -0.81, 0);
  addCadLineEdges(cabinetPlinth);
  consoleGroup.add(cabinetPlinth);

  const upperPod = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.68, 0.44), cabinetMat);
  upperPod.position.set(0, 0.48, -0.03);
  upperPod.castShadow = true;
  addCadLineEdges(upperPod);
  consoleGroup.add(upperPod);

  // Angled Sloped Control Desk Shelf (Front)
  const deskShelf = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.38), cabinetMat);
  deskShelf.position.set(0, 0.14, 0.24);
  deskShelf.rotation.x = 0.34;
  deskShelf.castShadow = true;
  addCadLineEdges(deskShelf);
  consoleGroup.add(deskShelf);

  // [Callout 3] SCADA HMI Screen + Brass 45-65 bar Gauge on Upper Panel
  const hmiFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.03), trimSteel);
  hmiFrame.position.set(-0.15, 0.5, 0.195);
  addCadLineEdges(hmiFrame);
  consoleGroup.add(hmiFrame);

  const hmiScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), new THREE.MeshBasicMaterial({ map: hmiTex }));
  hmiScreen.position.set(-0.15, 0.5, 0.212);
  consoleGroup.add(hmiScreen);

  const gaugeRing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 24), new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.22 }));
  gaugeRing.rotation.x = Math.PI / 2;
  gaugeRing.position.set(0.24, 0.52, 0.2);
  consoleGroup.add(gaugeRing);
  const gaugeFace = new THREE.Mesh(new THREE.CircleGeometry(0.095, 24), new THREE.MeshBasicMaterial({ map: gaugeTex }));
  gaugeFace.position.set(0.24, 0.52, 0.222);
  consoleGroup.add(gaugeFace);

  // [Callout 4] Red Emergency Stop Mushroom Button (Sloped Desk Left-Center)
  const estopCollar = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.03, 0.17), guardYellow);
  estopCollar.position.set(-0.08, 0.23, 0.27);
  estopCollar.rotation.x = 0.34;
  addCadLineEdges(estopCollar);
  consoleGroup.add(estopCollar);

  const estopBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.052, 0.07, 24), redMat);
  estopBtn.position.set(-0.08, 0.27, 0.285);
  estopBtn.rotation.x = 0.34;
  addCadLineEdges(estopBtn);
  consoleGroup.add(estopBtn);

  // [Callout 5] Green Pre-Start Warning Horn & Start Button (Desk Right + Lower Front)
  const startBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.055, 20), greenMat);
  startBtn.position.set(0.2, 0.24, 0.27);
  startBtn.rotation.x = 0.34;
  addCadLineEdges(startBtn);
  consoleGroup.add(startBtn);

  const hornBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.045, 20), greenMat);
  hornBtn.rotation.x = Math.PI / 2;
  hornBtn.position.set(0.2, -0.06, 0.268);
  addCadLineEdges(hornBtn);
  consoleGroup.add(hornBtn);

  // Pre-Start Flashing Warning Beacon on Top of Cabinet
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.3, roughness: 0.2 });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 20), beaconMat);
  beacon.position.set(0, 0.89, -0.02);
  consoleGroup.add(beacon);

  // [Callout 6] Side Main MCC Lockout Rotary Isolator Box + Hanging Padlock Clasp
  const lotoBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, 0.28), cabinetMat);
  lotoBox.position.set(0.57, 0.36, -0.02);
  addCadLineEdges(lotoBox);
  consoleGroup.add(lotoBox);

  const rotaryHandle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.055), redMat);
  rotaryHandle.position.set(0.69, 0.38, 0.02);
  rotaryHandle.rotation.x = 0.3;
  addCadLineEdges(rotaryHandle);
  consoleGroup.add(rotaryHandle);

  const lotoLockBody = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.06), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35 }));
  lotoLockBody.position.set(0.69, 0.24, 0.02);
  addCadLineEdges(lotoLockBody);
  consoleGroup.add(lotoLockBody);

  root.add(consoleGroup);

  // Interactive Steps Matching bp_jaw_crusher.jpg Callouts 1..6 + Pointing to Active Controls!
  const steps: ProcedureStepInfo[] = [
    { title: '1. Mesh Guard & Hopper', instruction: 'Inspect yellow pinch-point wire-mesh cage bolts, twin flywheels, and verify Jaw Crusher CR-04 hopper is clear.' },
    { title: '2. HMI & 56 bar Gauge', instruction: 'Check SCADA HMI display and hydraulic gauge inside green 45–65 bar arc before energizing drive.' },
    { title: '3. Green Horn & Start', instruction: 'Press Green Pre-Start Warning Horn for 10s, then press Green Start (starts CV-12 conveyor then CR-04).' },
    { title: '4. Red Emergency Stop', instruction: 'Hit Red E-Stop mushroom immediately on bridged boulder jam or abnormal noise — NEVER reach into hopper.' },
    { title: '5. Main MCC Lockout', instruction: 'Rotate the side Main MCC Isolator to OFF and apply One-Man-One-Lock padlock before any maintenance.' },
  ];

  const wp = new THREE.Vector3();
  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    const running = stepIndex === 2;
    swingJaw.rotation.x = running ? Math.sin(elapsedSec * 12) * 0.16 : 0.03;
    leftFlywheel.rotation.x = running ? elapsedSec * 6.2 : 0;
    rightFlywheel.rotation.x = running ? elapsedSec * 6.2 : 0;
    conveyorRollers.forEach((rl) => {
      if (running) rl.rotation.x = elapsedSec * 5;
    });
    oreRocks.forEach((r, i) => {
      r.position.y = (0.98 + i * 0.05) + (running ? Math.sin(elapsedSec * 10 + i * 2) * 0.03 : 0);
    });
    beaconMat.emissiveIntensity = running ? 0.6 + Math.abs(Math.sin(elapsedSec * 10)) * 2.2 : 0.25;

    // Reset button strokes & switch state cleanly
    startBtn.position.y = stepIndex === 2 ? lerp(0.24, 0.215, Math.sin(p * Math.PI)) : 0.24;
    estopBtn.position.y = stepIndex === 3 ? lerp(0.27, 0.24, Math.sin(p * Math.PI)) : 0.27;
    rotaryHandle.rotation.x = stepIndex === 4 ? lerp(0.3, -1.05, p) : 0.3;

    if (stepIndex === 0) {
      cageGroup.updateWorldMatrix(true, false);
      wp.set(-0.92, 0.58, 0.35);
      stepPtr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 1) {
      hmiScreen.getWorldPosition(wp);
      wp.y += 0.24;
      stepPtr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 2) {
      startBtn.getWorldPosition(wp);
      wp.y += 0.14;
      stepPtr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 3) {
      estopBtn.getWorldPosition(wp);
      wp.y += 0.16;
      stepPtr.aimAt(wp, elapsedSec, 'top');
    } else {
      rotaryHandle.getWorldPosition(wp);
      wp.y += 0.18;
      stepPtr.aimAt(wp, elapsedSec, 'top');
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'crusher_hopper', label: '1. Ore Feed Hopper & Jaws', description: 'NO-GO: Never reach into Jaw Crusher CR-04 hopper or clear jammed rock while energized.', anchorObject: hopper, side: 'left', slotIndex: 0, color: '#38bdf8' },
    { id: 'flywheel_guard', label: '2. Yellow Mesh Guard Cage', description: '3-sided wire-mesh pinch-point barrier protecting twin spoked flywheels; must remain bolted.', anchorObject: cageLeft, side: 'left', slotIndex: 1, color: '#facc15' },
    { id: 'scada_gauge', label: '3. SCADA HMI & 45–65 bar', description: 'Confirm hydraulic pressure gauge needle sits in green 45–65 bar band before pressing Start.', anchorObject: hmiScreen, side: 'right', slotIndex: 0, color: '#22c55e' },
    { id: 'estop_btn', label: '4. Red E-Stop Mushroom', description: 'Press Red E-Stop immediately on jam/abnormal grinding; paired with conveyor trip pull-cord.', anchorObject: estopBtn, side: 'right', slotIndex: 1, color: '#ef4444' },
    { id: 'start_btn', label: '5. Green Horn & Start', description: 'Sound 10s pre-start warning horn first, then start Feeder Conveyor CV-12 and Crusher CR-04.', anchorObject: startBtn, side: 'right', slotIndex: 2, color: '#16a34a' },
    { id: 'mcc_isolator', label: '6. Main MCC Lockout', description: 'Turn rotary disconnect OFF and lock personal padlock clasp before touching guards or hopper.', anchorObject: rotaryHandle, side: 'right', slotIndex: 3, color: '#f97316' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'jaw_crusher',
    root,
    cameraPos: [0.35, 1.55, 4.45],
    cameraTarget: [0.08, -0.08, -0.15],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * 7. HEAD-TO-TOE MINING SAFETY GEAR (PPE DONNING & FIT CHECK · VSI-PPE-SOP-01)
 * Full PBR operator figure + articulated hands showing Step 1 (Hard Hat + Chinstrap),
 * Step 2 (Safety Goggles, N95 Seal & NRR-32 Ear Muffs), Step 3 (Hi-Vis Reflective Vest & Cut-Resistant Gloves),
 * and Step 4 (Steel-Toe Boots & 360° Green Safety Scan).
 */
function buildPpeSafetyGearScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const floorTex = createConcreteTexture();
  disposables.push(floorTex);
  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.15, 0.08, 40),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85, metalness: 0.05 }),
  );
  floor.position.set(0, -1.24, 0);
  floor.receiveShadow = true;
  root.add(floor);

  const safeRingMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 0.4,
    roughness: 0.35,
  });
  const safeRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.028, 12, 48), safeRingMat);
  safeRing.rotation.x = Math.PI / 2;
  safeRing.position.set(0, -1.19, 0);
  root.add(safeRing);

  // Clean mannequin torso & limbs (dark industrial coverall base)
  const coverallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82, metalness: 0.06 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd19a72, roughness: 0.68, metalness: 0.02 });
  const yellowHelmetMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.24, metalness: 0.14 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0xbef264, emissive: 0x84cc16, emissiveIntensity: 0.16, roughness: 0.55 });
  const silverStripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.85, roughness: 0.15, emissive: 0x94a3b8, emissiveIntensity: 0.2 });
  const redMuffMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28, metalness: 0.12 });
  const blackRubberMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72, metalness: 0.18 });
  const gloveGripMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.52, metalness: 0.08 });
  const steelCapMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.22 });

  const worker = new THREE.Group();
  root.add(worker);

  // Legs + Steel-Toe Boots
  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.1, 0.96, 18), coverallMat);
  legL.position.set(-0.18, -0.58, 0);
  legL.castShadow = true;
  worker.add(legL);
  const legR = legL.clone();
  legR.position.x = 0.18;
  worker.add(legR);

  const bootsGroup = new THREE.Group();
  [-0.18, 0.18].forEach((bx) => {
    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.11, 0.24, 18), blackRubberMat);
    bootShaft.position.set(bx, -1.07, 0);
    bootShaft.castShadow = true;
    bootsGroup.add(bootShaft);
    const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.13, 0.34), blackRubberMat);
    bootFoot.position.set(bx, -1.14, 0.08);
    bootFoot.castShadow = true;
    bootsGroup.add(bootFoot);
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), steelCapMat);
    toeCap.position.set(bx, -1.16, 0.2);
    toeCap.scale.set(0.95, 0.75, 0.9);
    bootsGroup.add(toeCap);
  });
  worker.add(bootsGroup);

  // Torso + Hi-Vis Reflective Vest
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.23, 0.82, 24), coverallMat);
  torso.position.set(0, 0.26, 0);
  torso.castShadow = true;
  worker.add(torso);

  const vestGroup = new THREE.Group();
  const vestBody = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.255, 0.74, 24), vestMat);
  vestBody.position.set(0, 0.27, 0);
  vestBody.castShadow = true;
  vestGroup.add(vestBody);
  [-0.08, 0.12].forEach((hy) => {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.312, 0.29, 0.065, 24), silverStripeMat);
    band.position.set(0, 0.22 + hy, 0);
    vestGroup.add(band);
  });
  [-0.15, 0.15].forEach((sx) => {
    const vStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.56), silverStripeMat);
    vStripe.position.set(sx, 0.44, 0);
    vestGroup.add(vStripe);
  });
  worker.add(vestGroup);

  // Arms + Cut-Resistant Gloves
  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.072, 0.68, 16), coverallMat);
  armL.position.set(-0.38, 0.22, 0);
  armL.rotation.z = 0.18;
  worker.add(armL);
  const armR = armL.clone();
  armR.position.x = 0.38;
  armR.rotation.z = -0.18;
  worker.add(armR);

  const glovesGroup = new THREE.Group();
  [-0.46, 0.46].forEach((gx) => {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.072, 0.14, 16), gloveGripMat);
    cuff.position.set(gx, -0.14, 0.03);
    glovesGroup.add(cuff);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), blackRubberMat);
    palm.position.set(gx, -0.22, 0.05);
    palm.scale.set(0.9, 1.15, 0.7);
    glovesGroup.add(palm);
  });
  worker.add(glovesGroup);

  // Neck + Head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.16, 16), skinMat);
  neck.position.set(0, 0.74, 0);
  worker.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 24, 20), skinMat);
  head.position.set(0, 0.96, 0);
  head.scale.set(0.92, 1.08, 0.98);
  head.castShadow = true;
  worker.add(head);

  // Hard Hat + 4-Point Chinstrap (Animates lowering & latching in Step 1!)
  const helmetGroup = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.245, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), yellowHelmetMat);
  dome.position.set(0, 0.04, 0);
  dome.castShadow = true;
  helmetGroup.add(dome);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.38), yellowHelmetMat);
  ridge.position.set(0, 0.25, 0);
  helmetGroup.add(ridge);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.285, 0.025, 24), yellowHelmetMat);
  brim.position.set(0, 0.03, 0.05);
  brim.scale.set(1.0, 1.0, 1.18);
  helmetGroup.add(brim);
  const chinstrap = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.014, 10, 28, Math.PI), blackRubberMat);
  chinstrap.position.set(0, -0.04, 0.04);
  chinstrap.rotation.z = Math.PI;
  chinstrap.rotation.x = 0.25;
  helmetGroup.add(chinstrap);
  helmetGroup.position.set(0, 1.04, 0);
  worker.add(helmetGroup);

  // Safety Goggles + N95 Respirator + Red NRR-32 Ear Muffs (Step 2!)
  const faceGearGroup = new THREE.Group();
  const gogglesMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    roughness: 0.08,
    metalness: 0.05,
    transmission: 0.65,
    transparent: true,
    opacity: 0.85,
  });
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.12), gogglesMat);
  goggles.position.set(0, 1.0, 0.17);
  faceGearGroup.add(goggles);
  const gogglesRim = new THREE.Mesh(new THREE.BoxGeometry(0.335, 0.125, 0.06), blackRubberMat);
  gogglesRim.position.set(0, 1.0, 0.14);
  faceGearGroup.add(gogglesRim);

  const n95 = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 18, 14),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 }),
  );
  n95.position.set(0, 0.87, 0.17);
  n95.scale.set(0.95, 0.82, 0.68);
  faceGearGroup.add(n95);

  // Ear Muffs (Left & Right Red Cups + Top Band)
  [-0.22, 0.22].forEach((ex) => {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.072, 0.075, 18), redMuffMat);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(ex, 0.95, 0);
    faceGearGroup.add(cup);
    const cushion = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.018, 10, 20), blackRubberMat);
    cushion.rotation.y = Math.PI / 2;
    cushion.position.set(ex > 0 ? ex - 0.032 : ex + 0.032, 0.95, 0);
    faceGearGroup.add(cushion);
  });
  worker.add(faceGearGroup);

  // Glowing 360° PPE Verification Scanner Ring (Step 4!)
  const scanRingMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.6,
    transparent: true,
    opacity: 0.78,
  });
  const scanRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.018, 10, 40), scanRingMat);
  scanRing.rotation.x = Math.PI / 2;
  scanRing.visible = false;
  root.add(scanRing);

  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group);
  root.add(rightHand.group);

  const steps: ProcedureStepInfo[] = [
    {
      title: '1. Hard Hat & Chinstrap',
      instruction: 'Inspect yellow hard hat shell for cracks, tighten rear ratchet dial snugly, and buckle the 4-point chinstrap under chin.',
    },
    {
      title: '2. Goggles, N95 & Ear Muffs',
      instruction: 'Seat anti-fog goggles flush, mold the N95 nose clip for a tight breath seal, and clamp NRR-32 ear muffs with zero gaps.',
    },
    {
      title: '3. Hi-Vis Vest & Gloves',
      instruction: 'Zip the fluorescent reflective safety vest fully closed (zero loose edges near belts) and pull on dry cut-resistant gloves.',
    },
    {
      title: '4. Steel-Toe Boots & 360° Check',
      instruction: 'Lace steel-toe safety boots tightly with tucked laces, then run a 10-second head-to-toe buddy check before crossing the entry line.',
    },
  ];

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    worker.rotation.y = stepIndex === 3 ? Math.sin(elapsedSec * 1.1) * 0.55 : Math.sin(elapsedSec * 0.4) * 0.14;
    scanRing.visible = stepIndex === 3;
    if (stepIndex === 3) {
      scanRing.position.y = lerp(-1.12, 1.25, (Math.sin(elapsedSec * 2.2) + 1) * 0.5);
      safeRingMat.emissiveIntensity = 0.7 + Math.abs(Math.sin(elapsedSec * 3.5)) * 0.8;
    } else {
      safeRingMat.emissiveIntensity = 0.25;
    }

    // Step 1: Hard Hat descends & chinstrap locks
    helmetGroup.position.y = stepIndex === 0 ? lerp(1.42, 1.04, p) : 1.04;
    // Step 2: Face gear seats snugly
    faceGearGroup.position.z = stepIndex === 1 ? lerp(0.28, 0, p) : 0;
    // Step 3: Vest reflective highlight pulses
    vestMat.emissiveIntensity = stepIndex === 2 ? 0.25 + Math.abs(Math.sin(elapsedSec * 4)) * 0.45 : 0.12;

    if (stepIndex === 0) {
      leftHand.group.position.set(-0.34, lerp(1.38, 0.92, p), 0.24);
      leftHand.group.rotation.set(0.2, 0.5, -0.2);
      leftHand.setGrip(0.75);
      rightHand.group.position.set(0.34, lerp(1.38, 0.92, p), 0.24);
      rightHand.group.rotation.set(0.2, -0.5, 0.2);
      rightHand.setGrip(0.75);
    } else if (stepIndex === 1) {
      leftHand.group.position.set(-0.36, 0.96, lerp(0.45, 0.2, p));
      leftHand.group.rotation.set(0.15, 0.65, 0);
      leftHand.setGrip(0.55);
      rightHand.group.position.set(0.36, 0.96, lerp(0.45, 0.2, p));
      rightHand.group.rotation.set(0.15, -0.65, 0);
      rightHand.setGrip(0.55);
    } else if (stepIndex === 2) {
      leftHand.group.position.set(-0.22, lerp(0.52, 0.08, p), 0.36);
      leftHand.group.rotation.set(0.1, 0.35, 0);
      leftHand.setGrip(0.65);
      rightHand.group.position.set(0.22, lerp(0.52, 0.08, p), 0.36);
      rightHand.group.rotation.set(0.1, -0.35, 0);
      rightHand.setGrip(0.65);
    } else {
      leftHand.group.position.set(-0.72, -0.22, 0.35);
      leftHand.group.rotation.set(0.1, 0.3, 0);
      leftHand.setGrip(0.25);
      rightHand.group.position.set(0.72, -0.22, 0.35);
      rightHand.group.rotation.set(0.1, -0.3, 0);
      rightHand.setGrip(0.25);
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'ppe_helmet', label: 'Hard Hat + 4-Pt Chinstrap', description: 'Tighten rear ratchet dial level on head and buckle chinstrap snugly (2-finger check).', anchorObject: dome, side: 'left', slotIndex: 0, color: '#facc15' },
    { id: 'ppe_face', label: 'Goggles, N95 & Ear Muffs', description: 'Flush anti-fog eye seal, molded N95 nose clip, and full-seal NRR-32 ear muffs (>85 dB zone).', anchorObject: goggles, side: 'right', slotIndex: 0, color: '#38bdf8' },
    { id: 'ppe_vest', label: 'Hi-Vis Vest & Cut Gloves', description: 'Zip fluorescent vest fully closed so edges cannot snag; dry cut-resistant gloves on hands.', anchorObject: vestBody, side: 'left', slotIndex: 1, color: '#84cc16' },
    { id: 'ppe_boots', label: 'Steel-Toe Boots (360° Check)', description: 'Lace tight to top eyelet, tuck laces inside, and pass 10-second gate buddy check.', anchorObject: bootsGroup, side: 'right', slotIndex: 1, color: '#22c55e' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'ppe_safety_gear',
    root,
    cameraPos: [0.0, 0.35, 3.85],
    cameraTarget: [0.0, 0.05, 0.0],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * 8. CAUSTIC / ACID SPILL CONTAINMENT & PUMP VALVE ISOLATION (VSI-CHEM-SOP-01)
 */
function buildCausticAcidSpillScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const floorTex = createConcreteTexture();
  disposables.push(floorTex);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.14, 3.8),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85, metalness: 0.05 }),
  );
  floor.position.set(0, -0.58, 0);
  floor.receiveShadow = true;
  root.add(floor);

  // Chemical Pump & Flanged Pipe with Red Upstream Isolation Wheel
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.55, roughness: 0.35 });
  const pipeYellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.35, roughness: 0.38 });
  const valveRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.45, roughness: 0.3 });

  const pumpBody = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.72, 24), pumpMat);
  pumpBody.rotation.z = Math.PI / 2;
  pumpBody.position.set(-1.35, -0.14, -0.75);
  pumpBody.castShadow = true;
  root.add(pumpBody);

  const chemPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.9, 20), pipeYellowMat);
  chemPipe.rotation.z = Math.PI / 2;
  chemPipe.position.set(-0.55, 0.12, -0.75);
  chemPipe.castShadow = true;
  root.add(chemPipe);

  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.09, 20), new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 }));
  flange.rotation.z = Math.PI / 2;
  flange.position.set(-0.15, 0.12, -0.75);
  root.add(flange);

  const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 10, 24), valveRedMat);
  valveWheel.position.set(-0.92, 0.42, -0.75);
  valveWheel.rotation.x = Math.PI / 2;
  root.add(valveWheel);

  // Fuming Pale-Amber Caustic/Acid Puddle
  const acidMat = new THREE.MeshPhysicalMaterial({
    color: 0xfde047,
    emissive: 0xca8a04,
    emissiveIntensity: 0.28,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.88,
  });
  const acidPuddle = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.024, 32), acidMat);
  acidPuddle.position.set(-0.12, -0.495, 0.08);
  acidPuddle.scale.set(1.2, 1, 0.82);
  root.add(acidPuddle);

  // Faint Vapor Puffs rising from acid spill
  const vaporMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, transparent: true, opacity: 0.32, roughness: 1 });
  const vapors: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const v = new THREE.Mesh(new THREE.SphereGeometry(0.13 + (i % 3) * 0.04, 12, 10), vaporMat);
    v.position.set(-0.35 + (i % 4) * 0.22, -0.35, -0.05 + Math.floor(i / 4) * 0.25);
    root.add(v);
    vapors.push(v);
  }

  // Steel Floor Drain Grating (Must be blocked FIRST!)
  const drainGrate = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.03, 0.68),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.32 }),
  );
  drainGrate.position.set(1.42, -0.495, 0.42);
  root.add(drainGrate);

  // White Chemical Absorbent Boom Ring + Neutralizer Pads
  const boomMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 });
  const chemBoom = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.085, 14, 36), boomMat);
  chemBoom.rotation.x = Math.PI / 2;
  chemBoom.position.set(-0.12, -0.42, 0.08);
  chemBoom.scale.set(1.15, 0.85, 1);
  root.add(chemBoom);

  const drainBoom = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.78, 10, 16), boomMat);
  drainBoom.rotation.z = Math.PI / 2;
  drainBoom.rotation.y = 0.55;
  drainBoom.position.set(1.04, -0.42, 0.28);
  root.add(drainBoom);

  const padMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
  const pads: THREE.Mesh[] = [];
  [[-0.4, 0.05], [0.05, 0.18], [0.22, -0.1]].forEach(([px, pz]) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.32), padMat);
    pad.position.set(px, -0.48, pz);
    root.add(pad);
    pads.push(pad);
  });

  // Green Emergency Eyewash & Safety Shower Pole
  const showerMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35, metalness: 0.25 });
  const showerPole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.9, 14), showerMat);
  showerPole.position.set(1.85, 0.45, -1.15);
  root.add(showerPole);
  const showerHead = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.16, 16), showerMat);
  showerHead.position.set(1.62, 1.32, -1.15);
  root.add(showerHead);

  // Barricade Cones
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
  [[-1.6, 0.95], [0.45, 1.15], [1.75, 0.95]].forEach(([cx, cz]) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 14), coneMat);
    c.position.set(cx, -0.33, cz);
    root.add(c);
  });

  const leftHand = createGlovedHand('left');
  const rightHand = createGlovedHand('right');
  root.add(leftHand.group);
  root.add(rightHand.group);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Barricade & Chemical PPE', instruction: 'Step back upwind, place cones, confirm Emergency Eyewash/Shower access, and don Tyvek chemical splash suit + face shield + nitrile gloves.' },
    { title: '2. Isolate Pump Valve', instruction: 'If reachable from dry upwind ground in full chemical PPE, turn the red upstream isolation wheel clockwise to stop the flange/seal leak.' },
    { title: '3. Block Drain & Lay Boom', instruction: 'Place chemical-resistant absorbent booms across the floor drain grating FIRST, then encircle the caustic/acid spill tightly.' },
    { title: '4. Neutralize & Log EHS Ticket', instruction: 'Drop chemical neutralizer pads outside-in (never flush with water hose), bag into hazmat drum, and raise EHS Spill + Piping Maintenance ticket.' },
  ];

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    vapors.forEach((v, i) => {
      const cycle = (elapsedSec * 0.65 + i * 0.17) % 1;
      v.position.y = -0.4 + cycle * 0.72;
      v.scale.setScalar(0.6 + cycle * 0.9);
      v.visible = stepIndex < 3 || p < 0.7;
    });

    valveWheel.rotation.z = stepIndex >= 1 ? lerp(0, Math.PI * 2, stepIndex === 1 ? p : 1) : 0;
    drainBoom.visible = stepIndex >= 2;
    drainBoom.position.y = stepIndex === 2 ? lerp(0.35, -0.42, p) : -0.42;
    chemBoom.visible = stepIndex >= 2;
    chemBoom.scale.set(1.15, 0.85, stepIndex === 2 ? lerp(0.2, 1, p) : 1);
    pads.forEach((pad, idx) => {
      pad.visible = stepIndex === 3;
      pad.position.y = stepIndex === 3 ? lerp(0.45, -0.475, clamp01(p * 1.4 - idx * 0.2)) : 0.45;
    });
    acidPuddle.scale.set(stepIndex === 3 ? lerp(1.2, 0.55, p) : 1.2, 1, stepIndex === 3 ? lerp(0.82, 0.38, p) : 0.82);

    if (stepIndex === 0) {
      leftHand.group.position.set(1.2, 0.35, -0.65);
      rightHand.group.position.set(1.55, 0.48, -0.78);
      leftHand.setGrip(0.25);
      rightHand.setGrip(0.25);
    } else if (stepIndex === 1) {
      leftHand.group.position.set(-1.12, 0.48, -0.62);
      rightHand.group.position.set(-0.72, 0.48, -0.62);
      leftHand.setGrip(0.85);
      rightHand.setGrip(0.85);
    } else if (stepIndex === 2) {
      leftHand.group.position.set(0.85, lerp(0.35, -0.25, p), 0.32);
      rightHand.group.position.set(1.22, lerp(0.35, -0.25, p), 0.32);
      leftHand.setGrip(0.85);
      rightHand.setGrip(0.85);
    } else {
      leftHand.group.position.set(-0.35, lerp(0.35, -0.25, p), 0.15);
      rightHand.group.position.set(0.25, lerp(0.35, -0.25, p), 0.1);
      leftHand.setGrip(0.7);
      rightHand.setGrip(0.7);
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'chem_valve', label: 'Pump Flange & Isolator Valve', description: 'Shut upstream red valve ONLY from dry upwind ground while wearing full chemical PPE.', anchorObject: valveWheel, side: 'left', slotIndex: 0, color: '#ef4444' },
    { id: 'chem_boom', label: 'Chemical Boom & Neutralizer', description: 'Block floor grates FIRST, encircle caustic/acid puddle, and drop neutralizer pads outside-in.', anchorObject: drainBoom, side: 'left', slotIndex: 1, color: '#eab308' },
    { id: 'chem_shower', label: 'Eyewash & Safety Shower', description: 'Verify unobstructed emergency shower before entering chemical spill perimeter.', anchorObject: showerHead, side: 'right', slotIndex: 0, color: '#22c55e' },
    { id: 'chem_drain', label: 'Storm / Sump Grate Protected', description: 'Prevent corrosive caustic/acid from entering plant effluent drains — raise EHS + Piping ticket.', anchorObject: drainGrate, side: 'right', slotIndex: 1, color: '#38bdf8' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'caustic_acid_spill',
    root,
    cameraPos: [0.35, 1.85, 3.6],
    cameraTarget: [0.1, -0.15, -0.1],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * 9. MOLTEN METAL SPILL EMERGENCY & ZERO-WATER PROTOCOL (VSI-MOLTEN-SOP-01)
 */
function buildMoltenMetalSpillScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const refractoryFloor = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.16, 4.0),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.92, metalness: 0.08 }),
  );
  refractoryFloor.position.set(0, -0.62, 0);
  refractoryFloor.receiveShadow = true;
  root.add(refractoryFloor);

  // Casthouse Furnace Shell & Tapping Launder Spout
  const furnaceMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.65, roughness: 0.45 });
  const furnace = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.96, 1.65, 24), furnaceMat);
  furnace.position.set(-1.55, 0.22, -0.78);
  furnace.castShadow = true;
  root.add(furnace);

  const launder = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 0.28), furnaceMat);
  launder.position.set(-0.72, 0.02, -0.55);
  launder.rotation.y = -0.35;
  launder.rotation.z = -0.18;
  root.add(launder);

  // Overhead EOT Yellow Crane Girder + Flashing Red STOP Beacon
  const craneBeam = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 0.22, 0.34),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.35 }),
  );
  craneBeam.position.set(0, 1.68, -0.35);
  root.add(craneBeam);

  const craneBeaconMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8, roughness: 0.2 });
  const craneBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.22, 18), craneBeaconMat);
  craneBeacon.position.set(0.3, 1.48, -0.35);
  root.add(craneBeacon);

  // Glowing Incandescent Molten Metal Pool + Sparks
  const moltenMat = new THREE.MeshStandardMaterial({
    color: 0xff6b00,
    emissive: 0xff4500,
    emissiveIntensity: 2.2,
    roughness: 0.18,
    metalness: 0.3,
  });
  const moltenPool = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.0, 0.04, 32), moltenMat);
  moltenPool.position.set(-0.08, -0.52, 0.08);
  moltenPool.scale.set(1.25, 1, 0.85);
  root.add(moltenPool);

  const moltenGlow = new THREE.PointLight(0xff5500, 4.5, 6);
  moltenGlow.position.set(-0.08, -0.05, 0.08);
  root.add(moltenGlow);

  const sparks: THREE.Mesh[] = [];
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), sparkMat);
    root.add(sp);
    sparks.push(sp);
  }

  // Bone-Dry Refractory Sand Containment Berm (Forms around spill in Step 3 — ZERO WATER!)
  const drySandMat = new THREE.MeshStandardMaterial({ color: 0xd6b98c, roughness: 0.96, metalness: 0.02 });
  const sandBerm = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.12, 12, 36), drySandMat);
  sandBerm.rotation.x = Math.PI / 2;
  sandBerm.position.set(-0.08, -0.51, 0.08);
  sandBerm.scale.set(1.22, 0.88, 0.55);
  root.add(sandBerm);

  // Dry Sand Bin + Yellow 15m Safe Zone Exclusion Line
  const sandBin = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.52, 0.62), new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.6 }));
  sandBin.position.set(1.85, -0.28, -0.82);
  root.add(sandBin);
  const sandTop = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.54), drySandMat);
  sandTop.position.set(1.85, 0.0, -0.82);
  root.add(sandTop);

  const barrierLine = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.02, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.25 }),
  );
  barrierLine.position.set(0, -0.53, 1.48);
  root.add(barrierLine);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Clear Casthouse 15m+', instruction: 'Sound Molten Metal Emergency Siren immediately and evacuate all personnel behind the 15m safe exclusion barrier.' },
    { title: '2. Halt Cranes & Tapping', instruction: 'STOP all overhead EOT cranes, forklifts, and furnace/ladle transfers immediately — never move a leaking crucible over floor.' },
    { title: '3. STRICT NO WATER — Dry Sand Only', instruction: 'FATAL STEAM EXPLOSION RISK: Never apply water or foam! Emergency crew uses bone-dry refractory sand/lime berm only.' },
    { title: '4. Alert Control Room & Repair', instruction: 'Keep zone cordoned until solidified and submit Casthouse/Smelter Emergency + Furnace Repair ticket.' },
  ];

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    craneBeaconMat.emissiveIntensity = 0.6 + Math.abs(Math.sin(elapsedSec * 9)) * 2.5;
    moltenMat.emissiveIntensity = stepIndex === 3 ? lerp(2.2, 0.85, p) : 1.8 + Math.sin(elapsedSec * 5) * 0.45;
    moltenGlow.intensity = stepIndex === 3 ? lerp(4.5, 1.5, p) : 4.2 + Math.sin(elapsedSec * 6) * 0.8;

    sparks.forEach((sp, i) => {
      const cyc = (elapsedSec * 1.4 + i * 0.19) % 1;
      const ang = i * 1.7 + elapsedSec;
      sp.position.set(-0.08 + Math.cos(ang) * (0.3 + cyc * 0.55), -0.45 + Math.sin(cyc * Math.PI) * 0.95, 0.08 + Math.sin(ang) * (0.25 + cyc * 0.45));
      sp.visible = stepIndex < 3;
    });

    sandBerm.visible = stepIndex >= 2;
    sandBerm.scale.set(1.22, 0.88, stepIndex === 2 ? lerp(0.08, 0.6, p) : 0.6);
  };

  const callouts: CalloutAnchor[] = [
    { id: 'molten_crane', label: 'HALT Overhead EOT Cranes', description: 'Freeze all overhead crane/ladle movement and furnace tapping immediately.', anchorObject: craneBeacon, side: 'left', slotIndex: 0, color: '#ef4444' },
    { id: 'molten_pool', label: 'Molten Spill · ZERO WATER!', description: 'FATAL RISK: Water turns to steam instantly and causes violent molten metal explosion!', anchorObject: moltenPool, side: 'left', slotIndex: 1, color: '#f97316' },
    { id: 'molten_sand', label: 'Dry Refractory Sand Only', description: 'Aluminized emergency crew builds a bone-dry refractory sand / dry lime containment berm.', anchorObject: sandTop, side: 'right', slotIndex: 0, color: '#eab308' },
    { id: 'molten_line', label: '15m Safe Exclusion Line', description: 'Clear all workers behind barrier and alert Casthouse Control Room + Furnace Repair.', anchorObject: barrierLine, side: 'right', slotIndex: 1, color: '#22c55e' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'molten_metal_spill',
    root,
    cameraPos: [0.4, 1.75, 4.1],
    cameraTarget: [0.0, 0.05, -0.1],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * 10. PIT / RAMP FLOODING & MINE DEWATERING RESPONSE (VSI-FLOOD-SOP-01)
 */
function buildPitRampFloodingScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x785a40, roughness: 0.94, metalness: 0.03 });
  const upperBenchMat = new THREE.MeshStandardMaterial({ color: 0x927052, roughness: 0.9, metalness: 0.03 });

  // Stepped Open-Pit Mine Benches + Sloped Haul Ramp
  const pitBase = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.35, 4.0), rockMat);
  pitBase.position.set(0, -0.82, 0);
  pitBase.receiveShadow = true;
  root.add(pitBase);

  const upperBench = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.05, 3.8), upperBenchMat);
  upperBench.position.set(-1.65, -0.15, -0.05);
  upperBench.receiveShadow = true;
  root.add(upperBench);

  const haulRamp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.45), upperBenchMat);
  haulRamp.position.set(0.15, -0.25, 0.45);
  haulRamp.rotation.z = -0.34;
  root.add(haulRamp);

  // Rising/Receding Muddy Floodwater Plane in Pit Sump & Lower Ramp
  const floodMat = new THREE.MeshPhysicalMaterial({
    color: 0x854d0e,
    roughness: 0.14,
    metalness: 0.08,
    transparent: true,
    opacity: 0.84,
  });
  const floodWater = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.38, 3.6), floodMat);
  floodWater.position.set(1.05, -0.54, 0.05);
  root.add(floodWater);

  // Red-and-White Traffic Halt Barricade at Top of Flooded Ramp
  const barricadeGroup = new THREE.Group();
  const barStandL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.08), new THREE.MeshStandardMaterial({ color: 0x334155 }));
  barStandL.position.set(-0.62, 0.42, 0.15);
  barricadeGroup.add(barStandL);
  const barStandR = barStandL.clone();
  barStandR.position.z = 0.88;
  barricadeGroup.add(barStandR);
  const barRail = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.16, 0.92),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0xdc2626, emissiveIntensity: 0.35 }),
  );
  barRail.position.set(-0.62, 0.58, 0.52);
  barricadeGroup.add(barRail);
  root.add(barricadeGroup);

  // Yellow Haul Truck Moving Safely to Elevated Upper Bench (Step 2!)
  const truckGroup = new THREE.Group();
  const truckBody = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.34, 0.42), new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 }));
  truckBody.position.set(0, 0.22, 0);
  truckGroup.add(truckBody);
  const truckCab = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.34), new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.3 }));
  truckCab.position.set(-0.32, 0.28, 0);
  truckGroup.add(truckCab);
  [[-0.24, -0.22], [-0.24, 0.22], [0.22, -0.22], [0.22, 0.22]].forEach(([wx, wz]) => {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 }));
    wh.rotation.x = Math.PI / 2;
    wh.position.set(wx, 0.11, wz);
    truckGroup.add(wh);
  });
  truckGroup.position.set(-1.72, 0.38, -0.55);
  root.add(truckGroup);

  // High-Capacity Yellow Submersible Dewatering Pump + Discharge Hose + Water Jet (Step 3!)
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.32 });
  const pumpUnit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.52, 20), pumpMat);
  pumpUnit.position.set(1.48, -0.32, -0.68);
  root.add(pumpUnit);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.48, -0.06, -0.68),
    new THREE.Vector3(0.95, 0.35, -0.88),
    new THREE.Vector3(-0.35, 0.55, -1.15),
    new THREE.Vector3(-1.85, 0.55, -1.35),
  ]);
  const dischargeHose = new THREE.Mesh(
    new THREE.TubeGeometry(hoseCurve, 28, 0.055, 10, false),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45 }),
  );
  root.add(dischargeHose);

  const dischargeJet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.08, 0.65, 12),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.45, transparent: true, opacity: 0.82 }),
  );
  dischargeJet.rotation.z = Math.PI / 2;
  dischargeJet.position.set(-2.22, 0.52, -1.35);
  root.add(dischargeJet);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Halt Ramp Traffic', instruction: 'Close the flooded mine ramp immediately via mine radio and red barricade at dry upper ground — NEVER drive through deep water.' },
    { title: '2. Move Crew & Gear High', instruction: 'Relocate all personnel, haul trucks, and electrical junction skids up onto safe elevated upper-bench ground.' },
    { title: '3. Start Dewatering Pumps', instruction: 'Verify cable insulation, start high-capacity submersible dewatering pumps, and discharge safely away from working slopes.' },
    { title: '4. Inspect Slopes & Log Ticket', instruction: 'Check wet highwalls for tension cracks/slumping and raise Mine Ops / Dewatering & Slope Inspection ticket before reopening ramp.' },
  ];

  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    // Water surges in Steps 0-1, then visibly drops as dewatering pump runs in Steps 2-3!
    const waterY = stepIndex >= 2 ? lerp(-0.44, -0.64, stepIndex === 2 ? p : 1) : -0.44 + Math.sin(elapsedSec * 2.5) * 0.025;
    floodWater.position.y = waterY;

    // Barricade drops into place in Step 0
    barricadeGroup.position.y = stepIndex === 0 ? lerp(0.55, 0, p) : 0;

    // Haul truck climbs safely to upper bench in Step 1
    truckGroup.position.x = stepIndex === 0 ? -0.35 : stepIndex === 1 ? lerp(-0.35, -1.82, p) : -1.82;
    truckGroup.position.y = stepIndex === 0 ? 0.05 : stepIndex === 1 ? lerp(0.05, 0.38, p) : 0.38;

    // Dewatering pump vibrates & sprays blue discharge jet in Steps 2-3
    const pumping = stepIndex >= 2;
    dischargeJet.visible = pumping;
    if (pumping) {
      pumpUnit.position.x = 1.48 + Math.sin(elapsedSec * 36) * 0.012;
      dischargeJet.scale.set(1, 0.85 + Math.sin(elapsedSec * 14) * 0.18, 1);
    } else {
      pumpUnit.position.x = 1.48;
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'flood_barricade', label: 'Halt Flooded Ramp Traffic', description: 'Place reflective barricade at dry top of ramp; no haul trucks or light vehicles in floodwater.', anchorObject: barRail, side: 'left', slotIndex: 0, color: '#ef4444' },
    { id: 'flood_bench', label: 'Safe Upper Bench Elevation', description: 'Relocate crew, haul trucks, and electrical skids to dry elevated ground away from wet slopes.', anchorObject: truckBody, side: 'left', slotIndex: 1, color: '#22c55e' },
    { id: 'flood_pump', label: 'Dewatering Submersible Pump', description: 'Check electrical insulation first, then start dewatering pumps and route discharge clear of benches.', anchorObject: pumpUnit, side: 'right', slotIndex: 0, color: '#38bdf8' },
    { id: 'flood_sump', label: 'Pit Sump & Slope Check', description: 'Inspect wet bench slopes for tension cracks — submit Mine Ops / Dewatering & Slope Inspection ticket.', anchorObject: floodWater, side: 'right', slotIndex: 1, color: '#f59e0b' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'pit_ramp_flooding',
    root,
    cameraPos: [0.35, 1.95, 4.35],
    cameraTarget: [-0.1, -0.1, -0.1],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * 11. WORKSHOP JIB HOIST CRANE (JC-02) & 6-BUTTON PENDANT (MATCHING bp_overhead_jib_crane.jpg!)
 * Bolted yellow steel pillar, rotating I-beam jib boom, electric chain hoist trolley, forged hook +
 * safety latch lifting a crusher liner plate inside 3m cone exclusion zone, and foreground 6-button
 * control pendant with glowing pointer onto active controls.
 */
function buildOverheadJibCraneScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const concreteTex = createConcreteTexture();
  const ptr = createStepPointer(0x38bdf8);
  disposables.push(concreteTex, ptr);
  root.add(ptr.group);

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.14, 4.4),
    new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.88, metalness: 0.08 }),
  );
  floor.position.set(0.15, -1.04, 0);
  floor.receiveShadow = true;
  root.add(floor);

  const craneYellow = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.38, roughness: 0.34 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.78, roughness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.35 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.28 });

  // Bolted Floor Pillar (Left)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.12, 0.74), steelMat);
  plinth.position.set(-1.35, -0.91, -0.2);
  addCadLineEdges(plinth);
  root.add(plinth);

  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.38, 24), craneYellow);
  pillar.position.set(-1.35, 0.32, -0.2);
  pillar.castShadow = true;
  addCadLineEdges(pillar, 0x0f172a, 0.45);
  root.add(pillar);

  // Slewing Horizontal Jib I-Beam Boom + Trolley Assembly
  const boomGroup = new THREE.Group();
  boomGroup.position.set(-1.35, 1.38, -0.2);

  const jibBeam = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.2, 0.16), craneYellow);
  jibBeam.position.set(1.22, 0, 0);
  jibBeam.castShadow = true;
  addCadLineEdges(jibBeam);
  boomGroup.add(jibBeam);

  const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.46, 0.08), craneYellow);
  gusset.position.set(0.35, -0.28, 0);
  addCadLineEdges(gusset);
  boomGroup.add(gusset);

  const festoonRail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.03, 0.03), darkMat);
  festoonRail.position.set(1.22, 0.18, 0);
  boomGroup.add(festoonRail);

  // Electric Chain Hoist Motor & Trolley
  const hoistTrolley = new THREE.Group();
  hoistTrolley.position.set(1.78, -0.18, 0);
  const motorBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.42, 20), craneYellow);
  motorBody.rotation.z = Math.PI / 2;
  motorBody.castShadow = true;
  addCadLineEdges(motorBody);
  hoistTrolley.add(motorBody);

  const chainDrop = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.15, 10), steelMat);
  chainDrop.position.set(0, -0.62, 0);
  hoistTrolley.add(chainDrop);

  // Forged Hook + Spring Safety Latch + Suspended Crusher Liner Plate
  const hookGroup = new THREE.Group();
  hookGroup.position.set(0, -1.2, 0);
  const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.1), craneYellow);
  addCadLineEdges(hookBlock);
  hookGroup.add(hookBlock);

  const hookCurve = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.024, 12, 24, Math.PI * 1.45), darkMat);
  hookCurve.position.set(0, -0.12, 0);
  hookCurve.rotation.z = Math.PI * 0.85;
  hookGroup.add(hookCurve);

  const safetyLatch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.03), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
  safetyLatch.position.set(0.06, -0.09, 0.02);
  safetyLatch.rotation.z = -0.6;
  hookGroup.add(safetyLatch);

  // Steel Crusher Liner Plate Suspended on Slings
  const linerPlate = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.1, 0.68), steelMat);
  linerPlate.position.set(0, -0.58, 0);
  linerPlate.castShadow = true;
  addCadLineEdges(linerPlate);
  hookGroup.add(linerPlate);

  [[-0.36, -0.28], [0.36, -0.28], [-0.36, 0.28], [0.36, 0.28]].forEach(([sx, sz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 8), darkMat);
    leg.position.set(sx * 0.5, -0.34, sz * 0.5);
    leg.lookAt(new THREE.Vector3(sx, -0.56, sz));
    leg.rotateX(Math.PI / 2);
    hookGroup.add(leg);
  });

  hoistTrolley.add(hookGroup);
  boomGroup.add(hoistTrolley);
  root.add(boomGroup);

  // 4 Safety Exclusion Cones Forming 3m Lift Zone on Floor
  [[-0.45, -0.78], [1.18, -0.78], [-0.45, 0.78], [1.18, 0.78]].forEach(([cx, cz]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 16), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }));
    cone.position.set(cx, -0.8, cz);
    addCadLineEdges(cone, 0x0f172a, 0.35);
    root.add(cone);
  });

  // ===== FOREGROUND RIGHT: LARGE DETAILED 6-BUTTON YELLOW PENDANT CONTROLLER =====
  const pendantGroup = new THREE.Group();
  pendantGroup.position.set(1.52, -0.12, 0.68);
  pendantGroup.rotation.y = -0.32;

  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.35, 12), darkMat);
  cable.position.set(0, 0.96, 0);
  pendantGroup.add(cable);

  const pBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.92, 0.22), craneYellow);
  pBody.castShadow = true;
  addCadLineEdges(pBody);
  pendantGroup.add(pBody);

  const pEstop = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.075, 20), redMat);
  pEstop.rotation.x = Math.PI / 2;
  pEstop.position.set(0, 0.3, 0.135);
  addCadLineEdges(pEstop);
  pendantGroup.add(pEstop);

  const pEnableBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 18), greenMat);
  pEnableBtn.rotation.x = Math.PI / 2;
  pEnableBtn.position.set(0, 0.12, 0.125);
  addCadLineEdges(pEnableBtn);
  pendantGroup.add(pEnableBtn);

  const pUpBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.05, 18), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }));
  pUpBtn.rotation.x = Math.PI / 2;
  pUpBtn.position.set(0, -0.05, 0.125);
  addCadLineEdges(pUpBtn);
  pendantGroup.add(pUpBtn);

  [-0.2, -0.35].forEach((py) => {
    const pBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.045, 18), darkMat);
    pBtn.rotation.x = Math.PI / 2;
    pBtn.position.set(0, py, 0.12);
    pendantGroup.add(pBtn);
  });

  root.add(pendantGroup);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Hook & Safety Latch', instruction: 'Inspect forged crane hook, chain links, and confirm the yellow spring safety latch closes cleanly over the sling.' },
    { title: '2. 3m Zone & Tag Line', instruction: 'Place 3m hazard cones around the swing arc and attach non-conductive tag line — never guide suspended plate by hand.' },
    { title: '3. Twist E-Stop & Enable', instruction: 'Twist Red Mushroom E-Stop clockwise to release, then press Green Enable/Buzzer button on the 6-button pendant.' },
    { title: '4. Hold Up (▲) Test Lift', instruction: 'Press Up (▲) button smoothly until liner plate lifts 15 cm off ground; verify brake hold before slewing.' },
  ];

  const wp = new THREE.Vector3();
  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    const lift = stepIndex === 3 ? lerp(0, 0.36, Math.sin(p * Math.PI * 0.5)) : 0;
    hookGroup.position.y = -1.2 + lift;
    chainDrop.scale.y = 1 - lift * 0.5;
    boomGroup.rotation.y = stepIndex === 3 ? lerp(-0.1, 0.18, p) : -0.1;

    pEnableBtn.position.z = stepIndex === 2 ? lerp(0.125, 0.105, Math.sin(p * Math.PI)) : 0.125;
    pUpBtn.position.z = stepIndex === 3 ? lerp(0.125, 0.105, Math.sin(p * Math.PI)) : 0.125;

    if (stepIndex === 0) {
      safetyLatch.getWorldPosition(wp);
      wp.y += 0.14;
      ptr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 1) {
      linerPlate.getWorldPosition(wp);
      wp.y += 0.2;
      ptr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 2) {
      pEstop.getWorldPosition(wp);
      wp.y += 0.16;
      ptr.aimAt(wp, elapsedSec, 'top');
    } else {
      pUpBtn.getWorldPosition(wp);
      wp.y += 0.15;
      ptr.aimAt(wp, elapsedSec, 'top');
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'crane_hook', label: 'Forged Hook & Safety Latch', description: 'Verify zero hook throat spread and tight spring safety latch closure before tensioning chain.', anchorObject: safetyLatch, side: 'left', slotIndex: 0, color: '#facc15' },
    { id: 'crane_plate', label: 'Suspended Load & 3m Zone', description: 'Keep crew 3m outside swing arc cones; guide suspended crusher plate using non-conductive tag line.', anchorObject: linerPlate, side: 'left', slotIndex: 1, color: '#38bdf8' },
    { id: 'pendant_estop', label: 'Pendant Red E-Stop Mushroom', description: 'Twist clockwise to release before lifting; slap immediately if load swings or chain binds.', anchorObject: pEstop, side: 'right', slotIndex: 0, color: '#ef4444' },
    { id: 'pendant_up', label: 'Green Enable & Up (▲) Button', description: 'Press Green Enable buzzer first, then tap Up (▲) for 15cm test-lift brake verification.', anchorObject: pUpBtn, side: 'right', slotIndex: 1, color: '#22c55e' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'overhead_jib_crane',
    root,
    cameraPos: [0.35, 1.35, 4.4],
    cameraTarget: [0.1, 0.05, 0.0],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * 12. DIGITAL HYDRAULIC TORQUE WRENCH (TW-85) & FLANGE BOLTER (MATCHING bp_hydraulic_torque_wrench.jpg!)
 * Multi-bolt industrial steel pipe flange pedestal, square-drive hex ratchet + splined reaction arm,
 * OLED 850 Nm readout, Yellow Start Trigger, Red Pressure Relief Button, and Twin 700-bar Couplers.
 */
function buildHydraulicTorqueWrenchScene(): BuiltProceduralScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const oledTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 140;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#071422';
    ctx.fillRect(0, 0, 256, 140);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 132);
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('TORQUE TARGET READY', 16, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px monospace';
    ctx.fillText('850 Nm', 24, 92);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('700 BAR MAX · TW-85', 16, 122);
    return new THREE.CanvasTexture(c);
  })();
  const ptr = createStepPointer(0x38bdf8);
  disposables.push(oledTex, ptr);
  root.add(ptr.group);

  const machinedSteel = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 });
  const darkIron = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.36 });
  const bodyAlu = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.72, roughness: 0.3 });
  const yellowTriggerMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3 });
  const redReliefMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.88, roughness: 0.22 });

  // Heavy Bolted Industrial Pipe Flange Pedestal (Left-Bottom)
  const flangeGroup = new THREE.Group();
  flangeGroup.position.set(-0.72, -0.52, 0);

  const pipeStub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.0, 28), machinedSteel);
  pipeStub.position.set(-0.48, -0.1, 0);
  pipeStub.rotation.z = Math.PI / 2;
  addCadLineEdges(pipeStub, 0x0f172a, 0.45);
  flangeGroup.add(pipeStub);

  const flangeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.16, 32), machinedSteel);
  flangeDisc.position.set(0, -0.1, 0);
  flangeDisc.receiveShadow = true;
  addCadLineEdges(flangeDisc);
  flangeGroup.add(flangeDisc);

  // 8 Hex Flange Bolts around Perimeter
  for (let bi = 0; bi < 8; bi++) {
    const ang = (bi * Math.PI) / 4;
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.1, 6), darkIron);
    nut.position.set(Math.cos(ang) * 0.48, 0.02, Math.sin(ang) * 0.48);
    addCadLineEdges(nut);
    flangeGroup.add(nut);
  }
  root.add(flangeGroup);

  // ===== DIGITAL HYDRAULIC TORQUE WRENCH TW-85 (CENTER-RIGHT FOREGROUND) =====
  const wrenchGroup = new THREE.Group();
  wrenchGroup.position.set(0.05, 0.14, 0.0);

  // Hex Drive & Deep Black Impact Socket Seated on Flange Nut
  const driveSocket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.38, 12), darkIron);
  driveSocket.position.set(-0.29, -0.45, 0);
  addCadLineEdges(driveSocket);
  wrenchGroup.add(driveSocket);

  // Splined Steel Reaction Arm (Keep Fingers Clear! Braced against adjacent flange nut)
  const reactionArm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.16), darkIron);
  reactionArm.position.set(-0.62, -0.34, 0.02);
  addCadLineEdges(reactionArm);
  wrenchGroup.add(reactionArm);

  // Ratchet Drive Head & Upper Housing Barrel
  const ratchetHead = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 24), machinedSteel);
  ratchetHead.position.set(-0.29, -0.1, 0);
  addCadLineEdges(ratchetHead);
  wrenchGroup.add(ratchetHead);

  const mainBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 0.26), bodyAlu);
  mainBarrel.position.set(0.18, 0.08, 0);
  mainBarrel.castShadow = true;
  addCadLineEdges(mainBarrel);
  wrenchGroup.add(mainBarrel);

  // Digital OLED Torque Readout (850 Nm)
  const oledScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.22), new THREE.MeshBasicMaterial({ map: oledTex }));
  oledScreen.position.set(0.24, 0.11, 0.135);
  wrenchGroup.add(oledScreen);

  // Ergonomic Pistol Grip Handle
  const gripHandle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.58, 0.2), darkIron);
  gripHandle.position.set(0.28, -0.34, 0);
  gripHandle.rotation.z = -0.22;
  addCadLineEdges(gripHandle);
  wrenchGroup.add(gripHandle);

  // Yellow Start Trigger Button Inside Trigger Guard
  const startTrigger = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.09), yellowTriggerMat);
  startTrigger.position.set(0.16, -0.18, 0);
  addCadLineEdges(startTrigger);
  wrenchGroup.add(startTrigger);

  // Red Pressure Relief Release Button at Base of Grip
  const reliefBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 18), redReliefMat);
  reliefBtn.rotation.x = Math.PI / 2;
  reliefBtn.position.set(0.42, -0.44, 0.08);
  addCadLineEdges(reliefBtn);
  wrenchGroup.add(reliefBtn);

  // Twin 700-bar Hydraulic Brass Quick-Couplers + Braided Hoses
  const couplersGroup = new THREE.Group();
  couplersGroup.position.set(0.74, 0.05, 0);
  [0.08, -0.08].forEach((cy, hi) => {
    const cpl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 16), brassMat);
    cpl.rotation.z = Math.PI / 2;
    cpl.position.set(0, cy, 0);
    addCadLineEdges(cpl);
    couplersGroup.add(cpl);

    const hCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.11, cy, 0),
      new THREE.Vector3(0.48, cy - 0.18, hi === 0 ? 0.12 : -0.12),
      new THREE.Vector3(0.85, -0.58 + cy, hi === 0 ? 0.24 : -0.2),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hCurve, 24, 0.028, 10, false), darkIron);
    couplersGroup.add(hose);
  });
  wrenchGroup.add(couplersGroup);

  root.add(wrenchGroup);

  const steps: ProcedureStepInfo[] = [
    { title: '1. Twin 700-bar Couplers', instruction: 'Inspect twin hydraulic hoses for leaks and confirm both brass quick-couplers are locked tight after upstream LOTO.' },
    { title: '2. Splined Reaction Arm Clear', instruction: 'Rest black splined reaction arm flat against adjacent flange bolt — keep all fingers completely clear of pinch zone!' },
    { title: '3. 850 Nm OLED & Trigger', instruction: 'Verify Digital OLED shows 850 Nm target, then hold Yellow Start Trigger smoothly until wrench clicks free.' },
    { title: '4. Red Pressure Relief', instruction: 'Press Red Pressure Relief Release Button to unseat locked pawl before disconnecting 700-bar couplers.' },
  ];

  const wp = new THREE.Vector3();
  const update = (stepIndex: number, stepProgress: number, elapsedSec: number) => {
    const p = easeInOut(stepProgress);
    startTrigger.position.x = stepIndex === 2 ? lerp(0.16, 0.2, Math.sin(p * Math.PI)) : 0.16;
    reliefBtn.position.z = stepIndex === 3 ? lerp(0.08, 0.05, Math.sin(p * Math.PI)) : 0.08;
    driveSocket.rotation.y = stepIndex === 2 ? p * 0.45 : 0;

    if (stepIndex === 0) {
      couplersGroup.getWorldPosition(wp);
      wp.y += 0.22;
      ptr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 1) {
      reactionArm.getWorldPosition(wp);
      wp.y += 0.16;
      ptr.aimAt(wp, elapsedSec, 'top');
    } else if (stepIndex === 2) {
      startTrigger.getWorldPosition(wp);
      wp.y += 0.35;
      ptr.aimAt(wp, elapsedSec, 'top');
    } else {
      reliefBtn.getWorldPosition(wp);
      wp.y += 0.18;
      ptr.aimAt(wp, elapsedSec, 'top');
    }
  };

  const callouts: CalloutAnchor[] = [
    { id: 'tw_couplers', label: 'Twin 700-bar Couplers', description: 'Verify collar lock & zero weeping before pressurizing hydraulic hoses.', anchorObject: couplersGroup, side: 'right', slotIndex: 0, color: '#f59e0b' },
    { id: 'tw_reaction', label: 'Splined Reaction Arm (Pinch!)', description: 'NO-GO: Keep all fingers/hands off the reaction arm abutment during torquing.', anchorObject: reactionArm, side: 'left', slotIndex: 0, color: '#ef4444' },
    { id: 'tw_oled', label: 'OLED Readout (850 Nm) & Trigger', description: 'Verify 850 Nm setpoint on screen and squeeze Yellow Trigger in star sequence.', anchorObject: oledScreen, side: 'left', slotIndex: 1, color: '#22c55e' },
    { id: 'tw_relief', label: 'Red Pressure Relief Button', description: 'Press to release locked pawl & bleed hose pressure safely before uncoupling.', anchorObject: reliefBtn, side: 'right', slotIndex: 1, color: '#38bdf8' },
  ];

  update(0, 0.5, 0);

  return {
    presetKey: 'hydraulic_torque_wrench',
    root,
    cameraPos: [0.35, 1.05, 3.2],
    cameraTarget: [0.02, -0.15, 0],
    callouts,
    steps,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export function buildProceduralScene(preset: ScenePresetKey): BuiltProceduralScene {
  switch (preset) {
    case 'ppe_safety_gear':
      return buildPpeSafetyGearScene();
    case 'caustic_acid_spill':
      return buildCausticAcidSpillScene();
    case 'molten_metal_spill':
      return buildMoltenMetalSpillScene();
    case 'pit_ramp_flooding':
      return buildPitRampFloodingScene();
    case 'oil_spill':
      return buildOilSpillScene();
    case 'fire_extinguisher':
      return buildFireExtinguisherScene();
    case 'gas_leak': {
      const s = buildMinerPpeScene();
      return { ...s, presetKey: 'gas_leak' };
    }
    case 'miner_cap_lamp':
      return buildMinerPpeScene();
    case 'loto_panel':
      return buildLotoPanelScene();
    case 'working_at_height':
      return buildWorkingAtHeightScene();
    case 'jaw_crusher':
      return buildJawCrusherScene();
    case 'overhead_jib_crane':
      return buildOverheadJibCraneScene();
    case 'hydraulic_torque_wrench':
      return buildHydraulicTorqueWrenchScene();
    case 'jackhammer':
      return buildJackhammerScene();
  }
}
