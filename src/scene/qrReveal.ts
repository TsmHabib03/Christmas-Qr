import { ISO_POLAR_DEG, PLINTH, clamp01, smooth } from './palettes';
import type { QrMatrix } from './qrMatrix';

const LID_MS = 135;
const TURN_MS = 800;
const PERSPECTIVE = 2.85; // in board widths

// Project the top of each column back onto the tilted board. The browser
// projects the board itself, so the rim, artwork and blocks share one camera.
function drawBlocks(
  ctx: CanvasRenderingContext2D, matrix: QrMatrix, ink: string,
  wave: number, tilt: number, yaw: number, scale: number,
) {
  const { size, blocks } = matrix;
  const center = size / 2;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const eyeZ = PERSPECTIVE * size * Math.cos(tilt) / scale;
  const slope = Math.tan(tilt);
  const settle = smooth((wave - .62) / .38);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);

  // Painter's order changes as the camera turns.
  for (const b of blocks) b.depth = b.x * sin + b.y * cos;
  blocks.sort((a, b) => a.depth - b.depth);
  for (const b of blocks) {
    const local = clamp01((wave - b.delay) / .40);
    if (!local) continue;
    const rise = 1 - (1 - local) ** 3;
    const height = rise * b.height * (1 - settle);
    const zoom = 1 / (1 - height / eyeZ);
    const x = center + (b.x - center - height * slope * sin) * zoom;
    const y = center + (b.y - center - height * slope * cos) * zoom;
    const r = (.18 + .30 * rise + .02 * settle) * zoom;
    const dx = b.x > x ? r : -r;
    const dy = b.y > y ? r : -r;

    // Two visible sides and a softly bevelled top, in module units.
    if (height > .01) {
      ctx.fillStyle = '#0c2548';
      ctx.beginPath();
      ctx.moveTo(x + dx, y - dy);
      ctx.lineTo(b.x + dx, b.y - dy);
      ctx.lineTo(b.x + dx, b.y + dy);
      ctx.lineTo(x + dx, y + dy);
      ctx.fill();
      ctx.fillStyle = '#36547a';
      ctx.beginPath();
      ctx.moveTo(x - dx, y + dy);
      ctx.lineTo(b.x - dx, b.y + dy);
      ctx.lineTo(b.x + dx, b.y + dy);
      ctx.lineTo(x + dx, y + dy);
      ctx.fill();
    }
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.roundRect(x - r, y - r, r * 2, r * 2, .11 * (1 - settle));
    ctx.fill();
    if (height > .01) {
      ctx.fillStyle = 'rgba(218,242,255,.32)';
      ctx.fillRect(x - r * .75, y - r * .87, r * 1.5, .075 * (1 - settle));
    }
  }
}

export function revealPad(
  pad: HTMLElement, canvas: HTMLCanvasElement | null, matrix: QrMatrix | null,
  ink: string, openedAt: number, startYaw: number,
) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches) return;
  const started = performance.now();
  const switching = started - openedAt >= LID_MS + TURN_MS;
  const stage = pad.parentElement!;
  const width = pad.offsetWidth;
  const giftWidth = stage.querySelector<HTMLElement>('.gift')!.offsetWidth;
  // Match the 5:4 gift camera's 4.57-unit vertical half-span and .8 target.
  const pixelsPerUnit = giftWidth / (2 * 4.57 * 1.25);
  const polar = ISO_POLAR_DEG * Math.PI / 180;
  const initialScale = PLINTH * pixelsPerUnit / width;
  const lift = .8 * Math.sin(polar) * pixelsPerUnit + pad.offsetHeight / 2 - width * .645;
  const available = Math.min(stage.clientWidth, stage.clientHeight) / width;
  const ctx = canvas?.getContext('2d');
  if (canvas && ctx && matrix && typeof ctx.roundRect === 'function') {
    const resolution = Math.min(900, Math.ceil(width * devicePixelRatio * 1.3));
    canvas.width = canvas.height = resolution;
    ctx.scale(resolution / matrix.size, resolution / matrix.size);
    canvas.hidden = false;
  }

  let frame = 0;
  function stop() {
    cancelAnimationFrame(frame);
    reduced.removeEventListener('change', stop);
    pad.style.removeProperty('transform');
    pad.style.removeProperty('opacity');
    pad.style.removeProperty('--trim');
    if (canvas) {
      canvas.hidden = true;
      canvas.width = canvas.height = 0;
      canvas.style.removeProperty('opacity');
    }
  }

  function draw(now: number) {
    const turn = clamp01((now - openedAt - LID_MS) / TURN_MS);
    const wave = switching ? clamp01((now - started) / 425) : clamp01((turn - .09) / .89);
    if (wave === 1 && turn === 1) { stop(); return; }

    // Turn from the gift's current yaw to the nearest straight-on view.
    // On wallet changes only the blocks move. The template stays in place.
    const travel = smooth(turn);
    const yaw = -startYaw * (1 - smooth(turn / .91));
    const tilt = polar * (1 - travel);
    // Leave room for the diagonal and the near edge during the turn.
    const span = Math.abs(Math.sin(yaw)) + Math.abs(Math.cos(yaw));
    const fit = available / (span + .13 * Math.sin(tilt));
    const scale = Math.min(fit, initialScale + (1 - initialScale) * travel);
    if (!switching) {
      pad.style.opacity = String(smooth(turn / .18));
      pad.style.setProperty('--trim', String(smooth((turn - .69) / .29)));
      pad.style.transform = `translateY(${lift * (1 - travel)}px) perspective(${width * PERSPECTIVE}px) rotateX(${tilt}rad) rotateZ(${yaw}rad) scale(${scale})`;
    }
    if (canvas && !canvas.hidden && ctx && matrix) {
      const angle = switching ? .35 * Math.sin(Math.PI * wave) : tilt;
      drawBlocks(ctx, matrix, ink, wave, angle, yaw, scale);
      canvas.style.opacity = String(1 - smooth((wave - .88) / .12));
    }
    frame = requestAnimationFrame(draw);
  }
  reduced.addEventListener('change', stop);
  draw(started);
  return stop;
}
