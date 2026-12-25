import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { giftConfig, type GiftWallet } from '../config/giftConfig';
import { ISO_YAW } from './palettes';

export interface GiftObject {
  group: THREE.Group;
  lid: THREE.Object3D;
  baseY: number;
  lidRestY: number;
  lidRestZ: number;
  lidLift: number;
  paper: THREE.Color;
  ribbon: THREE.Color;
  targetPaper: THREE.Color;
  targetRibbon: THREE.Color;
  logos: Map<string, HTMLImageElement>;
  badge: THREE.CanvasTexture;
  previousLogo?: HTMLImageElement;
  logo?: HTMLImageElement;
  progress: number;
}

// The CC0 model stores both fabrics in each PBR atlas. The embedded vertex
// mask keeps the bow, the paper and the neutral lining distinct at every mip.
function tintFabric(mesh: THREE.Mesh, paper: THREE.Color, ribbon: THREE.Color) {
  const material = mesh.material as THREE.MeshStandardMaterial;
  material.onBeforeCompile = shader => {
    shader.uniforms.giftPaper = { value: paper };
    shader.uniforms.giftRibbon = { value: ribbon };
    shader.vertexShader = `
      attribute vec4 _giftregion;
      varying vec2 vGiftRegion;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vGiftRegion = _giftregion.rg;
    `);
    shader.fragmentShader = `
      uniform vec3 giftPaper, giftRibbon;
      varying vec2 vGiftRegion;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 printColor = diffuseColor.rgb;
      // White stars and gold dots have much more green than the red paper.
      float ink = smoothstep(0.16, 0.65, printColor.g);
      vec3 pattern = mix(vec3(1.0, 0.70, 0.22), vec3(1.0), smoothstep(0.23, 0.70, printColor.b));
      vec3 wrap = mix(giftPaper * (0.77 + 0.35 * printColor.r), pattern, ink);
      diffuseColor.rgb = mix(printColor, wrap, vGiftRegion.r);
      diffuseColor.rgb = mix(diffuseColor.rgb, giftRibbon * (0.65 + 0.52 * printColor.r), vGiftRegion.g);
    `);
  };
  material.customProgramCacheKey = () => 'gift-fabric-v1';
}

// A missing model must not prevent access to the wallet QR.
function fallbackGift(paper: THREE.Color, ribbon: THREE.Color) {
  const model = new THREE.Group();
  const lid = new THREE.Group();
  lid.position.y = 0.135;
  model.add(lid);
  function part(parent: THREE.Group, w: number, h: number, d: number, y: number, color: THREE.Color) {
    const material = new THREE.MeshStandardMaterial();
    material.color = color;
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.004), material);
    mesh.position.y = y;
    parent.add(mesh);
  }
  part(model, 0.24, 0.135, 0.24, 0.0675, paper);
  part(model, 0.042, 0.135, 0.246, 0.0675, ribbon);
  part(lid, 0.255, 0.048, 0.255, 0.024, paper);
  part(lid, 0.042, 0.052, 0.26, 0.024, ribbon);
  part(lid, 0.26, 0.052, 0.042, 0.024, ribbon);
  return { model, lid };
}

async function loadModel(paper: THREE.Color, ribbon: THREE.Color) {
  try {
    const { scene: model } = await new GLTFLoader().loadAsync('/models/gift-box.glb');
    const body = model.getObjectByName('gift-box_body');
    const lid = model.getObjectByName('gift-box_lid');
    if (!(body instanceof THREE.Mesh && lid instanceof THREE.Mesh &&
          body.geometry.hasAttribute('_giftregion') && lid.geometry.hasAttribute('_giftregion'))) {
      throw new Error('Expected the prepared Grab3D body, lid and fabric masks');
    }
    tintFabric(body, paper, ribbon);
    tintFabric(lid, paper, ribbon);
    return { model, lid };
  } catch (error) {
    console.warn('Using the simple gift because the model could not load.', error);
    return fallbackGift(paper, ribbon);
  }
}

