import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Gift, Volume2, VolumeX } from 'lucide-react';
import { giftConfig } from './config/giftConfig';
import { SakuraEngine } from './scene/sakuraEngine';

export default function App() {
  const heroRef = useRef<HTMLElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const uiRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<SakuraEngine | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [isQr, setIsQr] = useState(false);
  const [selected, setSelected] = useState(0);
  const [qrAvailable, setQrAvailable] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [soundPending, setSoundPending] = useState(false);
  const [volume, setVolume] = useState(.45);
  const [contextLost, setContextLost] = useState(false);
  const [toast, setToast] = useState('');
  const wallets = giftConfig.wallets.filter(wallet => wallet.visible);
  const activeWallet = wallets[selected];

  const showToast = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2800);
  };

  useEffect(() => {
    if (!heroRef.current || !canvasMountRef.current || !uiRef.current) return;
    const engine = new SakuraEngine(canvasMountRef.current, heroRef.current, uiRef.current, {
      onProgress: setProgress,
      onReady: () => { setProgress(100); setLoaded(true); },
      onQrChange: setIsQr,
      onWalletChange: setSelected,
      onQrAvailability: setQrAvailable,
      onContextLost: setContextLost,
    });
    engineRef.current = engine;
    return () => { window.clearTimeout(toastTimer.current); engine.dispose(); engineRef.current = null; };
  }, []);

  const toggleSound = async () => {
    const engine = engineRef.current;
    if (!engine || soundPending) return;
    setSoundPending(true);
    const on = await engine.toggleSound();
    if (engine !== engineRef.current) {
      setSoundPending(false);
      return;
    }
    setSoundPending(false);
    setSoundOn(on);
    if (!on && !soundOn) showToast('Music is unavailable');
  };

  return <section ref={heroRef} className="sakura-hero" aria-label="Christmas wallet gift">
    <div ref={canvasMountRef} className="sakura-canvas-mount" />
    <div className="gift-greeting">
      <p>{giftConfig.recipient ? `For ${giftConfig.recipient}` : 'A LITTLE SOMETHING FOR YOU'}</p>
      <h1>{giftConfig.title}</h1>
      <span key={isQr ? activeWallet?.id : 'greeting'}>
        {isQr && giftConfig.demoQr ? `${activeWallet?.name} demo QR · No payment` : giftConfig.subtitle}
      </span>
      <small>{giftConfig.message} — {giftConfig.sender}</small>
    </div>
    <div className={`sakura-loader${loaded ? ' is-done' : ''}`} role="status" aria-hidden={loaded}>
      <Gift size={38} strokeWidth={1.3} />
      <span>Wrapping your gift…</span>
      <div className="sakura-loader-bar"><i style={{ width: `${progress}%` }} /></div>
    </div>
    {contextLost && <div className="sakura-loader" role="alert"><span>Restoring 3D scene…</span></div>}
    <div className={`sakura-toast${toast ? ' is-on' : ''}`} role="status" aria-live="polite">{toast}</div>
    <div ref={uiRef} className="sakura-ui">
      <button
        type="button"
        className="sakura-hint"
        onClick={() => isQr ? engineRef.current?.setQr(false) : engineRef.current?.openWallet(selected)}
        disabled={!loaded || !activeWallet || contextLost}
      >
        <span key={isQr ? 'back' : 'reveal'}>
          {isQr ? <ChevronLeft /> : <Gift />}
          {isQr ? 'Back to the gift' : giftConfig.demoQr ? 'Tap the gift to see a demo QR' : 'Tap the gift to reveal its QR'}
        </span>
      </button>
      <div className="wallet-row" role="group" aria-label="Choose a wallet">
        {wallets.map((wallet, index) => (
          <button
            key={wallet.id}
            type="button"
            className="wallet-option"
            aria-pressed={selected === index}
            onClick={() => engineRef.current?.setWallet(index)}
            disabled={!loaded || contextLost}
          >
            <img src={wallet.logoPath} alt="" />
            {wallet.name}
          </button>
        ))}
      </div>
      <div className="gift-meta">
        <span className="sr-only" role="status">
          {isQr && `${activeWallet?.name} ${giftConfig.demoQr ? 'demo QR, no payment' : qrAvailable ? 'QR code' : 'QR code coming soon'}`}
        </span>
        <button
          type="button"
          className="sound-toggle"
          aria-label={soundOn ? 'Turn music off' : 'Turn music on'}
          disabled={soundPending}
          onClick={toggleSound}
        >
          {soundOn ? <Volume2 size={21} /> : <VolumeX size={21} />}
        </button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={volume}
          aria-label="Music volume"
          aria-valuetext={`${Math.round(volume * 100)}%`}
          onChange={e => {
            const value = e.currentTarget.valueAsNumber;
            setVolume(value);
            engineRef.current?.setVolume(value);
          }}
        />
      </div>
    </div>
  </section>;
}
