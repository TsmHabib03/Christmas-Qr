/** Plays only the beginning of an audio file supplied by the site owner. */
export class SakuraSound {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private buffer: AudioBuffer | null = null;
  private volume = 0.45;
  private loading = false;
  private disposed = false;

  async toggle(): Promise<boolean> {
    if (this.source) { this.stop(); return false; }
    if (this.loading || this.disposed) return false;
    this.loading = true;
    try {
      this.context ??= new AudioContext();
      await this.context.resume();
      if (!this.buffer) {
        const response = await fetch('/audio/christmas-in-our-hearts.mp3');
        if (!response.ok || !response.headers.get('content-type')?.includes('audio')) throw new Error('Audio unavailable');
        this.buffer = await this.context.decodeAudioData(await response.arrayBuffer());
      }
      if (this.disposed) return false;
      this.gain ??= this.context.createGain();
      this.gain.gain.value = this.volume;
      this.gain.connect(this.context.destination);
      this.source = this.context.createBufferSource();
      this.source.buffer = this.buffer;
      this.source.loop = true;
      this.source.loopStart = 0;
      this.source.loopEnd = Math.min(17, this.buffer.duration);
      this.source.connect(this.gain);
      this.source.start(0, 0);
      return true;
    } catch {
      this.stop();
      return false;
    } finally { this.loading = false; }
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.gain) this.gain.gain.value = this.volume;
  }
  // Existing scene calls remain harmless without the old synthesized melody.
  arp(_up = true): void {}
  wind(_level: number): void {}
  private stop(): void {
    if (this.source) { this.source.stop(); this.source.disconnect(); this.source = null; }
    if (this.gain) this.gain.disconnect();
  }
  dispose(): void {
    this.disposed = true;
    this.stop();
    if (this.context) void this.context.close().catch(() => {});
    this.context = null; this.buffer = null;
  }
}
