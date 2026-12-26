import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, Gift, Volume2, VolumeX } from 'lucide-react';
import { giftConfig, type GiftWallet } from './config/giftConfig';
import { paintForest } from './scene/winterSky';
import { SakuraSound } from './scene/sound';
import { ISO_YAW } from './scene/palettes';
import type { SakuraEngine } from './scene/sakuraEngine';
import QrPad from './components/QrPad';

const wallets = giftConfig.wallets.filter(wallet => wallet.visible);

function Forest() {
  const forest = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = forest.current!;
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) paintForest(canvas, width, height, height * .49);
    });
    resize.observe(canvas);
    return () => resize.disconnect();
  }, []);
  return <>
    <canvas ref={forest} className="winter-forest" aria-hidden="true" />
    <div className="flurries" aria-hidden="true"><i /><i /></div>
  </>;
}

function GiftPreview({ wallet, onError }: { wallet: GiftWallet; onError: () => void }) {
  const [parts, setParts] = useState(0);
  return <span className="preview">
    {parts < 2 && <span className="skeleton" role="status" aria-label="Loading Christmas gift">
      <Gift strokeWidth={1.35} /><i /><i />
    </span>}
    {['gift', 'lid'].map(part => <img key={part} className={`poster ${part}-render`}
      src={`/assets/${part}-${wallet.id}.webp`} alt="" draggable={false}
      onLoad={() => setParts(n => n + 1)} onError={onError} />)}
  </span>;
}

export default function App() {
  const [selected, setSelected] = useState(0);
  const [isQr, setIsQr] = useState(false);
  const revealYaw = useRef(ISO_YAW);
  const hint = useRef<HTMLButtonElement>(null);
  const [live, setLive] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [soundPending, setSoundPending] = useState(false);
  const [volume, setVolume] = useState(.45);
  const [musicError, setMusicError] = useState(false);
  const sound = useRef(new SakuraSound());
  const musicStarted = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<SakuraEngine | null>(null);
  const loading = useRef(false);
  const drag = useRef({ start: 0, last: 0, moved: false, distance: 0 });
  const wallet = wallets[selected];
  const current = useRef({ wallet, isQr });

  useEffect(() => {
    current.current = { wallet, isQr };
    if (wallet) engine.current?.setWallet(wallet);
    engine.current?.setQr(isQr);
  }, [wallet, isQr]);

  // A local render is tappable immediately. Load live rotation on demand on
  // touchscreens, metered connections and devices without hardware WebGL.
  const loadScene = async () => {
    const target = canvas.current;
    if (!target || loading.current || engine.current) return;
    loading.current = true;
    try {
      const { SakuraEngine } = await import('./scene/sakuraEngine');
      if (canvas.current !== target) return;
      const scene = new SakuraEngine(target, setLive);
      engine.current = scene;
      if (current.current.wallet) scene.setWallet(current.current.wallet);
      scene.setQr(current.current.isQr);
      scene.rotate(drag.current.distance);
      await scene.load();
    } catch (error) {
      engine.current?.dispose();
      engine.current = null;
      setLive(false);
      console.warn('Using the gift preview', error);
    } finally { loading.current = false; }
  };

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsQr(false);
    };
    document.addEventListener('keydown', escape);
    const connection = (navigator as Navigator & { connection?: { saveData: boolean } }).connection;
    const timer = window.setTimeout(() => {
      if (current.current.isQr || connection?.saveData || !matchMedia('(pointer: fine)').matches) return;
      if (canvas.current?.getContext('webgl2', { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true })) {
        void loadScene();
      }
    }, 800);
    return () => {
      document.removeEventListener('keydown', escape);
      clearTimeout(timer);
      engine.current?.dispose();
      sound.current.dispose();
    };
  }, []);

  const toggleSound = async () => {
    if (soundPending) return;
    musicStarted.current = true;
    setSoundPending(true);
    const on = await sound.current.toggle();
    setMusicError(!on && !soundOn);
    setSoundOn(on);
    setSoundPending(false);
  };

  const reveal = () => {
    revealYaw.current = live && engine.current ? engine.current.viewYaw : ISO_YAW;
    if (!musicStarted.current && volume > 0) void toggleSound();
    hint.current?.focus({ preventScroll: true });
    setIsQr(true);
  };

  return <main className={`sakura-hero${isQr ? ' is-open' : ''}`} aria-label="Christmas wallet gift">
    <Forest />
    <div className="gift-meta">
      {musicError && <span role="status">Music unavailable</span>}
      <button type="button" className="sound-toggle" aria-label={soundOn ? 'Turn music off' : 'Turn music on'}
        disabled={soundPending} onClick={toggleSound}>
        {soundOn ? <Volume2 size={21} /> : <VolumeX size={21} />}
      </button>
      <input type="range" min="0" max="1" step="0.05" value={volume}
        style={{ '--volume': volume * 100 + '%' } as CSSProperties}
        aria-label="Music volume" aria-valuetext={`${Math.round(volume * 100)}%`}
        onChange={e => {
          const value = e.currentTarget.valueAsNumber;
          setVolume(value);
          sound.current.setVolume(value);
        }} />
    </div>
    <div className="stage">
      {wallet ? <>
        <button className={`gift${live ? ' live' : ''}`} type="button"
          aria-label={`Open the ${wallet.name} gift`} disabled={isQr} aria-hidden={isQr}
          onPointerDown={e => {
            if (!e.isPrimary) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { start: e.clientX, last: e.clientX, moved: false, distance: 0 };
          }}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId) || !e.isPrimary) return;
            const d = drag.current;
            if (!d.moved && Math.abs(e.clientX - d.start) < 8) return;
            d.moved = true;
            d.distance = e.clientX - d.start;
            if (engine.current) engine.current.rotate(e.clientX - d.last);
            else void loadScene();
            d.last = e.clientX;
          }}
          onClick={e => { if (!e.detail || !drag.current.moved) reveal(); }}>
          <GiftPreview key={wallet.id} wallet={wallet} onError={loadScene} />
          <canvas ref={canvas} aria-hidden="true" />
        </button>
        {isQr && <QrPad wallet={wallet} startYaw={revealYaw.current} />}
      </> : <p role="status">No wallets available</p>}
    </div>
    <div className="sakura-ui">
      <button ref={hint} type="button" className="sakura-hint" disabled={!wallet}
        onClick={() => isQr ? setIsQr(false) : reveal()}>
        {isQr ? <ChevronLeft /> : <Gift />}
        {isQr ? 'Back to the gift' : 'Tap the gift to reveal the QR'}
      </button>
      <div className="wallet-row" role="group" aria-label="Choose a wallet">
        {wallets.map((item, index) => (
          <button key={item.id} type="button" className="wallet-option" aria-pressed={index === selected}
            onClick={() => setSelected(index)}>
            <img src={item.logoPath} alt="" />
            {item.name}
          </button>
        ))}
      </div>
    </div>
  </main>;
}
