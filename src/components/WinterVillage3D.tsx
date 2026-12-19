import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Clock,
  Dice5,
  Gift,
  Home,
  Info,
  Mail,
  ShoppingBag,
  Sparkles,
  TreePine,
} from 'lucide-react';
import type { TreeGiftItem, VillageModal } from '../types.ts';
import { getGiftById } from '../data/giftsCatalog.ts';
import { buildGift3DModel } from './giftModels3D.ts';
import {
  createClockDialTexture,
  createContactShadowTexture,
  createDiceFaceTexture,
  createSkyGradientTexture,
  createSnowflakeTexture,
  createSnowGroundTexture,
} from './villageTextures.ts';

interface InteractiveNode {
  id: Exclude<VillageModal, null | 'admin'>;
  label: string;
  anchor: THREE.Vector3;
}

interface PlacedGiftEntry {
  item: TreeGiftItem;
  group: THREE.Group;
  hitbox: THREE.Mesh;
  arriveProgress: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

interface WinterVillage3DProps {
  receivedCount: number;
  isRevealed: boolean;
  serverOffsetMs: number;
  force2D: boolean;
  treeGifts: TreeGiftItem[];
  selectedGift: TreeGiftItem | null;
  onSelectObject: (target: Exclude<VillageModal, null | 'admin'>) => void;
  onInspectGift: (gift: TreeGiftItem) => void;
}

const VILLAGE_NODES: InteractiveNode[] = [
  { id: 'wishes', label: 'Tilaklarim', anchor: new THREE.Vector3(0, 6.2, 0) },
  { id: 'gifts', label: 'Sovg‘alar (50)', anchor: new THREE.Vector3(3.7, 2.35, 3.6) },
  { id: 'leaderboard', label: 'Reyting', anchor: new THREE.Vector3(4.5, 2.35, 0.9) },
  { id: 'send', label: 'Tilak yuborish', anchor: new THREE.Vector3(-4.1, 2.35, 2.1) },
  { id: 'future', label: 'Kelajak xati', anchor: new THREE.Vector3(-1.8, 1.9, 4.7) },
  { id: 'countdown', label: 'Soat 00:00', anchor: new THREE.Vector3(-5.0, 5.4, -3.5) },
  { id: 'info', label: 'Yangi yil haqida', anchor: new THREE.Vector3(-6.0, 2.4, -0.3) },
  { id: 'activities', label: 'Vazifalar', anchor: new THREE.Vector3(0.4, 4.0, -5.0) },
  { id: 'profile', label: 'Profilim', anchor: new THREE.Vector3(5.6, 3.7, -3.0) },
];

const _projVec = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function WinterVillage3D({
  receivedCount,
  isRevealed,
  serverOffsetMs,
  force2D,
  treeGifts,
  selectedGift,
  onSelectObject,
  onInspectGift,
}: WinterVillage3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const giftLabelRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const callbackRef = useRef(onSelectObject);
  const inspectGiftRef = useRef(onInspectGift);
  const offsetRef = useRef(serverOffsetMs);
  const revealedRef = useRef(isRevealed);
  const giftsRef = useRef<TreeGiftItem[]>(treeGifts);
  const selectedGiftRef = useRef<TreeGiftItem | null>(selectedGift);
  const syncGiftsFnRef = useRef<((items: TreeGiftItem[]) => void) | null>(null);
  const flyToGiftFnRef = useRef<((gift: TreeGiftItem | null) => void) | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => { callbackRef.current = onSelectObject; }, [onSelectObject]);
  useEffect(() => { inspectGiftRef.current = onInspectGift; }, [onInspectGift]);
  useEffect(() => { offsetRef.current = serverOffsetMs; }, [serverOffsetMs]);
  useEffect(() => { revealedRef.current = isRevealed; }, [isRevealed]);

  useEffect(() => {
    giftsRef.current = treeGifts;
    syncGiftsFnRef.current?.(treeGifts);
  }, [treeGifts]);

  useEffect(() => {
    selectedGiftRef.current = selectedGift;
    flyToGiftFnRef.current?.(selectedGift);
  }, [selectedGift]);

