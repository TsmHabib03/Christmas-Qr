import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WinterScene } from './winterScene';
import { ISO_POLAR_DEG, ISO_YAW, smooth } from './palettes';
import { applyWalletAppearance, disposeGift, loadGiftModel, updateGiftAppearance, type GiftObject } from './gifts';
import type { GiftWallet } from '../config/giftConfig';

// The canvas is confined to the gift. The QR never passes through a shader,
// camera projection or the device's WebGL resolution limit.
export class SakuraEngine {
  private readonly scene = new THREE.Scene();
  private readonly world = new THREE.Group();
  private readonly camera = new THREE.PerspectiveCamera(26, 1.25, .1, 200);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly winter: WinterScene;
  private readonly sun = new THREE.DirectionalLight(0xfff2db, 1.68);
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private gift?: GiftObject;
  private wallet?: GiftWallet;
  private raf = 0;
  private previous = 0;
  private openingAt = 0;
  private disposed = false;
  private ready = false;
  private yaw = ISO_YAW;
  private velocity = 0;

  constructor(private canvas: HTMLCanvasElement, private onReady: (ready: boolean) => void) {
    const compact = matchMedia('(pointer: coarse), (max-width: 700px)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !compact, alpha: true });
    this.renderer.setSize(compact ? 700 : 1080, compact ? 560 : 864, false);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = !compact;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, .04, .1, 100, { size: 64 });
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = .35;
    const radius = 4.57 / Math.tan(THREE.MathUtils.degToRad(13));
    const polar = THREE.MathUtils.degToRad(ISO_POLAR_DEG);
    this.camera.position.set(0, .8 + Math.cos(polar) * radius, Math.sin(polar) * radius);
    this.camera.lookAt(0, .8, 0);
    this.sun.position.set(-4, 10, 6);
    this.sun.castShadow = !compact;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 1, far: 40 });
    this.sun.shadow.bias = -.0004;
    this.sun.shadow.normalBias = .025;
    const fill = new THREE.DirectionalLight(0x94c7ff, 1.65);
    fill.position.set(3, 4, -6);
    this.winter = new WinterScene();
    this.world.add(this.winter.group);
    this.scene.add(this.world, this.sun, fill, new THREE.HemisphereLight(0xbadaff, 0x7090cf, 1.15));
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restored);
    document.addEventListener('visibilitychange', this.schedule);
  }

  async load() {
    const [gift] = await Promise.all([loadGiftModel(), this.winter.loaded]);
    if (this.disposed) { disposeGift(gift); return; }
    this.gift = gift;
    gift.group.position.set(.34, gift.baseY + .1, .34);
    this.world.add(gift.group);
    if (this.wallet) applyWalletAppearance(gift, this.wallet, true);
    this.schedule();
  }

  setWallet(wallet: GiftWallet) {
    if (wallet === this.wallet) return;
    this.wallet = wallet;
    if (this.gift) applyWalletAppearance(this.gift, wallet, this.reduced || !!this.openingAt);
    this.schedule();
  }

  setQr(open: boolean) {
    if (open === !!this.openingAt) return;
    this.velocity = 0;
    this.openingAt = open ? performance.now() : 0;
    this.schedule();
  }

  get viewYaw() {
    return Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
  }

  rotate(dx: number) {
    this.velocity = this.reduced ? 0 : THREE.MathUtils.clamp(dx * .2, -3, 3);
    this.yaw += dx * .008;
    this.schedule();
  }

  private schedule = () => {
    if (this.disposed || !this.gift || this.raf || document.hidden || this.renderer.getContext().isContextLost()) return;
    if (this.openingAt && (this.reduced || performance.now() - this.openingAt > 300)) return;
    this.raf = requestAnimationFrame(this.draw);
  };

  private draw = (now: number) => {
    this.raf = 0;
    const gift = this.gift;
    if (!gift || document.hidden || this.disposed) return;
    const dt = Math.min(.05, (now - this.previous) / 1000);
    this.previous = now;
    const lift = this.openingAt ? smooth((now - this.openingAt) / 205) : 0;
    gift.lid.position.y = gift.lidRestY + lift * gift.lidLift;
    gift.lid.rotation.z = gift.lidRestZ - .32 * lift;
    this.yaw += this.velocity * dt;
    this.velocity *= Math.exp(-6 * dt);
    this.world.rotation.y = this.yaw;
    updateGiftAppearance(gift, dt);
    this.renderer.render(this.scene, this.camera);
    if (!this.ready) { this.ready = true; this.onReady(true); }
    if (Math.abs(this.velocity) > .01 || gift.progress < 1 || (this.openingAt && lift < 1)) this.schedule();
  };

  private lost = (event: Event) => {
    event.preventDefault();
    this.ready = false;
    this.onReady(false);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  };

  private restored = () => this.schedule();

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.schedule);
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restored);
    if (this.gift) disposeGift(this.gift);
    this.winter.dispose();
    this.environment.dispose();
    this.sun.shadow.dispose();
    this.renderer.dispose();
  }
}
