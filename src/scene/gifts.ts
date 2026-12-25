import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { giftConfig, type GiftWallet } from '../config/giftConfig';
import { ISO_YAW } from './palettes';

export interface GiftObject { wallet: GiftWallet; group: THREE.Group; lid: THREE.Group; baseY: number; }

/** Small, independent gifts share the original scene's lighting and camera. */
export function buildGifts(parent: THREE.Group): GiftObject[] {
  const visible = giftConfig.wallets.filter(wallet => wallet.visible);
  const loader = new THREE.TextureLoader();
  return visible.map((wallet, index) => {
    const group = new THREE.Group();
    group.position.set((index - (visible.length - 1) / 2) * 2.18, 0.12, 0);
    group.rotation.y = -ISO_YAW;
    group.userData.walletId = wallet.id;
    const size = index === 1 ? 1.85 : 1.65;
    const height = index === 1 ? 1.9 : 1.65;
    const wrap = new THREE.MeshPhysicalMaterial({ color: wallet.color, roughness: .48, metalness: .08, clearcoat: .25 });
    const ribbon = new THREE.MeshPhysicalMaterial({ color: wallet.ribbon, roughness: .3, metalness: .38, clearcoat: .3 });
    const box = new THREE.Mesh(new RoundedBoxGeometry(size, height, size, 3, .10), wrap);
    box.position.y = height / 2; box.castShadow = true; box.receiveShadow = true; group.add(box);
    const addBand = (w: number, h: number, d: number, y: number, target: THREE.Group) => {
      const band = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, .025), ribbon);
      band.position.y = y; band.castShadow = true; target.add(band);
    };
    addBand(size * .21, height + .02, size + .035, height / 2, group);
    addBand(size + .035, height + .02, size * .21, height / 2, group);
    const lid = new THREE.Group(); lid.position.y = height; group.add(lid);
    const top = new THREE.Mesh(new RoundedBoxGeometry(size + .16, .27, size + .16, 3, .07), wrap);
    top.castShadow = true; lid.add(top);
    addBand(size * .21, .29, size + .18, 0, lid);
    addBand(size + .18, .29, size * .21, 0, lid);
    for (const sign of [-1, 1]) {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(size * .17, .095, 10, 28), ribbon);
      bow.position.set(sign * size * .19, .31, 0); bow.rotation.set(Math.PI / 2.8, 0, sign * .35); bow.scale.set(1.25, .75, 1); bow.castShadow = true; lid.add(bow);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(.13, 16, 12), ribbon); knot.position.y = .31; lid.add(knot);
    // Use the provided artwork as a texture; preserve the source logo itself.
    const tagMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(.76, .76), tagMat);
    tag.position.set(0, height * .55, size / 2 + .025); group.add(tag);
    loader.load(wallet.logoPath, texture => {
      texture.colorSpace = THREE.SRGBColorSpace;
      // The provided Maya asset includes a wide white surround; crop to its actual icon.
      if (wallet.id === 'maya') { texture.repeat.set(.38, .72); texture.offset.set(.31, .14); }
      tagMat.map = texture; tagMat.needsUpdate = true;
    });
    parent.add(group);
    return { wallet, group, lid, baseY: group.position.y };
  });
}
