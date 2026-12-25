import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import qrcode from 'qrcode-generator';
import {
  DEFAULT_URL,
  ISO_POLAR_DEG,
  ISO_YAW,
  PALETTES,
  PLINTH,
  QUIET,
  TILE_H,
  TREE_H,
  TREE_URL,
  clamp01,
  easeInOut,
  easeOutBack,
  normalizeUrl,
  rand,
  smooth,
} from './palettes';
import { buildFallbackClayTree } from './fallbackTree';
import { SakuraSound } from './sound';
import { giftConfig } from '../config/giftConfig';
import {
  applyWalletAppearance,
  disposeGift,
  loadGiftModel,
  updateGiftAppearance,
  type GiftObject,
} from './gifts';

// Ensure UTF-8 encoding support in qrcode-generator
const qrAny = qrcode as unknown as {
  stringToBytes?: (s: string) => number[];
  stringToBytesFuncs?: Record<string, (s: string) => number[]>;
};
if (qrAny.stringToBytesFuncs?.['UTF-8']) {
  qrAny.stringToBytes = qrAny.stringToBytesFuncs['UTF-8'];
}

export interface SakuraEngineCallbacks {
  onProgress?: (percent: number) => void;
  onReady?: () => void;
  onQrChange?: (isQr: boolean) => void;
  onPaletteChange?: (index: number) => void;
  onContextLost?: (lost: boolean) => void;
  onWalletChange?: (index: number) => void;
  onQrAvailability?: (available: boolean) => void;
}

interface TileEntry {
  x: number;
  y: number;
  z: number;
  dark: boolean;
  d: number;
  shade: number;
  delay: number;
}

interface BlockEntry {
  x: number;
  z: number;
  h: number;
  d: number;
  delay: number;
  shade: number;
}

interface TuftEntry {
  x: number;
  z: number;
  h: number;
  a: number;
  lean: number;
  mix: number;
  phase: number;
  cx: number;
  cz: number;
}

interface FlowerEntry {
  x: number;
  z: number;
  y: number;
  s: number;
  mix: number;
  cx: number;
  cz: number;
  phase: number;
}

interface PetalParticle {
  state: 0 | 1 | 2;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  spin: THREE.Vector3;
  t: number;
  s: number;
  phase: number;
}

interface GardenState {
  group: THREE.Group | null;
  tiles: THREE.InstancedMesh | null;
  tileInfo: TileEntry[];
  blocks: THREE.InstancedMesh | null;
  blockInfo: BlockEntry[];
  tufts: THREE.InstancedMesh | null;
  tuftInfo: TuftEntry[];
  flowers: THREE.InstancedMesh | null;
  flowerInfo: FlowerEntry[];
  decals: THREE.InstancedMesh | null;
  tileSize: number;
  builtAt: number;
  intro: boolean;
  settled: boolean;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const LIGHT_TILE = new THREE.Color('#e9e2df');
const LIGHT_TILE_QR = new THREE.Color('#f8f4f2');
const DARK_TILE = new THREE.Color('#bdb2ae');
const SUN_ISO = new THREE.Vector3(5.5, 11, 6.5);
const SUN_TOP = new THREE.Vector3(0.4, 14, 0.6);
const ISO_POLAR = THREE.MathUtils.degToRad(ISO_POLAR_DEG);
const LID_OPEN_MS = 450;
const QR_REVEAL_MS = LID_OPEN_MS + 50;

// Module-level scratch objects (zero per-frame GC allocation)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();
const _col2 = new THREE.Color();
const _camTarget = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _ndc = new THREE.Vector2();

function makePetalGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.05, 0.02, 0.06, 0.07, 0.025, 0.1);
  s.lineTo(0, 0.088);
  s.lineTo(-0.025, 0.1);
  s.bezierCurveTo(-0.06, 0.07, -0.05, 0.02, 0, 0);
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setZ(i, x * x * 9 + (y - 0.05) * (y - 0.05) * 3);
  }
  g.translate(0, -0.05, 0);
  g.scale(1.25, 1.25, 1.25);
  g.computeVertexNormals();
  return g;
}

export class SakuraEngine {
  private readonly mountEl: HTMLElement;
  private readonly heroEl: HTMLElement;
  private readonly uiEl: HTMLElement;
  private readonly greetingEl: HTMLElement | null;
  private readonly callbacks: SakuraEngineCallbacks;
  private readonly canvas: HTMLCanvasElement;
  private readonly wallets = giftConfig.wallets.filter(wallet => wallet.visible);
  private gift: GiftObject | null = null;
  private selectedWallet = -1;
  private qrLoadId = 0;
  private openingAt = -1;
  private qrSurface!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private qrTexture!: THREE.CanvasTexture;
  private qrCanvas!: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sun: THREE.DirectionalLight;
  private readonly world: THREE.Group;
  private readonly treeGroup: THREE.Group;
  private readonly treeProxy: THREE.Group;
  private readonly plinthProxy: THREE.Mesh;
  private readonly groundBlob: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly qrBacking: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly qrBackingMat: THREE.MeshStandardMaterial;
  private readonly tileMat: THREE.MeshPhysicalMaterial;
  private readonly blockMat: THREE.MeshPhysicalMaterial;
  private readonly bladeMat: THREE.MeshPhysicalMaterial;
  private readonly flowerMat: THREE.MeshPhysicalMaterial;
  private readonly decalMat: THREE.MeshStandardMaterial;
  private readonly petalMat: THREE.MeshPhysicalMaterial;
  private readonly petals: THREE.InstancedMesh;
  private readonly petalParticles: PetalParticle[];
  private readonly petalCount: number;
  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Clock();
  private readonly sound = new SakuraSound();
  private readonly isSoftwareGl: boolean;
  private readonly reducedMotion: boolean;
  private readonly resizeObserver: ResizeObserver;
  private readonly envTex: THREE.Texture;

  private readonly canopy = { y: TREE_H * 0.66, rx: 3, ry: 1.3, rz: 3 };
  // Center the shorter gift while leaving space for the lid to rise.
  private readonly frame = { isoR: 30, topR: 30, isoTargetY: 1.65 };

  private readonly colorState = {
    index: 0,
    tint: new THREE.Color(PALETTES[0].tint),
    deep: new THREE.Color(PALETTES[0].deep),
    tintTarget: new THREE.Color(PALETTES[0].tint),
    deepTarget: new THREE.Color(PALETTES[0].deep),
    amt: 0,
    amtTarget: 0,
    dirty: true,
  };