export async function loadGiftModel(): Promise<GiftObject> {
  const paper = new THREE.Color();
  const ribbon = new THREE.Color();
  const logos = new Map<string, HTMLImageElement>();
  const images = giftConfig.wallets.filter(w => w.visible).map(async wallet => {
    const image = new Image();
    image.src = wallet.logoPath;
    try {
      await image.decode();
      logos.set(wallet.id, image);
    } catch {
      console.warn('Unavailable gift logo', wallet.name);
    }
  });
  const [{ model, lid }] = await Promise.all([loadModel(paper, ribbon), ...images]);
  const bounds = new THREE.Box3().setFromObject(model);
  const height = bounds.max.y - bounds.min.y;
  const group = new THREE.Group();
  group.position.y = 0.12;
  group.rotation.y = -ISO_YAW - 0.26;
  group.scale.setScalar(4.1 / height);
  group.add(model);
  model.traverse(child => {
    if (child instanceof THREE.Mesh) child.castShadow = child.receiveShadow = true;
  });

  // A slightly raised enamel badge sits on the front ribbon, below the lid.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const badge = new THREE.CanvasTexture(canvas);
  badge.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.089, 0.089),
    new THREE.MeshBasicMaterial({ map: badge, transparent: true, toneMapped: false }),
  );
  face.position.set(0, 0.068, 0.1245);
  group.add(face);
  return {
    group, lid, baseY: group.position.y, lidRestY: lid.position.y,
    lidRestZ: lid.rotation.z, lidLift: height * 0.29,
    paper, ribbon, targetPaper: paper.clone(), targetRibbon: ribbon.clone(),
    badge, logos, progress: 1,
  };
}

function paintBadge(gift: GiftObject, blend: number) {
  const ctx = (gift.badge.image as HTMLCanvasElement).getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(2, 2, 252, 252, 48);
  ctx.clip();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 256, 256);
  function draw(image: HTMLImageElement | undefined, alpha: number) {
    if (!image || !alpha) return;
    ctx.globalAlpha = alpha;
    const maya = image === gift.logos.get('maya');
    const w = image.naturalWidth * (maya ? 0.41 : 1);
    const h = image.naturalHeight * (maya ? 0.78 : 1);
    const scale = (maya ? 255 : 218) / Math.max(w, h);
    ctx.drawImage(image, (image.naturalWidth-w)/2, (image.naturalHeight-h)/2, w, h,
      (256-w*scale)/2, (256-h*scale)/2, w*scale, h*scale);
  }
  draw(gift.previousLogo, 1 - blend);
  draw(gift.logo, blend);
  ctx.restore();
  gift.badge.needsUpdate = true;
}

export function applyWalletAppearance(gift: GiftObject, wallet: GiftWallet, immediate = false) {
  gift.previousLogo = gift.logo;
  gift.logo = gift.logos.get(wallet.id);
  gift.targetPaper.set(wallet.color);
  gift.targetRibbon.set(wallet.ribbon);
  gift.progress = 0;
  if (immediate) updateGiftAppearance(gift, 1);
}

export function updateGiftAppearance(gift: GiftObject, dt: number) {
  if (gift.progress >= 1) return;
  const previous = gift.progress;
  gift.progress = Math.min(1, previous + dt / 0.35);
  // Interpolate from the displayed color so a second tap can interrupt a fade.
  const factor = 1 - ((1 - gift.progress) / (1 - previous)) ** 2;
  gift.paper.lerp(gift.targetPaper, factor);
  gift.ribbon.lerp(gift.targetRibbon, factor);
  paintBadge(gift, THREE.MathUtils.smoothstep(gift.progress, 0, 1));
}

export function disposeGift(gift: GiftObject) {
  gift.group.removeFromParent();
  const textures = new Set<THREE.Texture>();
  gift.group.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const material = child.material as THREE.Material;
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) textures.add(value);
    }
    material.dispose();
  });
  for (const texture of textures) {
    texture.dispose();
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
  }
  gift.logos.clear();
}
