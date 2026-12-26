import * as THREE from 'three';
import { WinterScene } from './winterScene';
import { paintForest, Snowfall } from './winterSky';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { demoMatrix } from './qrMatrix';
import {
  QR_INK,
  ISO_POLAR_DEG,
  ISO_YAW,
  PLINTH,
  QUIET,
  TILE_H,
  clamp01,
  easeInOut,
  easeOutBack,
  rand,
  smooth,
} from './palettes';
import { SakuraSound } from './sound';
import { giftConfig } from '../config/giftConfig';
import {
  applyWalletAppearance,
  disposeGift,
  loadGiftModel,
  updateGiftAppearance,
  type GiftObject,
} from './gifts';

export interface SakuraEngineCallbacks {
  onProgress?: (percent: number) => void;
  onReady?: () => void;
  onQrChange?: (isQr: boolean) => void;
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

interface GardenState {
  group: THREE.Group | null;
  tiles: THREE.InstancedMesh | null;
  tileInfo: TileEntry[];
  blocks: THREE.InstancedMesh | null;
  blockInfo: BlockEntry[];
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

const LIGHT_TILE = new THREE.Color('#cbeaff');
const LIGHT_TILE_QR = new THREE.Color('#ffffff');
const DARK_TILE = new THREE.Color('#91b9e4');
const SUN_ISO = new THREE.Vector3(-4, 10, 6);
const SUN_TOP = new THREE.Vector3(0.4, 14, 0.6);
const ISO_POLAR = THREE.MathUtils.degToRad(ISO_POLAR_DEG);

function createSnowPadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f5fbff';
  ctx.fillRect(0, 0, 512, 512);
  // Keep the center clear for the QR. Snow crystals decorate the exposed rim.
  ctx.strokeStyle = '#b9d9f2';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (const [x, y, size] of [
    [30, 30, 13], [256, 22, 12], [482, 32, 13], [25, 256, 12],
    [487, 256, 12], [30, 482, 13], [256, 490, 12], [482, 480, 13],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    for (let arm = 0; arm < 6; arm++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -size);
      ctx.moveTo(0, -size * .55);
      ctx.lineTo(-size * .25, -size * .78);
      ctx.moveTo(0, -size * .55);
      ctx.lineTo(size * .25, -size * .78);
      ctx.stroke();
    }
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const LID_OPEN_MS = 450;
const QR_REVEAL_MS = LID_OPEN_MS + 50;

// Module-level scratch objects (zero per-frame GC allocation)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();
const _camTarget = new THREE.Vector3();
const _ndc = new THREE.Vector2();

export class SakuraEngine {
  private readonly mountEl: HTMLElement;
  private readonly heroEl: HTMLElement;
  private readonly uiEl: HTMLElement;
  private readonly forest = document.createElement('canvas');
  private readonly winter = new WinterScene();
  private readonly snow = new Snowfall();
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
  private readonly giftGroup: THREE.Group;
  private readonly plinthProxy: THREE.Mesh;
  private readonly groundBlob: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly qrBacking: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly qrBackingMat: THREE.MeshStandardMaterial;
  private readonly tileMat: THREE.MeshPhysicalMaterial;
  private readonly blockMat: THREE.MeshPhysicalMaterial;
  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Timer();
  private readonly sound = new SakuraSound();
  private readonly isSoftwareGl: boolean;
  private readonly reducedMotion: boolean;
  private readonly resizeObserver: ResizeObserver;
  private readonly envTex: THREE.Texture;

  private readonly frame = { isoR: 30, topR: 30, isoTargetY: .8 };
  private readonly colorState = {
    deep: new THREE.Color(),
    deepTarget: new THREE.Color(),
    dirty: true,
  };

  private readonly garden: GardenState = {
    group: null,
    tiles: null,
    tileInfo: [],
    blocks: null,
    blockInfo: [],
    tileSize: 0,
    builtAt: 0,
    intro: true,
    settled: false,
  };

  private giftShownAt = -1;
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
    this.forest.className = 'winter-forest';
    this.forest.setAttribute('aria-hidden', 'true');
    this.mountEl.appendChild(this.forest);
    this.callbacks = callbacks;
    this.clock.connect(document);
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.isSoftwareGl = detectSoftwareGl();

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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
    // Keep screen orientation stable all the way into the top-down QR view
    this.camera.up.set(0, 0, -1);

    const hemi = new THREE.HemisphereLight(0xbadaff, 0x7090cf, 1.15);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff2db, 1.68);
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

    const fill = new THREE.DirectionalLight(0x94c7ff, 1.65);
    fill.position.set(3, 4, -6);
    this.scene.add(fill);

    this.world = new THREE.Group();
    this.world.add(this.winter.group);
    this.scene.add(this.world, this.snow.points);

    // Soft radial contact shadow under the plinth
    this.groundBlob = this.createGroundShadow();

    // Shared clay materials
    this.tileMat = this.createClay({ color: 0xffffff, roughness: 0.9, sheen: 0.2 });
    this.blockMat = this.createClay({ color: 0xffffff, roughness: 0.85, sheen: 0.15 });
    this.qrBackingMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: createSnowPadTexture(),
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
    this.qrBacking.receiveShadow = !giftConfig.demoQr;

    this.giftGroup = new THREE.Group();
    this.world.add(this.giftGroup);
    // Leave room in front for the snowman.
    this.giftGroup.position.set(.34, .1, .34);

    this.plinthProxy = new THREE.Mesh(
      new THREE.BoxGeometry(PLINTH, 1.4, PLINTH),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.plinthProxy.position.y = 0.2;
    this.world.add(this.plinthProxy);

    // Event bindings
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.uiEl);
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
      grd.addColorStop(0, 'rgba(4,22,65,0.42)');
      grd.addColorStop(0.45, 'rgba(4,22,65,0.16)');
      grd.addColorStop(1, 'rgba(4,22,65,0)');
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

    return blob;
  }

