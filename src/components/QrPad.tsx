import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { giftConfig, type GiftWallet } from '../config/giftConfig';
import { QR_INK } from '../scene/palettes';
import { demoMatrix } from '../scene/qrMatrix';
import { revealPad } from '../scene/qrReveal';

function WalletImage({ wallet }: { wallet: GiftWallet }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div role="status" className="code missing-code">{wallet.name} QR unavailable</div>;
  return <img className="code wallet-image" src={wallet.qrPath} alt={`${wallet.name} QR code`}
    onError={() => setFailed(true)} />;
}

export default function QrPad({ wallet, startYaw }: { wallet: GiftWallet; startYaw: number }) {
  const pad = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [openedAt] = useState(() => performance.now());
  const matrix = useMemo(() => giftConfig.demoQr ? demoMatrix(wallet.id) : null, [wallet.id]);
  const ink = QR_INK[wallet.id];

  useLayoutEffect(() => {
    return revealPad(pad.current!, canvas.current, matrix, ink, openedAt, startYaw);
  }, [matrix, ink, openedAt, startYaw]);

  return <figure ref={pad} className="qr-pad" aria-label={`${wallet.name} QR`}>
    <div className="snow-cap" aria-hidden="true">
      <svg viewBox="0 0 340 34">
        <path d="M6 12 Q70 44 148 4 M192 4 Q270 44 334 12" fill="none" stroke="#51828a" strokeWidth="1.6" />
        {[18, 43, 70, 97, 123, 217, 243, 270, 297, 322].map((x, i) =>
          <g key={x} transform={`translate(${x} ${[17, 24, 26, 24, 16, 16, 24, 26, 24, 17][i]})`}>
            <circle r="5" fill={['#e74642', '#ffb72c', '#1da784', '#ffb72c'][i % 4]} />
            <circle r="2" cx="-1" cy="-1.5" fill="#fffad7" />
          </g>
        )}
      </svg>
      <img src="/assets/bow.webp" alt="" />
    </div>
    {matrix ? <div className="matrix">
      <svg className="code" viewBox={`0 0 ${matrix.size} ${matrix.size}`} role="img"
        aria-label={`${wallet.name} sample QR`} shapeRendering="crispEdges">
        <rect width={matrix.size} height={matrix.size} fill="white" />
        <path d={matrix.path} fill={ink} />
      </svg>
      <canvas hidden ref={canvas} aria-hidden="true" />
    </div> : <WalletImage key={wallet.id} wallet={wallet} />}
    <figcaption className="recipient">
      <strong>{giftConfig.qrRecipient.toLowerCase()}</strong>
      <span>{giftConfig.qrPhone}</span>
    </figcaption>
    <img className="pine" src="/assets/pine.webp" alt="" />
    <img className="snowman" src="/assets/snowman.webp" alt="" />
    <div className="sparkles" aria-hidden="true">
      {Array.from({length: 16}, (_, i) => <i key={i} style={{
        '--angle': `${i * 22.5}deg`, '--delay': `${(i % 4) * 35}ms`,
      } as CSSProperties} />)}
    </div>
  </figure>;
}
