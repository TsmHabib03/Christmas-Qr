import qrcode from 'qrcode-generator';
import type { GiftWallet } from '../config/giftConfig';

// Fixed example data keeps editable wallet labels and real payment images
// completely outside the demo encoder.
const examples: Record<GiftWallet['id'], string> = {
  gcash: 'GCash gift demo',
  maya: 'Maya gift demo',
  maribank: 'MariBank gift demo',
};

export function demoMatrix(id: GiftWallet['id']) {
  const qr = qrcode(2, 'M');
  qr.addData(examples[id]);
  qr.make();
  return qr;
}