  private readonly treeUniforms: {
    uTint: { value: THREE.Color };
    uAmt: { value: number };
    uTime: { value: number };
    uWind: { value: number };
    uH: { value: number };
  };

  private readonly garden: GardenState = {
    group: null,
    tiles: null,
    tileInfo: [],
    blocks: null,
    blockInfo: [],
    tufts: null,
    tuftInfo: [],
    flowers: null,
    flowerInfo: [],
    decals: null,
    tileSize: 0,
    builtAt: 0,
    intro: true,
    settled: false,
  };

  private currentUrl = DEFAULT_URL;
  private treeShownAt = -1;
  private treeHasMap = false;
  private qrP = 0;
  private qrTarget = 0;
  private qrEase = 0;
  private qrChanged = true;
  private yaw = ISO_YAW;
  private yawVel = 0;
  private yawFrom = ISO_YAW;
  private yawTo = 0;
  private hover = 0;
  private hoverTarget = 0;
  private pulse = 0;
  private breeze = false;
  private autoBloom = false;
  private autoBloomTimer = 0;
  private spawnAcc = 0;
  private petalCursor = 0;
  private rebuildTimer: number | undefined;
  private down: { x: number; y: number; t: number; lastX: number; drag: boolean } | null = null;
  private frameId = 0;
  private isTimerId = false;
  private disposed = false;
  private contextLost = false;
  private lastHoverCheck = 0;

  constructor(
    mountEl: HTMLElement,
    heroEl: HTMLElement,
    uiEl: HTMLElement,
    callbacks: SakuraEngineCallbacks = {},
  ) {
    this.mountEl = mountEl;
    this.heroEl = heroEl;
    this.uiEl = uiEl;
    this.greetingEl = heroEl.querySelector<HTMLElement>('.gift-greeting');
    this.callbacks = callbacks;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.isSoftwareGl = detectSoftwareGl();

    this.treeUniforms = {
      uTint: { value: this.colorState.tint },
      uAmt: { value: 0 },
      uTime: { value: 0 },
      uWind: { value: 0.35 },
      uH: { value: TREE_H },
    };

    // Canvas created inside isolated mount container
    this.canvas = document.createElement('canvas');
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'button');
    this.canvas.setAttribute('aria-disabled', 'true');
    this.canvas.setAttribute('aria-label', 'Christmas gift');
    this.mountEl.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
    // Keep screen orientation stable all the way into the top-down QR view
    this.camera.up.set(0, 0, -1);

