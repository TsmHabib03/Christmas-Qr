import { useEffect, useRef, useState } from 'react';
import { Gift, Snowflake, Volume2, VolumeX, Share2, ChevronLeft, Sparkles } from 'lucide-react';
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
  const [snow, setSnow] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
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

  const chooseWallet = (index: number) => {
    if (isQr) engineRef.current?.setQr(false);
    engineRef.current?.setWallet(index);
  };
  const toggleSound = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const on = await engine.toggleSound();
    setSoundOn(on);
    if (!on && !soundOn) showToast('Add your audio file to enable music');
  };
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: giftConfig.title, text: giftConfig.subtitle, url: location.href });
      else { await navigator.clipboard.writeText(location.href); showToast('Gift link copied'); }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) showToast('Could not share this link');
    }
  };

  return <section ref={heroRef} className="sakura-hero" aria-label="Christmas wallet gifts">
    <div ref={canvasMountRef} className="sakura-canvas-mount" />
    <div className="gift-greeting"><p>{giftConfig.recipient ? `For ${giftConfig.recipient}` : 'A LITTLE SOMETHING FOR YOU'}</p><h1>{giftConfig.title}</h1><span>{giftConfig.subtitle}</span><small>{giftConfig.message} — {giftConfig.sender}</small></div>
    <div className={`sakura-loader${loaded ? ' is-done' : ''}`} role="status"><Gift size={38} strokeWidth={1.3} /><span>Wrapping your gifts…</span><div className="sakura-loader-bar"><i style={{ width: `${progress}%` }} /></div></div>
    {contextLost && <div className="sakura-loader" role="alert"><span>Restoring 3D scene…</span></div>}
    <div className={`sakura-toast${toast ? ' is-on' : ''}`} role="status" aria-live="polite">{toast}</div>
    <div ref={uiRef} className="sakura-ui">
      <button type="button" className="sakura-hint" onClick={() => isQr ? engineRef.current?.setQr(false) : engineRef.current?.openWallet(selected)} aria-pressed={isQr} disabled={!activeWallet}>
        {isQr ? <ChevronLeft size={19} /> : <Gift size={19} />}<span className="sakura-hint-text">{isQr ? 'Back to the gifts' : 'Tap a gift to reveal its QR'}</span>
      </button>
      <div className="sakura-share-row wallet-row" role="group" aria-label="Choose a wallet gift">
        {wallets.map((wallet, index) => <button key={wallet.id} type="button" className={`wallet-option${selected === index ? ' is-selected' : ''}`} aria-pressed={selected === index} onClick={() => chooseWallet(index)}><img src={wallet.logoPath} alt="" /><span>{wallet.name}</span></button>)}
        <button className="sakura-btn-share gift-share" type="button" onClick={share} aria-label="Share this gift"><Share2 size={19} /><span>Share</span></button>
      </div>
      <div className="sakura-seg" role="toolbar" aria-label="Gift controls">
        <button type="button" className="sakura-seg-btn" onClick={() => isQr ? engineRef.current?.setQr(false) : engineRef.current?.openWallet(selected)} disabled={!activeWallet}><Gift /><span>{isQr ? 'Close' : 'Open'}</span></button>
        <button type="button" className={`sakura-seg-btn${snow ? ' is-active' : ''}`} aria-pressed={snow} onClick={() => { setSnow(!snow); engineRef.current?.setBreeze(!snow); }}><Snowflake /><span>Snow</span></button>
        <button type="button" className="sakura-seg-btn" onClick={() => { if (!activeWallet) return; const next = (selected + 1) % wallets.length; chooseWallet(next); }} disabled={!activeWallet}><Sparkles /><span>Gifts</span></button>
        <button type="button" className={`sakura-seg-btn sakura-seg-btn--icon${soundOn ? ' is-active' : ''}`} aria-pressed={soundOn} aria-label={soundOn ? 'Turn music off' : 'Turn music on'} onClick={toggleSound}>{soundOn ? <Volume2 /> : <VolumeX />}</button>
      </div>
      <div className="gift-meta"><span>{isQr ? (qrAvailable ? `${activeWallet?.name} QR code` : `${activeWallet?.name} QR coming soon`) : 'Choose a wallet or tap a gift'}</span><label>Volume <input type="range" min="0" max="1" step="0.05" value={volume} onChange={e => { const value = Number(e.target.value); setVolume(value); engineRef.current?.setVolume(value); }} aria-label="Music volume" /></label></div>
    </div>
  </section>;
}
