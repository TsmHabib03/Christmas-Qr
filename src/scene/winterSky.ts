import * as THREE from 'three';

// A still, defocused forest behind the rotating miniature. Repaint only on resize.
export function paintForest(canvas: HTMLCanvasElement, w: number, h: number, horizon: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = w;
  canvas.height = h;
  let seed = 517;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sky = ctx.createRadialGradient(w / 2, horizon, 0, w / 2, horizon, Math.max(h * .78, w * .63));
  sky.addColorStop(0, '#aaddfc');
  sky.addColorStop(.32, '#3f76b4');
  sky.addColorStop(.68, '#143563');
  sky.addColorStop(1, '#071938');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const twilight = ctx.createLinearGradient(0, 0, 0, horizon);
  twilight.addColorStop(0, '#021131aa');
  twilight.addColorStop(.87, '#10244600');
  ctx.fillStyle = twilight;
  ctx.fillRect(0, 0, w, horizon);

  // Irregular, overlapping boughs on both sides of a moonlit clearing.
  const unit = Math.min(w * 1.1, h);
  for (let layer = 0; layer < 3; layer++) {
    const count = Math.ceil(w / unit * (34 - layer * 11));
    for (let i = 0; i <= count; i++) {
      const x = (i + random() * .8 - .4) * w / count;
      const edge = Math.min(1, Math.abs(x / w - .5) * 2);
      const base = horizon + unit * (.03 * layer - .05 * edge + random() * .055);
      const height = unit * (.07 + edge ** 2 * (.18 + layer * .14)) * (.56 + random() * .65);
      ctx.fillStyle = ['#3669a366', '#1e4a7b99', '#0d2d55bd'][layer];
      ctx.beginPath();
      ctx.moveTo(x, base - height);
      for (const side of [1, -1]) {
        for (let j = 0; j < 32; j++) {
          const v = (side === 1 ? j + 1 : 32 - j) / 32;
          const extent = height * v ** .8 * (.105 + random() * .095);
          ctx.lineTo(x + side * extent, base - height * (1 - v));
          ctx.lineTo(x + side * extent * .53, base - height * (1 - v + .035 * side));
        }
      }
      ctx.fill();
    }
  }

  const ground = ctx.createLinearGradient(0, horizon - unit * .05, 0, h);
  ground.addColorStop(0, '#83b6e2');
  ground.addColorStop(.22, '#4b80b8');
  ground.addColorStop(.64, '#173867');
  ground.addColorStop(1, '#091e3c');
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, horizon - .04 * unit);
  ctx.bezierCurveTo(.35*w, horizon + .04*unit, .6*w, horizon + .02*unit, w, horizon - .025*unit);
  ctx.lineTo(w, h);
  ctx.fill();

  // Distant strings of out-of-focus Christmas lights.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 85; i++) {
    const x = random() * w;
    const edge = Math.abs(x / w - .5) * 2;
    if (edge < .48) continue;
    const y = horizon - unit * (.035 + random() ** 2 * .28 * edge ** 2);
    const r = unit * (.002 + random() ** 3 * .009);
    const light = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    light.addColorStop(0, '#ffce79');
    light.addColorStop(.24, '#ffae54aa');
    light.addColorStop(.36, '#ff9e443d');
    light.addColorStop(1, '#ff9c3800');
    ctx.fillStyle = light;
    ctx.globalAlpha = .35 + random() * .64;
    ctx.fillRect(x - r*4, y - r*4, r*8, r*8);
  }
}

// Screen-space snowfall keeps gravity vertical during drags. Depth controls
// speed, focus and opacity. Distant flakes sit behind the opaque diorama.
export class Snowfall {
  private readonly uniforms = {
    time: { value: 0 }, fade: { value: 1 },
    viewport: { value: new THREE.Vector2() }, pixelRatio: { value: 1 },
  };
  readonly points: THREE.Points;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    const seeds = new Float32Array(1600 * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `
        uniform float time, pixelRatio;
        uniform vec2 viewport;
        varying float depth, brightness;
        void main() {
          depth = pow(position.z, 2.0);
          float phase = position.x * 130.0;
          float speed = 18.0 + 73.0 * depth + 11.0 * sin(phase);
          vec2 span = viewport + 40.0;
          vec2 p = position.xy * span;
          p.y -= speed * time;
          p.x += (8.0 + 17.0 * depth) * sin(time * 0.72 + phase)
               + speed * (time * 0.15 + 0.5 * sin(time * 0.37));
          p = mod(p, span) - 20.0;
          float nearBlur = smoothstep(.84, 1.0, depth);
          gl_Position = vec4(2.0 * p / viewport - 1.0, depth < .7 ? .9999 : 0., 1.);
          gl_PointSize = pixelRatio * (1.7 + 4.6 * depth + 14.0 * nearBlur);
          brightness = (.45 + .4 * depth + .13 * sin(time + phase)) * (1.0 - .67 * nearBlur);
        }`,
      fragmentShader: `
        uniform float fade;
        varying float depth, brightness;
        void main(){
          float r = length(gl_PointCoord - .5) * 2.0;
          float core = mix(.48, .0, smoothstep(.65, .92, depth));
          float alpha = 1.0 - smoothstep(core, 1., r);
          gl_FragColor = vec4(.94, .98, 1., alpha * brightness * fade);
        }`,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }

  resize(w: number, h: number, pixelRatio: number) {
    this.uniforms.viewport.value.set(w, h);
    this.uniforms.pixelRatio.value = pixelRatio;
    this.points.geometry.setDrawRange(0, Math.min(1600, Math.ceil(w * h / 1220)));
  }

  update(time: number, fade: number) {
    this.uniforms.time.value = time;
    this.uniforms.fade.value = fade;
    this.points.visible = fade > .001;
  }
}