    const hemi = new THREE.HemisphereLight(0xfff6f2, 0xe8cdc7, 1.25);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff0e9, 2.3);
    this.sun.position.copy(SUN_ISO);
    this.sun.castShadow = !this.isSoftwareGl;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, {
      left: -7.5,
      right: 7.5,
      top: 7.5,
      bottom: -7.5,
      near: 1,
      far: 40,
    });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.025;
    this.scene.add(this.sun);

    const fill = new THREE.DirectionalLight(0xffe2e8, 0.55);
    fill.position.set(-7, 4, -3);
    this.scene.add(fill);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    // Soft radial contact shadow under the plinth
    this.groundBlob = this.createGroundShadow();

    // Shared clay materials
    this.tileMat = this.createClay({ color: 0xffffff, roughness: 0.9, sheen: 0.2 });
    this.blockMat = this.createClay({ color: 0xffffff, roughness: 0.85, sheen: 0.15 });
    this.bladeMat = this.createClay({ color: 0xffffff, roughness: 0.75 });
    this.flowerMat = this.createClay({ color: 0xffffff, roughness: 0.7 });
    this.decalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      transparent: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.qrBackingMat = new THREE.MeshStandardMaterial({
      color: 0xf7f2f0,
      roughness: 0.95,
      transparent: true,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.qrBacking = new THREE.Mesh(
      new THREE.PlaneGeometry(PLINTH, PLINTH),
      this.qrBackingMat,
    );
    this.qrBacking.rotation.x = -Math.PI / 2;
    this.qrBacking.position.y = 0.014;
    this.qrBacking.receiveShadow = true;

    this.petalMat = this.createClay({
      color: 0xffffff,
      roughness: 0.7,
      side: THREE.DoubleSide,
      transparent: true,
      sheen: 0.6,
    });

    // Tree group + invisible raycast proxy
    this.treeGroup = new THREE.Group();
    this.world.add(this.treeGroup);
    this.treeProxy = new THREE.Group();
    this.treeGroup.add(this.treeProxy);

    this.plinthProxy = new THREE.Mesh(
      new THREE.BoxGeometry(PLINTH, 1.4, PLINTH),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.plinthProxy.position.y = 0.2;
    this.world.add(this.plinthProxy);

    // Falling 3D curved petals
    this.petalCount = this.reducedMotion ? 60 : 180;
    this.petals = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.08, 0), this.petalMat, this.petalCount);
    this.petals.castShadow = !this.isSoftwareGl;
    this.petals.frustumCulled = false;
    this.world.add(this.petals);

    this.petalParticles = Array.from({ length: this.petalCount }, () => ({
      state: 0,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      r: new THREE.Euler(),
      spin: new THREE.Vector3(),
      t: 0,
      s: 1,
      phase: 0,
    }));

    for (let i = 0; i < this.petalCount; i++) {
      this.petals.setMatrixAt(i, _mat4.makeScale(0, 0, 0));
      this.petals.setColorAt(i, _col.setHSL(0, 0, rand(0.82, 1)));
    }
    this.petals.instanceMatrix.needsUpdate = true;
    if (this.petals.instanceColor) this.petals.instanceColor.needsUpdate = true;

    // Event bindings
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.uiEl);
    if (this.greetingEl) this.resizeObserver.observe(this.greetingEl);
    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('keydown', this.handleKeyDown);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.layout();
    void this.loadGift();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.scheduleTick();
  }

  private createClay = (
    opts: THREE.MeshPhysicalMaterialParameters,
  ): THREE.MeshPhysicalMaterial => {
    return new THREE.MeshPhysicalMaterial({
      roughness: 0.82,
      metalness: 0,
      sheen: 0.4,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#ffffff'),
      ...opts,
    });
  };

  private createGroundShadow(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    if (g) {
      const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
      grd.addColorStop(0, 'rgba(140,80,85,0.42)');
      grd.addColorStop(0.45, 'rgba(140,80,85,0.16)');
      grd.addColorStop(1, 'rgba(140,80,85,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(PLINTH * 1.9, PLINTH * 1.9),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -TILE_H - 0.02;
    this.world.add(blob);

    const catcher = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.ShadowMaterial({ color: 0x8a4f55, opacity: 0.12 }),
    );
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = -TILE_H - 0.015;
    catcher.receiveShadow = true;
    this.world.add(catcher);

    return blob;
  }

  private patchTreeMaterial = (mat: THREE.MeshPhysicalMaterial): void => {
    const uniforms = this.treeUniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime; uniform float uWind; uniform float uH;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float hN = clamp(transformed.y / uH, 0.0, 1.0);
          float bend = hN * hN;
          float sw = sin(uTime*1.25 + transformed.x*0.3) * 0.6 + sin(uTime*2.05 + transformed.z*0.45) * 0.4;
          transformed.x += sw * bend * uWind * 0.13;
          transformed.z += cos(uTime*1.05 + transformed.x*0.35) * bend * uWind * 0.08;
          float flutter = smoothstep(0.42, 0.8, hN);
          transformed += normal * sin(uTime*4.2 + position.x*7.0 + position.z*6.0) * 0.018 * flutter * uWind;`,
        );

      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uTint; uniform float uAmt;
          vec3 sakuraHSV(vec3 c){
            vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
            vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
            vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
            float d = q.x - min(q.w, q.y);
            return vec3(abs(q.z + (q.w - q.y) / (6.0*d + 1e-10)), d / (q.x + 1e-10), q.x);
          }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          {
            vec3 lin = diffuseColor.rgb;
            vec3 s = pow(max(lin, vec3(0.0)), vec3(1.0/2.2));
            vec3 hsv = sakuraHSV(s);
            float pinkHue = clamp(smoothstep(0.80, 0.90, hsv.x) + (1.0 - smoothstep(0.0, 0.03, hsv.x)), 0.0, 1.0);
            float pinkM  = pinkHue * smoothstep(0.42, 0.6, hsv.z);
            float whiteM = (1.0 - smoothstep(0.10, 0.22, hsv.y)) * smoothstep(0.55, 0.75, hsv.z);
            float m = max(pinkM, whiteM);
            float lum = dot(s, vec3(0.299, 0.587, 0.114));
            float whiteness = 1.0 - smoothstep(0.06, 0.32, hsv.y);
            vec3 tintS = pow(uTint, vec3(1.0/2.2));
            vec3 rec = mix(tintS, vec3(1.0), whiteness * 0.7) * (lum / 0.8);
            rec = pow(clamp(rec, 0.0, 1.0), vec3(2.2));
            diffuseColor.rgb = mix(lin, rec, m * uAmt);
          }`,
        );
    };
    mat.customProgramCacheKey = () => 'sakura-tree-v2';
  };

  private addTreeProxy(w: number, d: number): void {
    const inv = new THREE.MeshBasicMaterial({ visible: false });
    const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), inv);
    crown.scale.set(w * 0.47, TREE_H * 0.3, d * 0.47);
    crown.position.y = this.canopy.y;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, TREE_H * 0.6, 10), inv);
    trunk.position.y = TREE_H * 0.3;
    this.treeProxy.add(crown, trunk);
  }

  private async loadGift(): Promise<void> {
    // Small festive bulbs stay at the edge of the original tiled plinth.
    const bulbGeometry = new THREE.SphereGeometry(0.065, 10, 8);
    const bulbMaterials = ['#a9322a', '#d9ad59', '#275946'].map(color =>
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25, roughness: 0.4 }));
    for (let i = 0; i < 28; i++) {
      const side = Math.floor(i / 7), along = -2.75 + (i % 7) * (5.5 / 6);
      const bulb = new THREE.Mesh(bulbGeometry, bulbMaterials[i % bulbMaterials.length]);
      const edge = 3.18;
      bulb.position.set(side === 0 ? along : side === 1 ? edge : side === 2 ? -along : -edge,
        0.12, side === 0 ? -edge : side === 1 ? along : side === 2 ? edge : -along);
      this.world.add(bulb);
    }
    this.qrCanvas = document.createElement('canvas');
    this.qrCanvas.width = 1024;
    this.qrCanvas.height = 1024;
    this.qrTexture = new THREE.CanvasTexture(this.qrCanvas);
    this.qrTexture.colorSpace = THREE.SRGBColorSpace;
    this.qrTexture.magFilter = THREE.NearestFilter;
    this.qrTexture.minFilter = THREE.LinearFilter;
    this.qrSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(PLINTH * 0.91, PLINTH * 0.91),
      new THREE.MeshBasicMaterial({ map: this.qrTexture, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.qrSurface.rotation.x = -Math.PI / 2;
    this.qrSurface.position.y = 0.065;
    this.qrSurface.renderOrder = 5;
    this.world.add(this.qrSurface);
    this.setWallet(0);
    const gift = await loadGiftModel();
    if (this.disposed) {
      disposeGift(gift);
      return;
    }
    this.gift = gift;
    this.treeGroup.add(gift.group);
    const wallet = this.wallets[this.selectedWallet];
    if (wallet) {
      applyWalletAppearance(gift, wallet, true);
      this.canvas.removeAttribute('aria-disabled');
    }
    this.markTreeReady();
  }

  public setWallet(index: number): void {
    const wallet = this.wallets[index];
    if (this.disposed || !wallet) return;
    if (this.qrTarget === 1) this.setQr(false);
    this.openingAt = -1;
    if (index === this.selectedWallet) return;
    this.selectedWallet = index;
    if (this.gift) applyWalletAppearance(this.gift, wallet, this.reducedMotion);
    this.canvas.setAttribute('aria-label', `Open the ${wallet.name} gift to reveal its QR code`);
    this.callbacks.onWalletChange?.(this.selectedWallet);
    this.callbacks.onQrAvailability?.(false);
    const request = ++this.qrLoadId;
    const ctx = this.qrCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fffdf7'; ctx.fillRect(0, 0, 1024, 1024);
    ctx.textAlign = 'center'; ctx.fillStyle = '#23483a';
    ctx.font = 'bold 52px sans-serif'; ctx.fillText(wallet.name, 512, 400);
    ctx.font = '36px sans-serif'; ctx.fillText('QR code coming soon', 512, 490);
    ctx.font = '26px sans-serif'; ctx.fillStyle = '#716a5d';
    ctx.fillText('Add your wallet QR image to continue', 512, 550);
    this.qrTexture.needsUpdate = true;
    const image = new Image();
    image.onload = () => {
      if (request !== this.qrLoadId || this.disposed) return;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1024, 1024);
      const ratio = Math.min(928 / image.naturalWidth, 928 / image.naturalHeight);
      const width = image.naturalWidth * ratio, height = image.naturalHeight * ratio;
      ctx.drawImage(image, (1024 - width) / 2, (1024 - height) / 2, width, height);
      this.qrTexture.needsUpdate = true;
      this.callbacks.onQrAvailability?.(true);
    };
    image.onerror = () => { if (request === this.qrLoadId && !this.disposed) this.callbacks.onQrAvailability?.(false); };
    image.src = wallet.qrPath;
  }

  public openWallet(index: number): void {
    if (!this.gift || this.qrTarget === 1 || !this.wallets[index]) return;
    if (index !== this.selectedWallet) this.setWallet(index);
    if (this.openingAt >= 0) return;
    if (this.reducedMotion || this.qrP > 0) this.setQr(true);
    else this.openingAt = performance.now();
  }

  private loadTree(): void {
    const loader = new GLTFLoader();
    loader.load(
      TREE_URL,
      (gltf) => {
        if (this.disposed) return;
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scaleFactor = TREE_H / (size.y || 1);
        const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

        root.traverse((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          const m = o as THREE.Mesh;
          const g = m.geometry.clone();
          g.applyMatrix4(m.matrixWorld);
          g.translate(-center.x, -box.min.y, -center.z);
          g.scale(scaleFactor, scaleFactor, scaleFactor);
          if (!g.attributes.normal) g.computeVertexNormals();
          const src = m.material as THREE.MeshStandardMaterial;
          const mat = this.createClay({
            map: src.map || null,
            normalMap: src.normalMap || null,
            color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
            roughness: 0.8,
            sheen: 0.45,
            side: THREE.FrontSide,
          });
          if (mat.map) {
            mat.map.colorSpace = THREE.SRGBColorSpace;
            mat.map.anisotropy = Math.min(4, maxAniso);
            this.treeHasMap = true;
          }
          this.patchTreeMaterial(mat);
          const mesh = new THREE.Mesh(g, mat);
          mesh.castShadow = !this.isSoftwareGl;
          mesh.receiveShadow = true;
          this.treeGroup.add(mesh);
        });

        const w = size.x * scaleFactor;
        const d = size.z * scaleFactor;
        this.canopy.y = TREE_H * 0.68;
        this.canopy.rx = w * 0.4;
        this.canopy.rz = d * 0.4;
        this.canopy.ry = TREE_H * 0.22;
        this.addTreeProxy(w, d);
        this.markTreeReady();
      },
      (ev) => {
        if (this.disposed) return;
        if (ev.total > 0) {
          this.callbacks.onProgress?.(Math.round((ev.loaded / ev.total) * 92));
        }
      },
      () => {
        if (this.disposed) return;
        // Graceful sculpted clay fallback tree if external GLB cannot be fetched
        buildFallbackClayTree(
          this.treeGroup,
          this.createClay,
          this.patchTreeMaterial,
          this.canopy,
          TREE_H,
        );
        this.colorState.amtTarget = 0;
        this.treeHasMap = false;
        this.addTreeProxy(6, 6);
        this.markTreeReady();
      },
    );
  }

  private markTreeReady(): void {
    this.callbacks.onProgress?.(100);
    this.callbacks.onReady?.();
    this.treeShownAt = this.clock.elapsedTime;
    this.buildGarden(this.currentUrl, true);
  }

  private buildGarden(text: string, intro = false): void {
    // Neutral tiles, never a generated or placeholder payment QR.
    const q = { getModuleCount: () => 21, isDark: (_r: number, _c: number) => false };
    void text;
    const N = q.getModuleCount();
    const G = N + QUIET * 2;
    const tile = PLINTH / G;

    if (this.garden.group) {
      this.world.remove(this.garden.group);
      this.garden.group.traverse((o) => {
        if (o === this.qrBacking) return;
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
          (mesh as THREE.InstancedMesh).dispose();
        }
      });
    }

    const grp = new THREE.Group();
    this.world.add(grp);
    const toPos = (r: number, c: number): [number, number] => [
      (c - G / 2 + 0.5) * tile,
      (r - G / 2 + 0.5) * tile,
    ];
    const half = PLINTH / 2;

    // Ground tiles
    const tileGeo = new RoundedBoxGeometry(
      tile * 0.93,
      TILE_H,
      tile * 0.93,
      2,
      Math.min(tile * 0.16, 0.045),
    );
    const tiles = new THREE.InstancedMesh(tileGeo, this.tileMat, G * G);
    tiles.castShadow = !this.isSoftwareGl;
    tiles.receiveShadow = true;
    const tileInfo: TileEntry[] = [];
    let idx = 0;
    for (let r = 0; r < G; r++) {
      for (let c = 0; c < G; c++) {
        const qr = r - QUIET;
        const qc = c - QUIET;
        const dark = qr >= 0 && qr < N && qc >= 0 && qc < N && q.isDark(qr, qc);
        const [x, z] = toPos(r, c);
        const d = Math.hypot(x, z) / (half * 1.42);
        const y = -TILE_H / 2 + rand(-0.006, 0.006) - (dark ? 0.008 : 0);
        const shade = rand(-0.025, 0.025);
        tileInfo.push({ x, y, z, dark, d, shade, delay: d * 0.75 + rand(0, 0.12) });
        tiles.setColorAt(idx++, dark ? DARK_TILE : LIGHT_TILE);
      }
    }
    tiles.frustumCulled = false;

    // Blossom blocks on dark modules
    const blockGeo = new RoundedBoxGeometry(tile * 0.97, tile, tile * 0.97, 2, tile * 0.15);
    const blockInfo: BlockEntry[] = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!q.isDark(r, c)) continue;
        const [x, z] = toPos(r + QUIET, c + QUIET);
        const d = Math.hypot(x, z) / (half * 1.1);
        const h = tile * (0.55 + 1.6 * Math.pow(clamp01(1 - d), 1.5) + rand(0, 0.45));
        blockInfo.push({
          x,
          z,
          h,
          d,
          delay: clamp01(d) * 0.75 + rand(0, 0.2),
          shade: rand(-0.06, 0.05),
        });
      }
    }
    const blocks = new THREE.InstancedMesh(blockGeo, this.blockMat, blockInfo.length);
    blocks.castShadow = !this.isSoftwareGl;
    blocks.receiveShadow = true;
    blocks.frustumCulled = false;

    // Pink grass tufts & tiny blossoms on the three finder patterns
    const finders: Array<[number, number]> = [
      [3, 3],
      [3, N - 4],
      [N - 4, 3],
    ];
    const bladeGeo = new THREE.ConeGeometry(0.042, 1, 5, 1, false);
    bladeGeo.translate(0, 0.5, 0);
    const flowerGeo = new THREE.IcosahedronGeometry(0.045, 1);
    const BLADES = 0;
    const FLOWERS = 0;
    const tufts = new THREE.InstancedMesh(bladeGeo, this.bladeMat, finders.length * BLADES);
    const flowers = new THREE.InstancedMesh(
      flowerGeo,
      this.flowerMat,
      finders.length * FLOWERS,
    );
    tufts.castShadow = !this.isSoftwareGl;
    flowers.castShadow = !this.isSoftwareGl;
    tufts.frustumCulled = false;
    flowers.frustumCulled = false;

    const tuftInfo: TuftEntry[] = [];
    const flowerInfo: FlowerEntry[] = [];
    const tuftR = tile * 3.1;
    for (const [fr, fc] of finders) {
      const [cx, cz] = toPos(fr + QUIET, fc + QUIET);
      for (let b = 0; b < BLADES; b++) {
        const a = rand(0, Math.PI * 2);
        const rr = Math.sqrt(Math.random()) * tuftR;
        const x = cx + Math.cos(a) * rr;
        const z = cz + Math.sin(a) * rr;
        const lean = 0.15 + (rr / tuftR) * 0.55;
        const h = rand(0.18, 0.4) * (1 - (rr / tuftR) * 0.4);
        tuftInfo.push({ x, z, h, a, lean, mix: Math.random(), phase: rand(0, 6.28), cx, cz });
      }
      for (let f = 0; f < FLOWERS; f++) {
        const a = rand(0, Math.PI * 2);
        const rr = Math.sqrt(Math.random()) * tuftR * 0.8;
        flowerInfo.push({
          x: cx + Math.cos(a) * rr,
          z: cz + Math.sin(a) * rr,
          y: rand(0.18, 0.34),
          s: rand(0.7, 1.25),
          mix: rand(0.55, 1),
          cx,
          cz,
          phase: rand(0, 6.28),
        });
      }
    }

    // Fallen petals resting on the plinth
    const decalGeo = new THREE.CircleGeometry(1, 9);
    decalGeo.rotateX(-Math.PI / 2);
    const decalCount = 0;
    const decals = new THREE.InstancedMesh(decalGeo, this.decalMat, decalCount);
    decals.receiveShadow = true;
    for (let k = 0; k < decalCount; k++) {
      let x = 0;
      let z = 0;
      do {
        x = rand(-half * 0.96, half * 0.96);
        z = rand(-half * 0.96, half * 0.96);
      } while (Math.hypot(x, z) < 0.55);
      _quat.setFromEuler(_euler.set(rand(-0.15, 0.15), rand(0, Math.PI * 2), rand(-0.15, 0.15)));
      const s = rand(0.035, 0.065);
      _mat4.compose(_pos.set(x, 0.016, z), _quat, _scale.set(s, 1, s * 0.62));
      decals.setMatrixAt(k, _mat4);
      decals.setColorAt(k, _col.setHSL(0, 0, rand(0.86, 1)));
    }
    decals.instanceMatrix.needsUpdate = true;
    if (decals.instanceColor) decals.instanceColor.needsUpdate = true;
    decals.computeBoundingSphere();

    grp.add(tiles, blocks, tufts, flowers, decals, this.qrBacking);
    Object.assign(this.garden, {
      group: grp,
      tiles,
      tileInfo,
      blocks,
      blockInfo,
      tufts,
      tuftInfo,
      flowers,
      flowerInfo,
      decals,
      tileSize: tile,
      builtAt: performance.now() / 1000,
      intro,
      settled: false,
    });
    this.colorState.dirty = true;
    this.updateGarden(true);
  }

  private updateGarden(force = false): void {
    const { tiles, tileInfo, blocks, blockInfo, tufts, tuftInfo, flowers, flowerInfo, decals } =
      this.garden;
    if (!tiles || !blocks || !tufts || !flowers || !decals) return;

    const now = performance.now() / 1000;
    const since = now - this.garden.builtAt;
    const rippling = since < 2.2 || !this.garden.settled;
    this.garden.settled = since >= 2.2;
    const e = this.qrEase;

    if (force || rippling || this.qrChanged) {
      for (let i = 0; i < tileInfo.length; i++) {
        const t = tileInfo[i];
        const k = clamp01((since - t.delay * 0.9) / 0.6);
        let y = t.y;
        let s = 1;
        if (this.garden.intro) {
          y -= (1 - easeOutBack(k)) * 0.9;
          s = Math.max(0.001, Math.min(1, k * 1.6));
        } else {
          y += Math.sin(k * Math.PI) * 0.12;
        }
        s *= 1 + 0.075 * e;
        _mat4.compose(_pos.set(t.x, y, t.z), _quat.identity(), _scale.set(s, 1, s));
        tiles.setMatrixAt(i, _mat4);
        _col.copy(t.dark ? DARK_TILE : LIGHT_TILE).lerp(t.dark ? DARK_TILE : LIGHT_TILE_QR, e);
        _col.offsetHSL(0, 0, t.shade * (1 - e));
        tiles.setColorAt(i, _col);
      }
      tiles.instanceMatrix.needsUpdate = true;
      if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
    }

    if (force || rippling || this.qrChanged || this.colorState.dirty) {
      for (let i = 0; i < blockInfo.length; i++) {
        const b = blockInfo[i];
        const local = clamp01((this.qrP - 0.28 - b.delay * 0.32) / 0.34);
        let s = local > 0 ? easeOutBack(local) : 0;
        if (!this.garden.intro && rippling && this.qrP > 0.99) {
          const k = clamp01((since - b.delay * 0.6) / 0.45);
          s *= 1 + Math.sin(k * Math.PI) * 0.35;
        }
        const hy = Math.max(0.0001, b.h * s);
        const xz =
          Math.max(0.0001, Math.min(1, 0.35 + 0.65 * s)) * (1 + 0.07 * this.qrEase);
        _mat4.compose(
          _pos.set(b.x, hy / 2 - 0.01, b.z),
          _quat.identity(),
          _scale.set(xz, hy / this.garden.tileSize, xz),
        );
        blocks.setMatrixAt(i, _mat4);
        if (this.colorState.dirty || force) {
          _col.copy(this.colorState.deep).offsetHSL(0, 0, b.shade * 0.6);
          blocks.setColorAt(i, _col);
        }
      }
      blocks.instanceMatrix.needsUpdate = true;
      if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
      blocks.visible = this.qrP > 0.2;
    }

    const tuftScale = 1 - smooth(this.qrP / 0.35);
    const introK = this.garden.intro ? easeOutBack(clamp01((since - 0.7) / 0.8)) : 1;
    const ts = Math.max(0.0001, tuftScale * introK);
    tufts.visible = ts > 0.002;
    flowers.visible = ts > 0.002;

    if (tufts.visible) {
      const t = this.clock.elapsedTime;
      const w = this.treeUniforms.uWind.value;
      for (let i = 0; i < tuftInfo.length; i++) {
        const b = tuftInfo[i];
        const sway = Math.sin(t * 2.2 + b.phase) * 0.1 * w;
        _euler.set(Math.sin(b.a) * b.lean + sway, 0, -Math.cos(b.a) * b.lean + sway * 0.6, 'XYZ');
        _quat.setFromEuler(_euler);
        _mat4.compose(
          _pos.set(b.cx + (b.x - b.cx) * ts, 0, b.cz + (b.z - b.cz) * ts),
          _quat,
          _scale.set(ts, b.h * ts, ts),
        );
        tufts.setMatrixAt(i, _mat4);
        if (this.colorState.dirty || force) {
          _col
            .copy(this.colorState.deep)
            .lerp(_col2.copy(this.colorState.tint), 0.25 + b.mix * 0.75);
          tufts.setColorAt(i, _col);
        }
      }
      for (let i = 0; i < flowerInfo.length; i++) {
        const f = flowerInfo[i];
        const bob = Math.sin(t * 2 + f.phase) * 0.012 * (0.5 + w);
        _mat4.compose(
          _pos.set(f.cx + (f.x - f.cx) * ts, (f.y + bob) * ts, f.cz + (f.z - f.cz) * ts),
          _quat.identity(),
          _scale.setScalar(f.s * ts),
        );
        flowers.setMatrixAt(i, _mat4);
        if (this.colorState.dirty || force) {
          _col.copy(this.colorState.tint).lerp(_col2.set('#ffffff'), 1 - f.mix * 0.6);
          flowers.setColorAt(i, _col);
        }
      }
      tufts.instanceMatrix.needsUpdate = true;
      flowers.instanceMatrix.needsUpdate = true;
      if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
      if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    }

    this.qrBackingMat.opacity = smooth((this.qrP - 0.25) / 0.4);
    this.qrBacking.visible = this.qrBackingMat.opacity > 0.01;
    this.decalMat.opacity =
      (1 - smooth(this.qrP / 0.35)) *
      (this.garden.intro ? clamp01((since - 0.9) / 0.8) : 1);
    decals.visible = this.decalMat.opacity > 0.01;
  }

  private spawnPetal(burst = false): void {
    for (let n = 0; n < this.petalCount; n++) {
      const i = (this.petalCursor + n) % this.petalCount;
      if (this.petalParticles[i].state !== 0) continue;
      this.petalCursor = i + 1;
      const pt = this.petalParticles[i];
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random());
      pt.p.set(
        Math.cos(a) * r * this.canopy.rx,
        this.canopy.y + rand(-1, 0.6) * this.canopy.ry,
        Math.sin(a) * r * this.canopy.rz,
      );
      if (burst) {
        _dir.set(pt.p.x, rand(0.2, 1.2), pt.p.z).normalize();
        pt.v.copy(_dir).multiplyScalar(rand(1.2, 2.8));
      } else {
        pt.v.set(rand(-0.1, 0.1), rand(-0.2, 0), rand(-0.1, 0.1));
      }
      pt.r.set(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28));
      pt.spin.set(rand(-3, 3), rand(-2, 2), rand(-3, 3));
      pt.s = rand(0.75, 1.25);
      pt.phase = rand(0, 6.28);
      pt.state = 1;
      pt.t = 0;
      return;
    }
  }

  private updatePetals(dt: number, t: number): void {
    const wind = this.treeUniforms.uWind.value;
    const treeVisible = this.treeGroup.scale.y > 0.5 && this.treeShownAt >= 0;
    if (!this.reducedMotion && treeVisible && this.qrTarget === 0) {
      this.spawnAcc += dt * (this.reducedMotion ? 1 : 2.5 + wind * 11);
      while (this.spawnAcc > 1) {
        this.spawnAcc -= 1;
        this.spawnPetal(false);
      }
    }
    const half = PLINTH / 2;
    for (let i = 0; i < this.petalCount; i++) {
      const pt = this.petalParticles[i];
      if (pt.state === 0) continue;
      let scale = pt.s;
      if (pt.state === 1) {
        pt.v.y += (-0.5 - pt.v.y) * dt * 1.6;
        pt.v.x += (wind * 1.1 - 0.15 - pt.v.x) * dt * 0.9;
        pt.v.z += (wind * 0.35 - pt.v.z) * dt * 0.9;
        pt.p.addScaledVector(pt.v, dt);
        pt.p.x += Math.sin(t * 2.3 + pt.phase) * dt * 0.35;
        pt.p.z += Math.cos(t * 1.9 + pt.phase) * dt * 0.25;
        pt.r.x += pt.spin.x * dt;
        pt.r.y += pt.spin.y * dt;
        pt.r.z += pt.spin.z * dt;
        if (pt.p.y <= 0.022 && Math.abs(pt.p.x) < half && Math.abs(pt.p.z) < half) {
          pt.p.y = 0.022;
          pt.state = 2;
          pt.t = rand(3, 7);
          pt.r.set(-Math.PI / 2 + rand(-0.2, 0.2), 0, rand(0, 6.28));
        } else if (pt.p.y < -4) {
          pt.state = 0;
        }
      } else if (pt.state === 2) {
        pt.t -= dt;
        if (this.qrTarget === 1) pt.t -= dt * 6;
        scale *= clamp01(pt.t);
        if (pt.t <= 0) pt.state = 0;
      }
      if (pt.state === 0) {
        this.petals.setMatrixAt(i, _mat4.makeScale(0, 0, 0));
      } else {
        _quat.setFromEuler(pt.r);
        _mat4.compose(pt.p, _quat, _scale.setScalar(Math.max(scale, 0.0001)));
        this.petals.setMatrixAt(i, _mat4);
      }
    }
    this.petals.instanceMatrix.needsUpdate = true;
    this.petalMat.opacity = 1 - smooth((this.qrP - 0.4) / 0.4);
    this.petals.visible = this.petalMat.opacity > 0.01;
  }

  public layout(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.heroEl.clientWidth);
    const h = Math.max(1, this.heroEl.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;

    const uiRect = this.uiEl.getBoundingClientRect();
    const heroRect = this.heroEl.getBoundingClientRect();
    const uiTop = uiRect.top - heroRect.top;
    const uiH = Math.max(0, h - uiTop + 10);
    const topPad = this.greetingEl
      ? this.greetingEl.getBoundingClientRect().bottom - heroRect.top + 10
      : Math.min(40, h * 0.04);
    const avail = Math.max(1, h - uiH - topPad);

    this.camera.setViewOffset(w, h, 0, (uiH - topPad) / 2, w, h);
    this.camera.updateProjectionMatrix();

    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const k = h / avail;
    const aspect = w / h;
    this.frame.isoR = Math.max((5.1 * k) / t, 5.0 / (t * aspect));
    this.frame.topR = Math.max((PLINTH * 0.55 * k) / t, (PLINTH * 0.58) / (t * aspect));
  }

  private hitTest(clientX: number, clientY: number): 'plinth' | 'gift' | null {
    if (!this.gift || this.selectedWallet < 0) return null;
    const r = this.canvas.getBoundingClientRect();
    _ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(_ndc, this.camera);
    if (this.qrTarget === 1) return this.raycaster.intersectObject(this.plinthProxy, false).length ? 'plinth' : null;
    if (!this.treeGroup.visible) return null;
    return this.raycaster.intersectObject(this.gift.group, true).length ? 'gift' : null;
  }

  private handleResize = (): void => {
    this.layout();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY, t: performance.now(), lastX: e.clientX, drag: false };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.down) {
      const dx = e.clientX - this.down.lastX;
      this.down.lastX = e.clientX;
      if (!this.down.drag && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 7) {
        this.down.drag = true;
      }
      if (this.down.drag && this.qrTarget === 0 && this.qrP < 0.01) {
        this.yaw += dx * 0.0075;
        this.yawVel = (dx * 0.0075) / 0.016;
        this.canvas.classList.add('is-grabbing');
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const now = performance.now();
      if (now - this.lastHoverCheck < 30) return;
      this.lastHoverCheck = now;
      const hit = this.hitTest(e.clientX, e.clientY);
      this.hoverTarget = hit === 'gift' && !this.reducedMotion ? 1 : 0;
      this.canvas.classList.toggle('is-pointer', hit !== null);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.down) return;
    const wasTap = !this.down.drag && performance.now() - this.down.t < 550;
    this.canvas.classList.remove('is-grabbing');
    if (wasTap) {
      if (this.qrTarget === 1) this.setQr(false);
      else if (this.hitTest(e.clientX, e.clientY) === 'gift') this.openWallet(this.selectedWallet);
    }
    this.down = null;
  };

  private handlePointerCancel = (): void => {
    this.down = null;
    this.canvas.classList.remove('is-grabbing');
  };

  private handlePointerLeave = (): void => {
    this.hoverTarget = 0;
    this.canvas.classList.remove('is-pointer');
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) this.toggleQr();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.cancelScheduled();
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.callbacks.onContextLost?.(false);
    this.scheduleTick();
  };

  public setQr(on: boolean): void {
    if (!this.gift || this.selectedWallet < 0) return;
    this.openingAt = -1;
    if ((this.qrTarget === 1) === on) return;
    this.qrTarget = on ? 1 : 0;
    const name = this.wallets[this.selectedWallet].name;
    this.canvas.setAttribute('aria-label', on ? `Back to the ${name} gift` : `Open the ${name} gift to reveal its QR code`);
    if (on) {
      this.hoverTarget = 0;
      if (this.qrP === 0) {
        this.yawFrom = this.yaw;
        this.yawTo = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2;
      }
      this.yawVel = 0;
      if (!this.reducedMotion) for (let i = 0; i < 70; i++) this.spawnPetal(true);
    }
    this.sound.arp(on);
    this.callbacks.onQrChange?.(on);
  }

  public toggleQr(): void {
    if (this.qrTarget === 1) this.setQr(false);
    else this.openWallet(this.selectedWallet);
  }

  public setUrl(rawUrl: string, immediate = false): void {
    const next = normalizeUrl(rawUrl);
    this.currentUrl = next;
    if (this.rebuildTimer !== undefined) window.clearTimeout(this.rebuildTimer);
    if (immediate) {
      if (this.treeShownAt >= 0) this.buildGarden(next, false);
    } else {
      this.rebuildTimer = window.setTimeout(() => {
        if (this.treeShownAt >= 0) this.buildGarden(this.currentUrl, false);
      }, 380);
    }
  }

  public setPalette(index: number, burst = true): void {
    const safeIdx = ((index % PALETTES.length) + PALETTES.length) % PALETTES.length;
    this.colorState.index = safeIdx;
    this.colorState.tintTarget.set(PALETTES[safeIdx].tint);
    this.colorState.deepTarget.set(PALETTES[safeIdx].deep);
    // Keep original Higgsfield texture on palette 0 if loaded; recolor on all others
    this.colorState.amtTarget = safeIdx === 0 && !this.treeHasMap ? 0 : safeIdx === 0 ? 0 : 1;
    this.callbacks.onPaletteChange?.(safeIdx);
    if (burst && this.qrTarget === 0) {
      this.pulse = 1;
      for (let n = 0; n < 24; n++) this.spawnPetal(true);
    }
  }

  public setAutoBloom(enabled: boolean): void {
    this.autoBloom = enabled;
    if (enabled) {
      this.autoBloomTimer = 0;
      this.setPalette((this.colorState.index + 1) % PALETTES.length, true);
      this.sound.arp(true);
    }
  }

  public setBreeze(enabled: boolean): void {
    this.breeze = enabled;

  }

  public toggleSound(): Promise<boolean> {
    return this.sound.toggle();
  }

  public setVolume(volume: number): void { this.sound.setVolume(volume); }

  private cancelScheduled(): void {
    if (this.isTimerId) {
      window.clearTimeout(this.frameId);
    } else {
      cancelAnimationFrame(this.frameId);
    }
    this.frameId = 0;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.isTimerId = true;
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || this.contextLost) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.isTimerId = true;
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimerId = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimerId = true;
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleTick(): void {
    if (this.disposed || this.contextLost) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.isTimerId = false;
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed || this.contextLost) return;

    const elapsed = this.clock.getDelta();
    const dt = Math.min(elapsed, 0.05);
    const t = this.clock.elapsedTime;
    this.treeUniforms.uTime.value = t;

    // Keep the lid and QR on one timeline. Switching wallets cancels the
    // pending reveal by clearing openingAt, without a delayed callback.
    const openingMs = this.openingAt < 0 ? 0 : performance.now() - this.openingAt;
    if (openingMs >= QR_REVEAL_MS) this.setQr(true);
    const prevP = this.qrP;
    const qrStep = this.reducedMotion ? 1 : elapsed / 1.7;
    this.qrP =
      this.qrTarget > this.qrP
        ? Math.min(this.qrTarget, this.qrP + qrStep)
        : Math.max(this.qrTarget, this.qrP - qrStep);
    this.qrChanged = this.qrP !== prevP;
    this.qrEase = easeInOut(this.qrP);

    // Restore the exact drag angle on the final frame of the return.
    if (this.qrTarget === 0 && prevP === 0) {
      if (!this.down) {
        this.yaw += this.yawVel * dt;
        this.yawVel *= Math.pow(0.04, dt);
      }
    } else {
      this.yaw = THREE.MathUtils.lerp(this.yawFrom, this.yawTo, this.qrEase);
      if (this.qrP === 0) this.yawVel = 0;
    }
    this.world.rotation.y = this.yaw;

    // Camera transition: isometric hero <-> straight top view
    const polar = THREE.MathUtils.lerp(ISO_POLAR, 0.0001, this.qrEase);
    const radius = THREE.MathUtils.lerp(this.frame.isoR, this.frame.topR, this.qrEase);
    _camTarget.set(0, THREE.MathUtils.lerp(this.frame.isoTargetY, 0, this.qrEase), 0);
    this.camera.position.set(
      0,
      _camTarget.y + Math.cos(polar) * radius,
      Math.sin(polar) * radius,
    );
    this.camera.lookAt(_camTarget);
    this.sun.position.lerpVectors(SUN_ISO, SUN_TOP, this.qrEase);
    this.groundBlob.material.opacity =
      (this.treeShownAt >= 0 ? smooth((t - this.treeShownAt) / 1.2) : 0) *
      (1 - this.qrEase * 0.85);

    // Wind sway strength
    const windTarget = this.breeze ? 1 : 0.32;
    this.treeUniforms.uWind.value +=
      (windTarget - this.treeUniforms.uWind.value) * (1 - Math.exp(-dt * 1.5));

    // Smooth color transitions
    const ck = 1 - Math.exp(-dt * 3.5);
    const before =
      this.colorState.tint.r +
      this.colorState.tint.g +
      this.colorState.tint.b +
      this.colorState.deep.r +
      this.colorState.amt;
    this.colorState.tint.lerp(this.colorState.tintTarget, ck);
    this.colorState.deep.lerp(this.colorState.deepTarget, ck);
    this.colorState.amt += (this.colorState.amtTarget - this.colorState.amt) * ck;
    const after =
      this.colorState.tint.r +
      this.colorState.tint.g +
      this.colorState.tint.b +
      this.colorState.deep.r +
      this.colorState.amt;
    if (Math.abs(after - before) > 1e-4) this.colorState.dirty = true;

    this.treeUniforms.uAmt.value = this.colorState.amt;
    this.petalMat.color.set('#fffaf0');
    this.decalMat.color.copy(this.colorState.tint);

    if (this.autoBloom) {
      this.autoBloomTimer += dt;
      if (this.autoBloomTimer > 3.6) {
        this.autoBloomTimer = 0;
        this.setPalette((this.colorState.index + 1) % PALETTES.length, true);
      }
    }

    // Keep the original grow-in, hover and fold around the gift's base.
    this.hover += (this.hoverTarget - this.hover) * (1 - Math.exp(-dt * 8));
    this.pulse *= Math.pow(0.02, dt);
    if (this.treeShownAt >= 0) {
      const grow = this.reducedMotion ? 1 : easeOutBack(clamp01((t - this.treeShownAt - 0.35) / 1.1));
      const fold = 1 - smooth(this.qrP / 0.5);
      const s = Math.max(
        0.0001,
        grow * fold * (1 + this.hover * 0.015 + Math.sin(this.pulse * Math.PI) * 0.035 * this.pulse),
      );
      const anticipation = Math.sin(Math.PI * clamp01(openingMs / 190));
      this.treeGroup.scale.set(s, s * (1 - 0.045 * anticipation), s);
      this.treeGroup.rotation.y = (1 - fold) * 1.4;
      this.treeGroup.visible = s > 0.001;
    } else {
      this.treeGroup.scale.setScalar(0.0001);
    }

    const gift = this.gift;
    if (gift) {
      updateGiftAppearance(gift, elapsed);
      const floating = this.reducedMotion ? 0 : Math.sin(t * 1.25) * 0.055;
      gift.group.position.y = gift.baseY + floating + this.hover * 0.1;
      // Animate in the original model's local units so the attached bow and
      // lid ribbon move together. Lift first to clear the sides before tilting.
      const lift = smooth((openingMs - 120) / (LID_OPEN_MS - 120));
      const opened = this.qrTarget === 1 ? 1 : Math.max(lift, smooth(this.qrP / 0.26));
      gift.lid.position.y = gift.lidRestY + opened * gift.lidLift;
      gift.lid.rotation.z = gift.lidRestZ - smooth((opened - 0.35) / 0.65) * 0.29;
    }
    this.qrSurface.material.opacity = smooth((this.qrP - .48) / .38);
    this.qrSurface.visible = this.qrSurface.material.opacity > 0.005;
    if (this.garden.group) this.updateGarden(false);
    this.colorState.dirty = false;
    this.updatePetals(dt, t);

    this.renderer.render(this.scene, this.camera);
    this.scheduleTick();
  };

  public dispose(): void {
    this.disposed = true;
    this.cancelScheduled();
    if (this.rebuildTimer !== undefined) window.clearTimeout(this.rebuildTimer);

    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('keydown', this.handleKeyDown);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.sound.dispose();
    if (this.gift) {
      disposeGift(this.gift);
      this.gift = null;
    }

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else if (mat) {
        mat.dispose();
      }
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        (mesh as THREE.InstancedMesh).dispose();
      }
    });

    this.groundBlob.material.map?.dispose();
    this.qrTexture.dispose();
    this.envTex.dispose();
    this.renderer.dispose();
    if (this.canvas.parentElement === this.mountEl) {
      this.mountEl.removeChild(this.canvas);
    }
  }
}
