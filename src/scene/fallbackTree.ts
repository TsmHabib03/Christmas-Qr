import * as THREE from 'three';
import { rand } from './palettes';

function makeTaperedBranch(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1, radialSegs, false);
  const pos = geo.attributes.position;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    const ringIndex = Math.floor(i / (radialSegs + 1));
    const t = Math.min(1, ringIndex / tubularSegs);
    curve.getPointAt(t, center);
    // Smooth organic root flare near base
    const flare = t < 0.14 ? 1 + Math.pow((0.14 - t) / 0.14, 2) * 0.55 : 1;
    const radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.85)) * flare;
    v.fromBufferAttribute(pos, i).sub(center).multiplyScalar(radius).add(center);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Rich sculpted clay cherry blossom tree built from multi-part organic forms.
 * Used as a seamless fallback if the external GLB cannot be loaded.
 */
export function buildFallbackClayTree(
  targetGroup: THREE.Group,
  createClayMat: (opts: THREE.MeshPhysicalMaterialParameters) => THREE.MeshPhysicalMaterial,
  patchTreeMat: (mat: THREE.MeshPhysicalMaterial) => void,
  canopy: { y: number; rx: number; ry: number; rz: number },
  treeHeight: number,
): void {
  const barkMat = createClayMat({
    color: '#7a5248',
    roughness: 0.9,
    metalness: 0,
    sheen: 0.25,
    sheenColor: new THREE.Color('#c79f96'),
  });

  // Main gnarled clay trunk rooted flush at y = -0.04
  const trunkGeo = makeTaperedBranch(
    [
      new THREE.Vector3(0, -0.04, 0),
      new THREE.Vector3(0.28, 1.15, 0.16),
      new THREE.Vector3(-0.22, 2.35, -0.08),
      new THREE.Vector3(0.08, 3.55, 0.06),
      new THREE.Vector3(0.18, 4.45, -0.05),
    ],
    0.58,
    0.22,
    36,
    14,
  );
  const trunk = new THREE.Mesh(trunkGeo, barkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  targetGroup.add(trunk);

  // Exposed surface roots gripping the plinth
  const rootAngles = [0.2, 1.5, 2.75, 4.0, 5.25];
  for (const ang of rootAngles) {
    const reach = rand(1.1, 1.65);
    const rootGeo = makeTaperedBranch(
      [
        new THREE.Vector3(Math.cos(ang) * 0.25, 0.52, Math.sin(ang) * 0.25),
        new THREE.Vector3(Math.cos(ang) * reach * 0.58, 0.18, Math.sin(ang) * reach * 0.58),
        new THREE.Vector3(Math.cos(ang + 0.18) * reach, -0.02, Math.sin(ang + 0.18) * reach),
      ],
      0.24,
      0.06,
      14,
      9,
    );
    const root = new THREE.Mesh(rootGeo, barkMat);
    root.castShadow = true;
    root.receiveShadow = true;
    targetGroup.add(root);
  }

  // Primary & secondary sculptural branches fanning into cloud clusters
  const branches: Array<{ pts: THREE.Vector3[]; r0: number; r1: number }> = [
    {
      pts: [
        new THREE.Vector3(-0.08, 2.55, -0.02),
        new THREE.Vector3(-1.05, 3.35, 0.55),
        new THREE.Vector3(-1.85, 3.95, 0.85),
      ],
      r0: 0.28,
      r1: 0.08,
    },
    {
      pts: [
        new THREE.Vector3(0.06, 2.8, 0.08),
        new THREE.Vector3(1.12, 3.55, -0.45),
        new THREE.Vector3(1.92, 4.2, -0.78),
      ],
      r0: 0.27,
      r1: 0.08,
    },
    {
      pts: [
        new THREE.Vector3(0.02, 3.15, 0.02),
        new THREE.Vector3(0.65, 3.95, 1.05),
        new THREE.Vector3(1.15, 4.45, 1.55),
      ],
      r0: 0.24,
      r1: 0.07,
    },
    {
      pts: [
        new THREE.Vector3(-0.04, 3.1, -0.06),
        new THREE.Vector3(-0.85, 3.9, -1.05),
        new THREE.Vector3(-1.45, 4.55, -1.48),
      ],
      r0: 0.24,
      r1: 0.07,
    },
    {
      pts: [
        new THREE.Vector3(0.14, 3.85, -0.02),
        new THREE.Vector3(0.45, 4.85, 0.2),
        new THREE.Vector3(0.25, 5.55, -0.15),
      ],
      r0: 0.19,
      r1: 0.06,
    },
    {
      pts: [
        new THREE.Vector3(0.08, 3.95, 0.05),
        new THREE.Vector3(-0.52, 4.85, 0.28),
        new THREE.Vector3(-0.92, 5.38, 0.42),
      ],
      r0: 0.17,
      r1: 0.06,
    },
  ];

  for (const br of branches) {
    const geo = makeTaperedBranch(br.pts, br.r0, br.r1, 16, 10);
    const mesh = new THREE.Mesh(geo, barkMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    targetGroup.add(mesh);
  }

  // Layered soft clay blossom canopy puffs
  const blossomMat = createClayMat({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0,
    sheen: 0.5,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#fff7fa'),
  });
  patchTreeMat(blossomMat);

  // Subtle organic displacement on clay cloud puffs
  const puffGeo = new THREE.IcosahedronGeometry(1, 3);
  const posAttr = puffGeo.attributes.position;
  const pv = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i++) {
    pv.fromBufferAttribute(posAttr, i);
    const bump =
      1 +
      Math.sin(pv.x * 3.1) * Math.cos(pv.y * 2.8) * 0.07 +
      Math.sin(pv.z * 3.4 + pv.x * 2.1) * 0.05;
    pv.multiplyScalar(bump);
    pv.y *= 0.78; // slightly pillowed cloud silhouette
    posAttr.setXYZ(i, pv.x, pv.y, pv.z);
  }
  puffGeo.computeVertexNormals();

  // Anchor cloud centers on branch tips + crown
  const clusters: Array<[number, number, number, number]> = [
    [-1.85, 4.35, 0.85, 1.35],
    [1.92, 4.6, -0.78, 1.3],
    [1.15, 4.85, 1.55, 1.2],
    [-1.45, 4.9, -1.48, 1.25],
    [0.2, 5.85, -0.1, 1.45],
    [-0.85, 5.65, 0.45, 1.15],
    [0.05, 4.95, 0.15, 1.6],
    [-0.95, 4.65, 0.1, 1.25],
    [0.95, 4.75, 0.35, 1.2],
    [0.0, 4.5, -1.15, 1.25],
  ];

  const puffCount = 86;
  const puffs = new THREE.InstancedMesh(puffGeo, blossomMat, puffCount);
  puffs.castShadow = true;
  puffs.receiveShadow = true;

  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  // Fill with organic pink-to-blush-white clay tones so HSV recolor shader catches them beautifully
  const claySwatches = ['#f8b7c9', '#f6a6bc', '#fbd2de', '#f295b0', '#fce6ec'];
  for (let i = 0; i < puffCount; i++) {
    const c = clusters[i % clusters.length];
    const spread = i < clusters.length ? 0 : c[3] * 0.72;
    const ang = rand(0, Math.PI * 2);
    const r = Math.sqrt(Math.random()) * spread;
    const px = c[0] + Math.cos(ang) * r;
    const py = c[1] + rand(-0.42, 0.48) * (i < clusters.length ? 0.3 : 1);
    const pz = c[2] + Math.sin(ang) * r;

    const baseR = i < clusters.length ? c[3] * 0.66 : rand(0.36, 0.78);
    pos.set(px, py, pz);
    euler.set(rand(-0.35, 0.35), rand(0, Math.PI * 2), rand(-0.35, 0.35));
    quat.setFromEuler(euler);
    scl.set(baseR * rand(0.92, 1.12), baseR * rand(0.84, 1.04), baseR * rand(0.92, 1.12));
    mat4.compose(pos, quat, scl);
    puffs.setMatrixAt(i, mat4);

    col.set(claySwatches[Math.floor(Math.random() * claySwatches.length)]);
    col.offsetHSL(0, rand(-0.03, 0.03), rand(-0.03, 0.04));
    puffs.setColorAt(i, col);
  }
  puffs.instanceMatrix.needsUpdate = true;
  if (puffs.instanceColor) puffs.instanceColor.needsUpdate = true;
  puffs.computeBoundingSphere();
  targetGroup.add(puffs);

  // Subtle clay ground moss/petal cushion ring around base
  const mossMat = createClayMat({
    color: '#d9a4a8',
    roughness: 0.92,
    sheen: 0.2,
  });
  const mound = new THREE.Mesh(new THREE.SphereGeometry(0.92, 16, 10), mossMat);
  mound.scale.set(1.3, 0.16, 1.25);
  mound.position.y = -0.02;
  mound.receiveShadow = true;
  targetGroup.add(mound);

  canopy.y = treeHeight * 0.66;
  canopy.rx = 2.75;
  canopy.ry = 1.45;
  canopy.rz = 2.65;
}
