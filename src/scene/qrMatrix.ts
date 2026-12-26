import qrcode from 'qrcode-generator';
import type { GiftWallet } from '../config/giftConfig';
import { QUIET } from './palettes';

// Fixed example data keeps editable wallet labels and real payment images
// completely outside the demo encoder.
const examples: Record<GiftWallet['id'], string> = {
  gcash: 'GCash gift demo',
  maya: 'Maya gift demo',
  maribank: 'MariBank gift demo',
};

interface Block {
  x: number;
  y: number;
  delay: number;
  height: number;
  depth: number;
}

export function demoMatrix(id: GiftWallet['id']) {
  const qr = qrcode(2, 'M');
  qr.addData(examples[id]);
  qr.make();

  // Both the rising blocks and the final SVG use these exact coordinates.
  const n = qr.getModuleCount();
  const blocks: Block[] = [];
  let path = '';
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!qr.isDark(row, col)) continue;
      const x = col + QUIET, y = row + QUIET;
      path += `M${x} ${y}h1v1h-1z`;
      const distance = Math.hypot(col + .5 - n / 2, row + .5 - n / 2) / (n / Math.SQRT2);
      const jitter = ((row * 37 + col * 17) % 29) / 29;
      blocks.push({
        x: x + .5, y: y + .5,
        delay: distance * .38 + jitter * .05,
        height: .55 + 1.6 * (1 - distance) ** 1.5 + jitter * .45,
        depth: 0,
      });
    }
  }
  return { size: n + 2 * QUIET, path, blocks };
}

export type QrMatrix = ReturnType<typeof demoMatrix>;