  useEffect(() => {
    if (force2D || webglFailed) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const skyTex = createSkyGradientTexture();
    scene.background = skyTex;
    scene.fog = new THREE.FogExp2(0x160e38, 0.021);

    // Studio environment reflection map for lifelike brushed gold, chrome, and ornaments
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    scene.environment = pmrem.fromScene(roomEnv, 0.035).texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 180);
    const isNarrow = width < 640;
    const defaultCamPos = new THREE.Vector3(isNarrow ? 0.5 : 0.9, isNarrow ? 7.8 : 6.4, isNarrow ? 16.5 : 13.8);
    const defaultTarget = new THREE.Vector3(0, 1.9, 0.3);
    camera.position.copy(defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(defaultTarget);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 26;
    controls.minPolarAngle = 0.32;
    controls.maxPolarAngle = Math.PI / 2 - 0.11;
    controls.update();

    // Camera transition state (cancelled cleanly on manual orbit)
    let cameraTransitionActive = false;
    _targetCamPos.copy(defaultCamPos);
    _targetLookAt.copy(defaultTarget);
    controls.addEventListener('start', () => {
      cameraTransitionActive = false;
    });

    flyToGiftFnRef.current = (gift) => {
      if (!gift) {
        _targetCamPos.copy(defaultCamPos);
        _targetLookAt.copy(defaultTarget);
        cameraTransitionActive = true;
        return;
      }
      const dirX = gift.posX || 0.01;
      const dirZ = gift.posZ || 1;
      const len = Math.hypot(dirX, dirZ) || 1;
      _targetLookAt.set(gift.posX, gift.posY + 0.32, gift.posZ);
      _targetCamPos.set(
        gift.posX + (dirX / len) * 2.55,
        gift.posY + 1.45,
        gift.posZ + (dirZ / len) * 2.55,
      );
      cameraTransitionActive = true;
    };

    // ---- CINEMATIC LIGHTING: Moonlight + Warm Festive Tree + Rim Purple ----
    const hemiLight = new THREE.HemisphereLight(0xa5b4fc, 0x221642, 0.85);
    scene.add(hemiLight);

    const moonKey = new THREE.DirectionalLight(0xdbeafe, 1.35);
    moonKey.position.set(-14, 22, -16);
    scene.add(moonKey);

    const warmKey = new THREE.DirectionalLight(0xffdf9e, 2.0);
    warmKey.position.set(10, 15, 11);
    if (!isSoftwareGl) {
      warmKey.castShadow = true;
      warmKey.shadow.mapSize.set(2048, 2048);
      warmKey.shadow.camera.near = 2;
      warmKey.shadow.camera.far = 45;
      warmKey.shadow.camera.left = -16;
      warmKey.shadow.camera.right = 16;
      warmKey.shadow.camera.top = 16;
      warmKey.shadow.camera.bottom = -16;
      warmKey.shadow.bias = -0.0004;
      warmKey.shadow.normalBias = 0.02;
    }
    scene.add(warmKey);

    const rimLight = new THREE.DirectionalLight(0xc084fc, 1.15);
    rimLight.position.set(-11, 9, 10);
    scene.add(rimLight);

    const treeLight = new THREE.PointLight(0xffcb66, 6.2, 18, 1.45);
    treeLight.position.set(0, 3.6, 0.8);
    scene.add(treeLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 1;
    const shadowTex = createContactShadowTexture();
    const disposables: Array<{ dispose: () => void }> = [skyTex, shadowTex];

    const addContactShadow = (x: number, z: number, radius: number, opacity = 0.52) => {
      const mat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.025, z);
      scene.add(mesh);
      disposables.push(mat, mesh.geometry);
    };

    // ---- TERRAIN: Rolling snowy valley extending to horizon mountains ----
    const groundTex = createSnowGroundTexture();
    groundTex.repeat.set(16, 16);
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      color: 0xd5d2f0,
      roughness: 0.9,
      metalness: 0.04,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(78, 72), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    disposables.push(groundTex, groundMat, ground.geometry);

    // Subtle stone & gold plaza ring encircling the gift zone
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0x32255c,
      roughness: 0.72,
      metalness: 0.14,
    });
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(4.15, 4.45, 0.11, 48), plazaMat);
    plaza.position.y = 0.055;
    plaza.receiveShadow = true;
    scene.add(plaza);

    const goldRingMat = new THREE.MeshPhysicalMaterial({
      color: 0xebbe5a,
      metalness: 0.94,
      roughness: 0.18,
      clearcoat: 0.8,
    });
    const plazaGoldRim = new THREE.Mesh(new THREE.TorusGeometry(4.24, 0.055, 12, 64), goldRingMat);
    plazaGoldRim.rotation.x = Math.PI / 2;
    plazaGoldRim.position.y = 0.12;
    scene.add(plazaGoldRim);

    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4f3ff, roughness: 0.88, metalness: 0.02 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x472d21, roughness: 0.86, metalness: 0.05 });
    const purpleVelvetMat = new THREE.MeshPhysicalMaterial({
      color: 0x4c1d95,
      roughness: 0.4,
      metalness: 0.18,
      clearcoat: 0.45,
    });

    // ---- MOON & SUBTLE NORTHERN LIGHTS (AURORA) ----
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 28, 28),
      new THREE.MeshBasicMaterial({ color: 0xfff8dc }),
    );
    moon.position.set(-28, 25, -48);
    scene.add(moon);

    const moonHalo = new THREE.Mesh(
      new THREE.SphereGeometry(6.8, 24, 24),
      new THREE.MeshBasicMaterial({
        color: 0xc4b5fd,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    );
    moonHalo.position.copy(moon.position);
    scene.add(moonHalo);

    const auroraMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const aurora = new THREE.Mesh(new THREE.CylinderGeometry(36, 42, 9, 48, 1, true, Math.PI * 0.72, Math.PI * 0.56), auroraMat);
    aurora.position.set(0, 18, -10);
    scene.add(aurora);

    // ---- MAJESTIC SNOW-CAPPED MOUNTAIN RING ----
    const mtnMat = new THREE.MeshStandardMaterial({ color: 0x261d4a, roughness: 0.9, metalness: 0.04 });
    const mtnCount = 22;
    for (let i = 0; i < mtnCount; i++) {
      const ang = (i / mtnCount) * Math.PI * 2;
      const dist = 42 + (i % 3) * 7.5;
      const heightM = 12 + Math.abs(Math.sin(i * 3.1)) * 16;
      const radM = 8.5 + (i % 4) * 2.5;
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(radM, heightM, 7), mtnMat);
      mtn.position.set(Math.cos(ang) * dist, heightM * 0.45 - 0.5, Math.sin(ang) * dist);
      mtn.rotation.y = i * 1.4;
      scene.add(mtn);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(radM * 0.46, heightM * 0.42, 7), snowMat);
      cap.position.set(mtn.position.x, heightM * 0.73 - 0.5, mtn.position.z);
      cap.rotation.y = mtn.rotation.y;
      scene.add(cap);
    }

    // ---- VICTORIAN GLOWING STREET LANTERNS ----
    const lanternPositions: Array<[number, number]> = [
      [4.9, 4.1],
      [-4.9, 4.1],
      [6.2, -0.5],
      [-6.2, -0.8],
    ];
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
    });
    lanternPositions.forEach(([lx, lz]) => {
      const post = new THREE.Group();
      post.position.set(lx, 0, lz);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.35, 10), plazaMat);
      base.position.y = 0.175;
      post.add(base);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 2.55, 10), plazaMat);
      pole.position.y = 1.45;
      pole.castShadow = true;
      post.add(pole);
      const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), lampBulbMat);
      bulb.position.y = 2.86;
      post.add(bulb);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.2, 6), goldRingMat);
      cap.position.y = 3.1;
      post.add(cap);
      scene.add(post);
      addContactShadow(lx, lz, 0.55, 0.4);
    });
    const warmPool1 = new THREE.PointLight(0xffcb66, 2.4, 9, 1.8);
    warmPool1.position.set(4.9, 2.9, 4.1);
    scene.add(warmPool1);
    const warmPool2 = new THREE.PointLight(0xffcb66, 2.4, 9, 1.8);
    warmPool2.position.set(-4.9, 2.9, 4.1);
    scene.add(warmPool2);

    // ---- RAYCAST HITBOXES ----
    const hitboxes: THREE.Mesh[] = [];
    const registerHitbox = (
      id: Exclude<VillageModal, null | 'admin'>,
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
    ) => {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(rx, ry, rz),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      box.position.set(x, y, z);
      box.userData.targetId = id;
      scene.add(box);
      hitboxes.push(box);
    };

    // ---- 1. ULTRA-REALISTIC CENTRAL CHRISTMAS TREE ----
    const treeGroup = new THREE.Group();
    treeGroup.position.set(0, 0.11, 0);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.25, 14), darkWoodMat);
    trunk.position.y = 0.625;
    trunk.castShadow = true;
    treeGroup.add(trunk);

    const pineDark = new THREE.MeshStandardMaterial({ color: 0x0f3b30, roughness: 0.86, metalness: 0.04 });
    const pineMid = new THREE.MeshStandardMaterial({ color: 0x165344, roughness: 0.82, metalness: 0.05 });

    const treeTiers = [
      { r: 2.35, h: 1.55, y: 1.55, segs: 14 },
      { r: 2.02, h: 1.48, y: 2.35, segs: 13 },
      { r: 1.68, h: 1.42, y: 3.12, segs: 12 },
      { r: 1.35, h: 1.32, y: 3.85, segs: 11 },
      { r: 1.02, h: 1.2, y: 4.5, segs: 10 },
      { r: 0.72, h: 1.05, y: 5.08, segs: 9 },
      { r: 0.44, h: 0.88, y: 5.56, segs: 8 },
    ];
    treeTiers.forEach((t, idx) => {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(t.r, t.h, t.segs),
        idx % 2 === 0 ? pineDark : pineMid,
      );
      cone.position.y = t.y;
      cone.rotation.y = idx * 0.47;
      cone.castShadow = true;
      cone.receiveShadow = true;
      treeGroup.add(cone);

      // Frosted snow-dusted bough tips
      const rim = new THREE.Mesh(new THREE.TorusGeometry(t.r * 0.89, 0.075, 7, t.segs), snowMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = t.y - t.h * 0.45;
      treeGroup.add(rim);
    });

    // Metallic reflective baubles
    const baubleMats = [
      new THREE.MeshPhysicalMaterial({ color: 0xf6c959, metalness: 0.96, roughness: 0.14, clearcoat: 1 }),
      new THREE.MeshPhysicalMaterial({ color: 0xe11d48, metalness: 0.82, roughness: 0.18, clearcoat: 1 }),
      new THREE.MeshPhysicalMaterial({ color: 0xa855f7, metalness: 0.82, roughness: 0.18, clearcoat: 1 }),
      new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, metalness: 0.82, roughness: 0.18, clearcoat: 1 }),
    ];
    const baubleGeo = new THREE.SphereGeometry(0.115, 14, 14);
    for (let i = 0; i < 42; i++) {
      const frac = i / 41;
      const a = frac * Math.PI * 14 + 0.3;
      const r = (1 - frac * 0.82) * 2.15;
      const y = 1.0 + frac * 4.5;
      const b = new THREE.Mesh(baubleGeo, baubleMats[i % baubleMats.length]);
      b.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      treeGroup.add(b);
    }

    // Dense twinkling fairy lights
    const fairyMatGold = new THREE.MeshStandardMaterial({ color: 0xfff5c0, emissive: 0xffc84a, emissiveIntensity: 1.6 });
    const fairyMatPurple = new THREE.MeshStandardMaterial({ color: 0xf3e8ff, emissive: 0xc084fc, emissiveIntensity: 1.5 });
    const fairyGeo = new THREE.SphereGeometry(0.058, 8, 8);
    const fairyBulbs: THREE.Mesh[] = [];
    for (let i = 0; i < 68; i++) {
      const frac = i / 67;
      const a = frac * Math.PI * 18;
      const r = (1 - frac * 0.85) * 2.28;
      const y = 0.92 + frac * 4.72;
      const f = new THREE.Mesh(fairyGeo, i % 4 === 0 ? fairyMatPurple : fairyMatGold);
      f.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      treeGroup.add(f);
      fairyBulbs.push(f);
    }

    // Radiant 3D beveled Star Topper
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 0.62 : 0.25;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    starShape.closePath();
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    starGeo.center();
    const starMat = new THREE.MeshStandardMaterial({
      color: 0xffe484,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.25,
      metalness: 0.92,
      roughness: 0.14,
    });
    const topperStar = new THREE.Mesh(starGeo, starMat);
    topperStar.position.y = 6.18;
    treeGroup.add(topperStar);

    scene.add(treeGroup);
    addContactShadow(0, 0, 2.7, 0.58);
    registerHitbox('wishes', 0, 3.6, 0, 2.2, 4.8, 2.2);

    // ---- 2. GIFT SHOP STALL (Open 50-Gift Shop) ----
    const shopGroup = new THREE.Group();
    shopGroup.position.set(3.7, 0, 3.6);
    shopGroup.rotation.y = -0.7;
    const stallBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 1.15), purpleVelvetMat);
    stallBox.position.y = 0.425;
    stallBox.castShadow = true;
    shopGroup.add(stallBox);
    const stallRib1 = new THREE.Mesh(new THREE.BoxGeometry(1.19, 0.88, 0.2), goldRingMat);
    stallRib1.position.y = 0.44;
    shopGroup.add(stallRib1);
    const stallRib2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.88, 1.19), goldRingMat);
    stallRib2.position.y = 0.44;
    shopGroup.add(stallRib2);
    const stallLid = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.26, 1.26), goldRingMat);
    stallLid.position.y = 0.98;
    stallLid.castShadow = true;
    shopGroup.add(stallLid);
    const bowA = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.07, 10, 20), starMat);
    bowA.position.set(-0.22, 1.25, 0);
    bowA.rotation.z = 0.45;
    shopGroup.add(bowA);
    const bowB = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.07, 10, 20), starMat);
    bowB.position.set(0.22, 1.25, 0);
    bowB.rotation.z = -0.45;
    shopGroup.add(bowB);
    scene.add(shopGroup);
    addContactShadow(3.7, 3.6, 1.15);
    registerHitbox('gifts', 3.7, 0.9, 3.6, 1.8, 2.0, 1.8);

    // ---- 3. GOLDEN DICE (Leaderboard) ----
    const dicePedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.34, 24), plazaMat);
    dicePedestal.position.set(4.5, 0.17, 0.9);
    scene.add(dicePedestal);

    const diceGroup = new THREE.Group();
    diceGroup.position.set(4.5, 1.05, 0.9);
    const diceFaceMaterials = [1, 6, 2, 5, 3, 4].map((pips) => {
      const t = createDiceFaceTexture(pips, maxAniso);
      disposables.push(t);
      return new THREE.MeshPhysicalMaterial({
        map: t,
        metalness: 0.9,
        roughness: 0.2,
        clearcoat: 0.9,
      });
    });
    const diceMesh = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.18, 1.18), diceFaceMaterials);
    diceMesh.castShadow = true;
    diceGroup.add(diceMesh);
    scene.add(diceGroup);
    addContactShadow(4.5, 0.9, 1.2);
    registerHitbox('leaderboard', 4.5, 1.1, 0.9, 1.7, 2.1, 1.7);

    // ---- 4. MAGICAL MAILBOX (Send a Wish) ----
    const mailGroup = new THREE.Group();
    mailGroup.position.set(-4.1, 0, 2.1);
    const mailPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.18, 14), darkWoodMat);
    mailPost.position.y = 0.65;
    mailGroup.add(mailPost);
    const mailBodyMat = new THREE.MeshPhysicalMaterial({ color: 0x6d28d9, metalness: 0.45, roughness: 0.28, clearcoat: 0.8 });
    const mailBox = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.56, 1.12), mailBodyMat);
    mailBox.position.y = 1.48;
    mailBox.castShadow = true;
    mailGroup.add(mailBox);
    const mailRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 1.12, 16, 1, false, 0, Math.PI), mailBodyMat);
    mailRoof.rotation.z = Math.PI / 2;
    mailRoof.rotation.y = Math.PI / 2;
    mailRoof.position.y = 1.76;
    mailGroup.add(mailRoof);
    const mailFlapPivot = new THREE.Group();
    mailFlapPivot.position.set(0, 1.24, 0.56);
    const mailFlap = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.48, 0.08), goldRingMat);
    mailFlap.position.set(0, 0.24, 0);
    mailFlapPivot.add(mailFlap);
    mailGroup.add(mailFlapPivot);
    scene.add(mailGroup);
    addContactShadow(-4.1, 2.1, 0.9);
    registerHitbox('send', -4.1, 1.2, 2.1, 1.4, 2.4, 1.5);

    // ---- 5. FUTURE LETTER CHEST ----
    const futureGroup = new THREE.Group();
    futureGroup.position.set(-1.8, 0, 4.7);
    futureGroup.rotation.y = 0.32;
    const fBase = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.68, 0.72), purpleVelvetMat);
    fBase.position.y = 0.34;
    fBase.castShadow = true;
    futureGroup.add(fBase);
    const fLid = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.2, 0.78), goldRingMat);
    fLid.position.y = 0.76;
    futureGroup.add(fLid);
    scene.add(futureGroup);
    addContactShadow(-1.8, 4.7, 0.95);
    registerHitbox('future', -1.8, 0.65, 4.7, 1.4, 1.5, 1.3);

    // ---- 6. GIANT COUNTDOWN CLOCK TOWER ----
    const clockGroup = new THREE.Group();
    clockGroup.position.set(-5.0, 0, -3.5);
    clockGroup.rotation.y = 0.48;
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x2c2052, roughness: 0.76, metalness: 0.14 });
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.6, 2.15), stoneMat);
    towerBase.position.y = 0.3;
    clockGroup.add(towerBase);
    const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(1.68, 3.8, 1.68), stoneMat);
    towerShaft.position.y = 2.45;
    towerShaft.castShadow = true;
    clockGroup.add(towerShaft);
    const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(1.52, 1.55, 4), purpleVelvetMat);
    towerRoof.position.y = 5.05;
    towerRoof.rotation.y = Math.PI / 4;
    clockGroup.add(towerRoof);
    const dialTex = createClockDialTexture(maxAniso);
    disposables.push(dialTex);
    const dialFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.78, 36),
      new THREE.MeshStandardMaterial({ map: dialTex, emissive: 0xffe4a1, emissiveMap: dialTex, emissiveIntensity: 0.45 }),
    );
    dialFace.position.set(0, 3.25, 0.87);
    clockGroup.add(dialFace);
    const dialBezel = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.075, 12, 36), goldRingMat);
    dialBezel.position.set(0, 3.25, 0.88);
    clockGroup.add(dialBezel);

    const handMat = new THREE.MeshStandardMaterial({ color: 0x1e1040, metalness: 0.5, roughness: 0.35 });
    const hourHandPivot = new THREE.Group();
    hourHandPivot.position.set(0, 3.25, 0.91);
    const hourMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.025), handMat);
    hourMesh.position.set(0, 0.14, 0);
    hourHandPivot.add(hourMesh);
    clockGroup.add(hourHandPivot);
    const minHandPivot = new THREE.Group();
    minHandPivot.position.set(0, 3.25, 0.93);
    const minMesh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.54, 0.025), handMat);
    minMesh.position.set(0, 0.22, 0);
    minHandPivot.add(minMesh);
    clockGroup.add(minHandPivot);
    const secHandPivot = new THREE.Group();
    secHandPivot.position.set(0, 3.25, 0.95);
    const sMat = new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0xd97706, emissiveIntensity: 0.55 });
    const sMesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.6, 0.02), sMat);
    sMesh.position.y = 0.25;
    secHandPivot.add(sMesh);
    clockGroup.add(secHandPivot);

    scene.add(clockGroup);
    addContactShadow(-5.0, -3.5, 1.9);
    registerHitbox('countdown', -5.0, 2.7, -3.5, 2.4, 5.4, 2.4);

    // ---- 7. CUTE SNOWMAN ----
    const snowGroup = new THREE.Group();
    snowGroup.position.set(-6.0, 0, -0.3);
    snowGroup.rotation.y = 1.05;
    const sm1 = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 18), snowMat);
    sm1.position.y = 0.52;
    sm1.castShadow = true;
    snowGroup.add(sm1);
    const sm2 = new THREE.Mesh(new THREE.SphereGeometry(0.45, 18, 18), snowMat);
    sm2.position.y = 1.3;
    snowGroup.add(sm2);
    const sm3 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 18), snowMat);
    sm3.position.y = 1.92;
    snowGroup.add(sm3);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.08, 10, 20), purpleVelvetMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.66;
    snowGroup.add(scarf);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.44, 16), stoneMat);
    hat.position.y = 2.4;
    snowGroup.add(hat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0xf97316 }));
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.92, 0.34);
    snowGroup.add(nose);
    scene.add(snowGroup);
    addContactShadow(-6.0, -0.3, 0.85);
    registerHitbox('info', -6.0, 1.3, -0.3, 1.5, 2.7, 1.5);

    // ---- 8. GLOWING STARS (Activities) ----
    const starsGroup = new THREE.Group();
    starsGroup.position.set(0.4, 2.8, -5.0);
    [
      { x: 0, y: 0.35, z: 0, s: 1.0 },
      { x: -0.78, y: -0.1, z: 0.3, s: 0.62 },
      { x: 0.78, y: 0.08, z: -0.22, s: 0.68 },
    ].forEach((st) => {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.42 * st.s, 0), starMat);
      m.position.set(st.x, st.y, st.z);
      starsGroup.add(m);
    });
    scene.add(starsGroup);
    registerHitbox('activities', 0.4, 2.8, -5.0, 2.2, 2.0, 1.6);

    // ---- 9. COZY ALPINE HOUSE (Profile) ----
    const houseGroup = new THREE.Group();
    houseGroup.position.set(5.6, 0, -3.0);
    houseGroup.rotation.y = -0.6;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x3b2a5a, roughness: 0.78 });
    const walls = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.95, 2.2), wallMat);
    walls.position.y = 0.975;
    walls.castShadow = true;
    houseGroup.add(walls);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.35, 1.5, 4), purpleVelvetMat);
    roof.position.y = 2.68;
    roof.rotation.y = Math.PI / 4;
    houseGroup.add(roof);
    const winMat = new THREE.MeshStandardMaterial({ color: 0xffe4a1, emissive: 0xf59e0b, emissiveIntensity: 1.15 });
    const wL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.08), winMat);
    wL.position.set(-0.78, 1.08, 1.12);
    houseGroup.add(wL);
    const wR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.08), winMat);
    wR.position.set(0.78, 1.08, 1.12);
    houseGroup.add(wR);
    scene.add(houseGroup);
    addContactShadow(5.6, -3.0, 2.25);
    registerHitbox('profile', 5.6, 1.7, -3.0, 3.0, 3.3, 2.8);

    // ---- OUTER DENSE LAYERED PINE FOREST (InstancedMesh) ----
    const forestCount = 46;
    const fGeo = new THREE.ConeGeometry(1.3, 4.1, 7);
    const fMat = new THREE.MeshStandardMaterial({ color: 0x16383a, roughness: 0.88, metalness: 0.02 });
    const forest = new THREE.InstancedMesh(fGeo, fMat, forestCount);
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    for (let i = 0; i < forestCount; i++) {
      const ang = (i / forestCount) * Math.PI * 2 + Math.sin(i * 12.9) * 0.14;
      const dist = 12.5 + (i % 4) * 3.8 + Math.abs(Math.sin(i * 7.3)) * 2.5;
      const scale = 0.85 + Math.abs(Math.cos(i * 5.7)) * 0.85;
      dummy.position.set(Math.cos(ang) * dist, 1.9 * scale, Math.sin(ang) * dist);
      dummy.scale.setScalar(scale);
      dummy.rotation.y = i * 1.1;
      dummy.updateMatrix();
      forest.setMatrixAt(i, dummy.matrix);
      tmpColor.setHSL(0.45 + (i % 3) * 0.03, 0.35, 0.14 + (i % 4) * 0.025);
      forest.setColorAt(i, tmpColor);
    }
    forest.instanceMatrix.needsUpdate = true;
    forest.computeBoundingSphere();
    scene.add(forest);

    // ---- TWINKLING SKY STARS ----
    const starPositions = new Float32Array(360 * 3);
    for (let i = 0; i < 360; i++) {
      const r = 34 + Math.random() * 34;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.43;
      starPositions[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPositions[i * 3 + 1] = Math.cos(phi) * r * 0.72 + 5;
      starPositions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const skyStarGeo = new THREE.BufferGeometry();
    skyStarGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    scene.add(new THREE.Points(skyStarGeo, new THREE.PointsMaterial({ color: 0xfff6d8, size: 0.36, transparent: true, opacity: 0.9, depthWrite: false })));

    // ---- WIND-BLOWN SNOWFALL PARTICLES ----
    const snowCount = 720;
    const snowPositions = new Float32Array(snowCount * 3);
    const snowSpeeds = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 44;
      snowPositions[i * 3 + 1] = Math.random() * 20;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 44;
      snowSpeeds[i] = 0.75 + Math.random() * 1.15;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    const flakeTex = createSnowflakeTexture();
    const snowParticles = new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({ map: flakeTex, size: 0.28, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    scene.add(snowParticles);
    disposables.push(flakeTex, snowGeo);

    // ---- REAL-TIME SHARED GIFTS UNDER THE CHRISTMAS TREE ----
    const giftsRoot = new THREE.Group();
    scene.add(giftsRoot);
    const placedMap = new Map<string, PlacedGiftEntry>();
    const giftHitboxes: THREE.Mesh[] = [];
    const burstParticles: BurstParticle[] = [];
    const burstGeo = new THREE.OctahedronGeometry(0.055, 0);
    const burstMatGold = new THREE.MeshBasicMaterial({ color: 0xffe07d });
    const burstMatPurple = new THREE.MeshBasicMaterial({ color: 0xd8b4fe });

    const spawnArrivalBurst = (x: number, y: number, z: number) => {
      for (let i = 0; i < 16; i++) {
        const mesh = new THREE.Mesh(burstGeo, i % 2 === 0 ? burstMatGold : burstMatPurple);
        mesh.position.set(x, y + 0.35, z);
        const angle = (Math.PI * 2 * i) / 16;
        const speed = 0.9 + Math.random() * 1.3;
        scene.add(mesh);
        burstParticles.push({
          mesh,
          vel: new THREE.Vector3(Math.cos(angle) * speed, 1.4 + Math.random() * 1.4, Math.sin(angle) * speed),
          life: 1.0,
        });
      }
    };

    const syncPlacedGifts = (items: TreeGiftItem[]) => {
      const incomingIds = new Set(items.map((g) => g.id));
      // Remove deleted gifts
      for (const [id, entry] of placedMap.entries()) {
        if (!incomingIds.has(id)) {
          giftsRoot.remove(entry.group);
          const idx = giftHitboxes.indexOf(entry.hitbox);
          if (idx >= 0) giftHitboxes.splice(idx, 1);
          placedMap.delete(id);
        }
      }
      // Add new gifts permanently with arrival animation
      for (const item of items) {
        if (placedMap.has(item.id)) continue;
        const def = getGiftById(item.giftModelId);
        const group = buildGift3DModel(def);
        group.position.set(item.posX, item.posY, item.posZ);
        group.rotation.y = item.rotY;
        group.scale.setScalar(0.05);

        const hitbox = new THREE.Mesh(
          new THREE.BoxGeometry(0.68, 0.72, 0.68),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitbox.position.set(0, 0.34, 0);
        hitbox.userData.giftItem = item;
        group.add(hitbox);

        giftsRoot.add(group);
        giftHitboxes.push(hitbox);
        placedMap.set(item.id, { item, group, hitbox, arriveProgress: 0 });
        spawnArrivalBurst(item.posX, item.posY, item.posZ);
      }
    };

    syncGiftsFnRef.current = syncPlacedGifts;
    syncPlacedGifts(giftsRef.current);

    // Interaction animations
    let diceSpinBoost = 0;
    let mailboxOpenTarget = 0;
    let treePulse = 0;

    // Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastMoveCheck = 0;

    const getHit = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const giftHits = raycaster.intersectObjects(giftHitboxes, false);
      if (giftHits.length > 0) {
        return { kind: 'gift' as const, gift: giftHits[0].object.userData.giftItem as TreeGiftItem };
      }
      const nodeHits = raycaster.intersectObjects(hitboxes, false);
      if (nodeHits.length > 0) {
        return { kind: 'node' as const, id: nodeHits[0].object.userData.targetId as Exclude<VillageModal, null | 'admin'> };
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveCheck < 55) return;
      lastMoveCheck = now;
      const hit = getHit(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      setHoveredId(hit ? (hit.kind === 'node' ? hit.id : hit.gift.id) : null);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 8) return;
      const hit = getHit(e.clientX, e.clientY);
      if (!hit) return;
      if (hit.kind === 'gift') {
        inspectGiftRef.current(hit.gift);
        return;
      }
      if (hit.id === 'leaderboard') {
        diceSpinBoost = 11.5;
        window.setTimeout(() => callbackRef.current(hit.id), 240);
      } else if (hit.id === 'send') {
        mailboxOpenTarget = 1;
        window.setTimeout(() => {
          callbackRef.current(hit.id);
          window.setTimeout(() => { mailboxOpenTarget = 0; }, 700);
        }, 180);
      } else if (hit.id === 'wishes') {
        treePulse = 1.9;
        callbackRef.current(hit.id);
      } else {
        callbackRef.current(hit.id);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) renderer.compile(scene, camera);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 8);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    const updateDomLabels = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      for (const node of VILLAGE_NODES) {
        const el = labelRefs.current[node.id];
        if (!el) continue;
        _projVec.copy(node.anchor).project(camera);
        const visible = _projVec.z < 1 && Math.abs(_projVec.x) < 1.05 && Math.abs(_projVec.y) < 1.05;
        if (!visible) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        } else {
          el.style.transform = `translate3d(${(((_projVec.x + 1) / 2) * w).toFixed(1)}px, ${(((-_projVec.y + 1) / 2) * h).toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity = selectedGiftRef.current ? '0.28' : '1';
          el.style.pointerEvents = selectedGiftRef.current ? 'none' : 'auto';
        }
      }
      // Project sender/recipient username labels over placed gifts under the tree
      for (const [id, entry] of placedMap.entries()) {
        const el = giftLabelRefs.current[id];
        if (!el) continue;
        _projVec.set(entry.item.posX, entry.item.posY + 0.85, entry.item.posZ).project(camera);
        const visible = _projVec.z < 1 && Math.abs(_projVec.x) < 1.0 && Math.abs(_projVec.y) < 1.0;
        if (!visible) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        } else {
          el.style.transform = `translate3d(${(((_projVec.x + 1) / 2) * w).toFixed(1)}px, ${(((-_projVec.y + 1) / 2) * h).toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
        }
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      // Smooth camera fly-to when user inspects a gift
      if (cameraTransitionActive) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 4.2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 4.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 4.2, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 4.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 4.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 4.5, dt);
        if (camera.position.distanceTo(_targetCamPos) < 0.04) cameraTransitionActive = false;
      }

      // Animate placed gifts arrival spring & gentle shimmer rotation
      for (const entry of placedMap.values()) {
        if (entry.arriveProgress < 1) {
          entry.arriveProgress = Math.min(1, entry.arriveProgress + dt * 2.2);
          const s = 1 - Math.pow(1 - entry.arriveProgress, 3);
          entry.group.scale.setScalar(s);
          entry.group.position.y = entry.item.posY + (1 - s) * 1.1;
        } else {
          entry.group.position.y = entry.item.posY;
          entry.group.rotation.y = entry.item.rotY + Math.sin(elapsed * 0.9 + entry.item.slotIndex) * 0.08;
        }
      }

      // Update magical arrival burst particles
      for (let i = burstParticles.length - 1; i >= 0; i--) {
        const bp = burstParticles[i];
        bp.life -= dt * 1.25;
        if (bp.life <= 0) {
          scene.remove(bp.mesh);
          burstParticles.splice(i, 1);
          continue;
        }
        bp.vel.y -= 3.2 * dt;
        bp.mesh.position.addScaledVector(bp.vel, dt);
        bp.mesh.scale.setScalar(Math.max(0.01, bp.life));
        bp.mesh.rotation.x += dt * 4;
      }

      // Subtle aurora sway
      auroraMat.opacity = 0.09 + Math.sin(elapsed * 0.6) * 0.03;

      // Dice, mailbox, tree lights, clock
      diceSpinBoost = THREE.MathUtils.damp(diceSpinBoost, 0, 2.8, dt);
      diceMesh.rotation.y += dt * (0.45 + diceSpinBoost);
      diceMesh.rotation.x += dt * (0.2 + diceSpinBoost * 0.6);
      diceGroup.position.y = 1.05 + Math.sin(elapsed * 2.1) * 0.09;

      mailFlapPivot.rotation.x = THREE.MathUtils.damp(mailFlapPivot.rotation.x, mailboxOpenTarget * 1.45, 7, dt);

      topperStar.rotation.y += dt * 0.65;
      treePulse = THREE.MathUtils.damp(treePulse, 0, 2.4, dt);
      treeLight.intensity = (revealedRef.current ? 7.4 : 6.0) + Math.sin(elapsed * 2.5) * 0.5 + treePulse * 3.0;
      fairyBulbs.forEach((b, i) => {
        b.scale.setScalar(0.85 + Math.sin(elapsed * 3.1 + i * 0.8) * 0.25);
      });

      starsGroup.rotation.y += dt * 0.3;
      starsGroup.position.y = 2.8 + Math.sin(elapsed * 1.9) * 0.16;

      // Real Asia/Tashkent clock hands
      const tNow = new Date(Date.now() + offsetRef.current + 5 * 3600_000);
      const sec = tNow.getUTCSeconds() + tNow.getUTCMilliseconds() / 1000;
      const min = tNow.getUTCMinutes() + sec / 60;
      const hr = (tNow.getUTCHours() % 12) + min / 60;
      secHandPivot.rotation.z = -(sec / 60) * Math.PI * 2;
      minHandPivot.rotation.z = -(min / 60) * Math.PI * 2;
      hourHandPivot.rotation.z = -(hr / 12) * Math.PI * 2;

      // Natural wind-blown snow
      const posAttr = snowGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const windX = Math.sin(elapsed * 0.45) * 0.42;
      for (let i = 0; i < snowCount; i++) {
        arr[i * 3 + 1] -= snowSpeeds[i] * dt;
        arr[i * 3] += (windX + Math.sin(elapsed * 0.7 + i) * 0.12) * dt;
        if (arr[i * 3 + 1] < 0) {
          arr[i * 3 + 1] = 19.5;
          arr[i * 3] = (Math.random() - 0.5) * 44;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 44;
        }
      }
      posAttr.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);
      updateDomLabels();

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [force2D, webglFailed]);

  if (force2D || webglFailed) {
    const items: Array<{ id: Exclude<VillageModal, null | 'admin'>; label: string; icon: typeof TreePine; meta: string }> = [
      { id: 'gifts', label: 'Sovg‘alar (50)', icon: ShoppingBag, meta: `${treeGifts.length} ta archa tagida` },
      { id: 'wishes', label: 'Tilaklarim', icon: TreePine, meta: `${receivedCount} ta tilak` },
      { id: 'send', label: 'Tilak yuborish', icon: Mail, meta: 'Pochta qutisi' },
      { id: 'leaderboard', label: 'Reyting', icon: Dice5, meta: 'Oltin kubik' },
      { id: 'future', label: 'Kelajak xati', icon: Gift, meta: '2028-yilgacha' },
      { id: 'countdown', label: 'Soat 00:00', icon: Clock, meta: 'Toshkent vaqti' },
      { id: 'activities', label: 'Vazifalar', icon: Sparkles, meta: 'Kunlik faollik' },
      { id: 'profile', label: 'Profilim', icon: Home, meta: 'Havola va statistika' },
      { id: 'info', label: 'Ma‘lumot', icon: Info, meta: 'Qoidalar' },
    ];
    return (
      <div className="relative w-full h-full bg-gradient-to-b from-[#09061a] via-[#1c1042] to-[#0d0824] flex flex-col items-center justify-center px-5 pt-28 pb-24 overflow-y-auto">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 max-w-3xl w-full">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectObject(item.id)}
                className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl bg-[#1a1140]/90 border border-[#e2b85b]/25 hover:border-[#e2b85b]/70 transition-all cursor-pointer"
              >
                <Icon className="w-7 h-7 text-[#f6dc99]" />
                <span className="text-sm font-semibold text-white whitespace-nowrap">{item.label}</span>
                <span className="text-xs text-[#c6bce3]">{item.meta}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      <div ref={mountRef} className="w-full h-full" />

      {/* Projected semantic village landmark labels */}
      <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
        {VILLAGE_NODES.map((node) => {
          const isHighlight = node.id === 'wishes' || node.id === 'gifts';
          const isHovered = hoveredId === node.id;
          return (
            <button
              key={node.id}
              ref={(el) => {
                labelRefs.current[node.id] = el;
              }}
              type="button"
              onClick={() => onSelectObject(node.id)}
              style={{ left: 0, top: 0, opacity: 0 }}
              className={`absolute whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-colors cursor-pointer border ${
                isHovered
                  ? 'bg-[#e2b85b] text-[#140c30] border-[#fce5a2]'
                  : isHighlight
                    ? 'bg-[#1a1040]/90 text-[#f9e19f] border-[#e2b85b]/60'
                    : 'bg-[#130c2e]/85 text-[#f3f0ff] border-white/20 hover:border-[#e2b85b]/70'
              }`}
            >
              {node.label}
              {node.id === 'wishes' && receivedCount > 0 ? ` · ${receivedCount}` : ''}
              {node.id === 'gifts' && treeGifts.length > 0 ? ` · ${treeGifts.length}` : ''}
            </button>
          );
        })}

        {/* Projected sender/recipient username tags directly above every placed 3D gift */}
        {treeGifts.map((gift) => (
          <button
            key={gift.id}
            ref={(el) => {
              giftLabelRefs.current[gift.id] = el;
            }}
            type="button"
            onClick={() => onInspectGift(gift)}
            style={{ left: 0, top: 0, opacity: 0 }}
            className="absolute whitespace-nowrap px-2 py-0.5 rounded-md bg-[#120b2c]/90 border border-[#e2b85b]/50 text-[10px] font-medium text-[#f9e19f] hover:bg-[#e2b85b] hover:text-[#140c30] transition-colors cursor-pointer"
          >
            @{gift.senderUsername} → @{gift.recipientUsername}
          </button>
        ))}
      </div>
    </div>
  );
}
