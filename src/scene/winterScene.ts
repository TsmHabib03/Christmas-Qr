import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ISO_YAW, PLINTH, clamp01, easeOutBack, smooth } from './palettes';

const props = [
  { name: 'christmas-tree', x: 2.39, z: -2.39, height: 3.28, angle: .32, footprint: 2.5 },
  { name: 'christmas-lamp-post', x: -2.53, z: 2.38, height: 3.82, angle: -.32, footprint: 1.45 },
  { name: 'snowman', x: -2.65, z: -1.72, height: 1.75, angle: -.16, footprint: 1.7 },
];

function radialMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(.28, '#ffffff92');
  gradient.addColorStop(.66, '#ffffff20');
  gradient.addColorStop(1, '#ffffff00');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

// The star and gold ornaments share the tree's single baked color atlas.
function lightOrnaments(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float gold = smoothstep(.09, .32, diffuseColor.r - diffuseColor.b)
                 * smoothstep(.18, .48, diffuseColor.g);
      totalEmissiveRadiance += vec3(1., .53, .1) * gold;
    `);
  };
}

export class WinterScene {
  readonly group = new THREE.Group();
  private readonly map = radialMap();
  private readonly models: THREE.Group[] = [];
  private readonly lamp = new THREE.PointLight(0xffae4c, 0, 6, 1.6);
  private readonly star = new THREE.PointLight(0xffbe58, 0, 4, 1.5);
  private readonly cap = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private disposed = false;

  constructor() {
    this.group.visible = false;
    this.group.add(this.cap);
    const snow = new THREE.MeshStandardMaterial({ color: 0xe7f5ff, roughness: .93 });
    const cap = new THREE.Mesh(new RoundedBoxGeometry(PLINTH + .13, .32, PLINTH + .13, 4, .155), snow);
    cap.position.y = -.05;
    cap.receiveShadow = true;
    this.cap.add(cap);

    // Snow gathers unevenly along the rim. Batch all the small banks together.
    const banks = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), snow, 88);
    const transform = new THREE.Object3D();
    for (let i = 0; i < banks.count; i++) {
      const side = Math.floor(i / 22);
      const along = (i % 22 - 10.5) * .309;
      const edge = (3.24 + Math.random() * .15) * (side >= 2 ? -1 : 1);
      transform.position.set(side % 2 ? edge : along, .022, side % 2 ? along : edge);
      const length = Math.abs(along) > 3 ? .24 : .32 + Math.random() * .28;
      transform.scale.set(length, .09 + .11 * Math.sin(i * .47) ** 2, .24 + Math.random() * .06);
      transform.rotation.y = side * Math.PI / 2;
      transform.updateMatrix();
      banks.setMatrixAt(i, transform.matrix);
    }
    banks.receiveShadow = true;
    this.cap.add(banks);
    this.addLights();
    this.contact(this.cap, 5.5, .58).position.set(.34, .115, .34);
    for (const prop of props) {
      const anchor = new THREE.Group();
      anchor.position.set(prop.x, .11, prop.z);
      anchor.rotation.y = -ISO_YAW + prop.angle;
      this.group.add(anchor);
      this.models.push(anchor);
      void this.loadProp(anchor, prop);
    }
  }

  private addLights() {
    const trim = new THREE.Mesh(
      new RoundedBoxGeometry(PLINTH + .04, .23, PLINTH + .04, 2, .055),
      new THREE.MeshStandardMaterial({ color: 0x234679, roughness: .52 }),
    );
    trim.position.y = -.252;
    this.cap.add(trim);

    // Two draw calls for the bulbs and their soft halos, even when rotating.
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.063, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffefad, toneMapped: false }), 48);
    const positions = [];
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < bulbs.count; i++) {
      const side = Math.floor(i / 12);
      const along = (i % 12 - 5.5) * .575;
      const edge = (side < 2 ? 1 : -1) * 3.54;
      const x = side % 2 ? along : edge;
      const z = side % 2 ? edge : along;
      bulbs.setMatrixAt(i, matrix.makeTranslation(x, -.255, z));
      positions.push(x, -.255, z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const halos = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xff9a21, size: 1.85, map: this.map, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.cap.add(bulbs, halos);
  }

  private contact(parent: THREE.Group, size: number, opacity: number) {
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: this.map, color: 0x183363, transparent: true, opacity, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = .008;
    parent.add(shadow);
    return shadow;
  }

  private glow(parent: THREE.Group, light: THREE.PointLight, y: number, size: number) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.map, color: 0xff9933, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    halo.scale.setScalar(size);
    halo.position.y = light.position.y = y;
    parent.add(halo, light);
  }

  private async loadProp(anchor: THREE.Group, prop: typeof props[number]) {
    try {
      const { scene } = await this.loader.loadAsync('/models/' + prop.name + '.glb');
      if (this.disposed) {
        disposeModel(scene);
        return;
      }
      const bounds = new THREE.Box3().setFromObject(scene);
      const scale = prop.height / (bounds.max.y - bounds.min.y);
      scene.scale.setScalar(scale);
      scene.position.y = -bounds.min.y * scale;
      scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = child.receiveShadow = true;
        if (prop.name === 'christmas-tree') lightOrnaments(child.material);
        if (child.name.endsWith('lantern_glow')) child.material.emissiveIntensity = 3;
      });
      anchor.add(scene);
      this.contact(anchor, prop.footprint, .55);
      if (prop.name === 'christmas-lamp-post') this.glow(anchor, this.lamp, prop.height * .857, 2.5);
      if (prop.name === 'christmas-tree') this.glow(anchor, this.star, prop.height * .93, 1.36);
    } catch (error) {
      console.warn('Could not load Christmas decoration', prop.name, error);
    }
  }

  update(age: number, qr: number, time: number) {
    const fold = 1 - smooth(qr / .33);
    const cover = smooth((age - .58) / .5) * (1 - smooth((qr - .2) / .13));
    this.group.visible = cover > .001;
    this.cap.scale.y = Math.max(.001, cover);
    this.cap.position.y = (cover - 1) * .24;
    for (let i = 0; i < this.models.length; i++) {
      const grow = easeOutBack(clamp01((age - .85 - i * .09) / .65));
      this.models[i].scale.setScalar(Math.max(.0001, grow * fold));
      this.models[i].visible = grow * fold > .001;
    }
    this.lamp.intensity = this.models[1].scale.y ** 2 * (16 + .5 * Math.sin(time * 2.4));
    this.star.intensity = this.models[0].scale.y ** 2 * 2.2;
    return cover === 1;
  }

  dispose() {
    this.disposed = true;
    this.map.dispose();
    this.group.removeFromParent();
    disposeModel(this.group);
  }
}

function disposeModel(group: THREE.Group) {
  const textures = new Set<THREE.Texture>();
  group.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (child instanceof THREE.InstancedMesh) child.dispose();
      const material = child.material as THREE.MeshStandardMaterial;
      for (const texture of [material.map, material.metalnessMap, material.roughnessMap, material.normalMap, material.aoMap]) {
        if (texture) textures.add(texture);
      }
      material.dispose();
    } else if (child instanceof THREE.Points) {
      child.geometry.dispose();
      child.material.dispose();
    } else if (child instanceof THREE.Sprite) child.material.dispose();
  });
  for (const texture of textures) {
    texture.dispose();
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
  }
}