  private prepareImageQr(): void {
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
  }

  private async loadGift(): Promise<void> {
    if (!giftConfig.demoQr) this.prepareImageQr();
    this.setWallet(0);
    const gift = await loadGiftModel();
    if (this.disposed) {
      disposeGift(gift);
      return;
    }
    this.gift = gift;
    this.giftGroup.add(gift.group);
    const wallet = this.wallets[this.selectedWallet];
    if (wallet) {
      applyWalletAppearance(gift, wallet, true);
      this.canvas.removeAttribute('aria-disabled');
    }
    this.markGiftReady();
  }

  public setWallet(index: number): void {
    const wallet = this.wallets[index];
    if (this.disposed || !wallet) return;
    if (!giftConfig.demoQr && this.qrTarget === 1) this.setQr(false);
    this.openingAt = -1;
    if (index === this.selectedWallet) return;
    this.selectedWallet = index;
    if (this.gift) applyWalletAppearance(this.gift, wallet, this.reducedMotion);
    this.updateCanvasLabel();
    this.callbacks.onWalletChange?.(this.selectedWallet);
    if (giftConfig.demoQr) {
      this.colorState.deepTarget.set(QR_INK[wallet.id]);
      if (!this.gift || this.reducedMotion) this.colorState.deep.copy(this.colorState.deepTarget);
      if (this.garden.group) this.buildGarden(false);
      return;
    }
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

  private markGiftReady(): void {
    this.callbacks.onProgress?.(100);
    this.callbacks.onReady?.();
    this.giftShownAt = this.clock.getElapsed();
    this.buildGarden(true);
  }

  private buildGarden(intro: boolean): void {
    const wallet = this.wallets[this.selectedWallet];
    const q = giftConfig.demoQr && wallet ? demoMatrix(wallet.id) : null;
    const N = q?.getModuleCount() ?? 21;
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
        const dark = qr >= 0 && qr < N && qc >= 0 && qc < N && !!q?.isDark(qr, qc);
        const [x, z] = toPos(r, c);
        const d = Math.hypot(x, z) / (half * 1.42);
        const y = -TILE_H / 2 + rand(-0.006, 0.006) - (dark ? 0.008 : 0);
        const shade = rand(-0.025, 0.025);
        tileInfo.push({ x, y, z, dark, d, shade, delay: d * 0.75 + rand(0, 0.12) });
        tiles.setColorAt(idx++, dark ? DARK_TILE : LIGHT_TILE);
      }
    }
    tiles.frustumCulled = false;

    // A rounded clay block rises from each dark QR module.
    const blockGeo = new RoundedBoxGeometry(tile * 0.97, tile, tile * 0.97, 2, tile * 0.15);
    const blockInfo: BlockEntry[] = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!q?.isDark(r, c)) continue;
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

