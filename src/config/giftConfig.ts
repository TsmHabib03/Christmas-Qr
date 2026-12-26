export interface GiftWallet {
  id: 'gcash' | 'maya' | 'maribank';
  name: string;
  giftName: string;
  color: string;
  ribbon: string;
  logoPath: string;
  qrPath: string;
  visible: boolean;
}

export const giftConfig = {
  // Demo mode encodes plain text only. Disable to use the supplied QR images.
  demoQr: true,
  title: 'Merry Christmas!',
  subtitle: 'A little pamasko for you',
  sender: 'Someone who cares',
  recipient: '',
  qrRecipient: 'JAUDIAN HABIB D.',
  qrPhone: '09245491736',
  message: 'Wishing you a season filled with love and little moments of joy.',
  wallets: [
    { id: 'gcash', name: 'GCash', giftName: 'GCash gift', color: '#0876ec', ribbon: '#f3f7ff', logoPath: '/assets/gcash-icon.jpg', qrPath: '/qr/gcash.png', visible: true },
    { id: 'maya', name: 'Maya', giftName: 'Maya gift', color: '#161b19', ribbon: '#17da91', logoPath: '/assets/maya-logo.jpg', qrPath: '/qr/maya.png', visible: true },
    { id: 'maribank', name: 'MariBank', giftName: 'MariBank gift', color: '#f57308', ribbon: '#1c69d8', logoPath: '/assets/maribank-icon.jpg', qrPath: '/qr/maribank.png', visible: true },
  ] satisfies GiftWallet[],
};