    grp.add(tiles, blocks, this.qrBacking);
    Object.assign(this.garden, {
      group: grp,
      tiles,
      tileInfo,
      blocks,
      blockInfo,
      tileSize: tile,
      builtAt: performance.now() / 1000 - (this.reducedMotion ? 3 : 0),
      intro,
      settled: false,
    });
    this.colorState.dirty = true;
    this.updateGarden(true);
  }

  private updateGarden(force = false): void {
    const { tiles, tileInfo, blocks, blockInfo } = this.garden;
    if (!tiles || !blocks) return;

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
        // Settle at a uniform elevation so perspective cannot skew a scanner's grid.
        const height = THREE.MathUtils.lerp(b.h, this.garden.tileSize * 0.6, smooth((this.qrP - 0.8) / 0.2));
        const hy = Math.max(0.0001, height * s);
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

    this.qrBackingMat.opacity = smooth((this.qrP - 0.25) / 0.4);
    this.qrBacking.visible = this.qrBackingMat.opacity > 0.01;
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
    const topPad = w / h > 1.2 ? Math.min(60, h * .065) : 68;
    this.snow.resize(w, h, this.renderer.getPixelRatio());
    paintForest(this.forest, w, h, topPad + (uiTop - topPad) * .59);
    const avail = Math.max(1, h - uiH - topPad);

    this.camera.setViewOffset(w, h, 0, (uiH - topPad) / 2, w, h);
    this.camera.updateProjectionMatrix();

    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const k = h / avail;
    const aspect = w / h;
    this.frame.isoR = Math.max((4.32 * k) / t, 5.43 / (t * aspect));
    this.frame.topR = Math.max((PLINTH * 0.55 * k) / t, (PLINTH * 0.58) / (t * aspect));
  }

  private hitTest(clientX: number, clientY: number): 'plinth' | 'gift' | null {
    if (!this.gift || this.selectedWallet < 0) return null;
    const r = this.canvas.getBoundingClientRect();
    _ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(_ndc, this.camera);
    if (this.qrTarget === 1) return this.raycaster.intersectObject(this.plinthProxy, false).length ? 'plinth' : null;
    if (!this.giftGroup.visible) return null;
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

  private updateCanvasLabel(): void {
    const name = this.wallets[this.selectedWallet].name;
    const action = giftConfig.demoQr ? 'see a demo QR' : 'reveal its QR code';
    this.canvas.setAttribute('aria-label', this.qrTarget === 1
      ? `Back to the ${name} gift` : `Open the ${name} gift to ${action}`);
  }

  public setQr(on: boolean): void {
    if (!this.gift || this.selectedWallet < 0) return;
    this.openingAt = -1;
    if ((this.qrTarget === 1) === on) return;
    this.qrTarget = on ? 1 : 0;
    this.updateCanvasLabel();
    if (on) {
      this.hoverTarget = 0;
      if (this.qrP === 0) {
        this.yawFrom = this.yaw;
        this.yawTo = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2;
      }
      this.yawVel = 0;
    }
    this.sound.arp(on);
    this.callbacks.onQrChange?.(on);
  }

  public toggleQr(): void {
    if (this.qrTarget === 1) this.setQr(false);
    else this.openWallet(this.selectedWallet);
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

    this.clock.update();
    const elapsed = this.clock.getDelta();
    const dt = Math.min(elapsed, 0.05);
    const t = this.clock.getElapsed();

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
      (this.giftShownAt < 0 ? 0 : this.reducedMotion ? 1 : smooth((t - this.giftShownAt) / 1.2)) *
      (1 - this.qrEase * 0.85);

    const colors = this.colorState;
    if (!colors.deep.equals(colors.deepTarget)) {
      colors.deep.lerp(colors.deepTarget, this.reducedMotion ? 1 : 1 - Math.exp(-dt * 9));
      if (Math.abs(colors.deep.r - colors.deepTarget.r) +
          Math.abs(colors.deep.g - colors.deepTarget.g) +
          Math.abs(colors.deep.b - colors.deepTarget.b) < .0001) colors.deep.copy(colors.deepTarget);
      colors.dirty = true;
    }

    // Keep the original grow-in, hover and fold around the gift's base.
    this.hover += (this.hoverTarget - this.hover) * (1 - Math.exp(-dt * 8));
    if (this.giftShownAt >= 0) {
      const grow = this.reducedMotion ? 1 : easeOutBack(clamp01((t - this.giftShownAt - 0.35) / 1.1));
      const fold = 1 - smooth(this.qrP / 0.5);
      const s = Math.max(
        0.0001,
        grow * fold * (1 + this.hover * 0.015),
      );
      const anticipation = Math.sin(Math.PI * clamp01(openingMs / 190));
      this.giftGroup.scale.set(s, s * (1 - 0.045 * anticipation), s);
      this.giftGroup.rotation.y = (1 - fold) * 1.4;
      this.giftGroup.visible = s > 0.001;
    } else {
      this.giftGroup.scale.setScalar(0.0001);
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
    if (this.qrSurface) {
      this.qrSurface.material.opacity = smooth((this.qrP - .48) / .38);
      this.qrSurface.visible = this.qrSurface.material.opacity > 0.005;
    }
    if (this.garden.group) this.updateGarden(false);
    this.colorState.dirty = false;
    const sceneTime = this.reducedMotion ? 0 : t;
    const age = this.giftShownAt < 0 ? 0 : this.reducedMotion ? 3 : t - this.giftShownAt;
    // Skip drawing the thousand individual QR tiles under a closed snow cover.
    const covered = this.winter.update(age, this.qrP, sceneTime);
    if (this.garden.tiles) this.garden.tiles.visible = !covered;
    this.snow.update(sceneTime, 1 - smooth(this.qrP / .33));

    this.renderer.render(this.scene, this.camera);
    this.scheduleTick();
  };

  public dispose(): void {
    this.disposed = true;
    this.cancelScheduled();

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
    this.clock.dispose();
    this.winter.dispose();
    this.forest.remove();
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
    this.qrTexture?.dispose();
    this.envTex.dispose();
    this.renderer.dispose();
    if (this.canvas.parentElement === this.mountEl) {
      this.mountEl.removeChild(this.canvas);
    }
  }
}
