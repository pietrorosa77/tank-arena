/** Every sound is synthesised with Web Audio: no files. Effects and a small procedural soundtrack. */

export type Sfx =
  | 'cannon'
  | 'minigun'
  | 'rockets'
  | 'flamer'
  | 'ricochet'
  | 'mortar'
  | 'tesla'
  | 'mines'
  | 'railgun'
  | 'frost'
  | 'explosion'
  | 'bigExplosion'
  | 'hit'
  | 'bounce'
  | 'crate'
  | 'pickup'
  | 'flagStolen'
  | 'flagLost'
  | 'flagCaptured'
  | 'flagReturned'
  | 'move'
  | 'select'
  | 'back'
  | 'win'
  | 'lose'
  | 'zap'
  | 'cluck'
  | 'bumper'
  | 'jump'
  | 'land'
  | 'teleport'
  | 'nitro'
  | 'overheat'
  | 'cooled'
  | 'smoke'
  | 'repair'
  | 'repaired';

/** The shortest gap between two plays of the same sound, so a minigun does not become a wall of noise. */
const GAP: Partial<Record<Sfx, number>> = { minigun: 0.06, flamer: 0.12, hit: 0.05, bounce: 0.05, explosion: 0.05, nitro: 0.4, land: 0.1, repair: 0.6, repaired: 0.6 };

export type MusicKind = 'menu' | 'battle' | null;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<Sfx, number>();
  private soundOn = true;
  private musicOn = true;
  private music: MusicKind = null;
  private seqTimer: number | null = null;
  private nextNote = 0;
  private stepIdx = 0;

  setSound(on: boolean): void {
    this.soundOn = on;
    if (this.sfxBus) this.sfxBus.gain.value = on ? 0.55 : 0;
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    if (this.musicBus) this.musicBus.gain.value = on ? 0.32 : 0;
    this.restartMusic();
  }

  /** Browsers only allow sound after the first click or key: call this from such an event. */
  unlock(): void {
    if (!this.soundOn && !this.musicOn) return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.soundOn ? 0.55 : 0;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicOn ? 0.32 : 0;
      this.musicBus.connect(this.master);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.restartMusic();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Plays an effect; `vol` (0 to 1) lets far-away sounds be quieter. */
  play(kind: Sfx, vol = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.soundOn || !this.sfxBus || vol <= 0.02) return;
    const now = ctx.currentTime;
    const gap = GAP[kind] ?? 0.03;
    if (now - (this.last.get(kind) ?? -1) < gap) return;
    this.last.set(kind, now);
    const v = Math.min(1, vol);
    switch (kind) {
      case 'cannon':
        this.thump(90, 40, 0.25, 0.9 * v);
        this.hiss(0.12, 1800, 0.5 * v);
        break;
      case 'minigun':
        this.hiss(0.04, 3500, 0.35 * v);
        this.tone('square', 220, 110, 0.03, 0.12 * v);
        break;
      case 'rockets':
        this.hiss(0.45, 900, 0.45 * v, 2400);
        break;
      case 'flamer':
        this.hiss(0.18, 600, 0.35 * v, 300);
        break;
      case 'ricochet':
        this.thump(130, 70, 0.15, 0.6 * v);
        this.tone('sine', 1400, 2200, 0.12, 0.12 * v);
        break;
      case 'mortar':
        this.thump(60, 30, 0.35, 0.9 * v);
        this.tone('sine', 900, 300, 0.6, 0.1 * v);
        break;
      case 'tesla':
        this.tone('sawtooth', 70, 40, 0.25, 0.25 * v);
        this.hiss(0.2, 5000, 0.3 * v);
        break;
      case 'mines':
        this.tone('square', 880, 880, 0.06, 0.12 * v);
        this.tone('square', 660, 660, 0.06, 0.12 * v, 0.08);
        break;
      case 'railgun':
        this.tone('sawtooth', 2400, 120, 0.4, 0.3 * v);
        this.hiss(0.3, 6000, 0.3 * v);
        break;
      case 'frost':
        this.tone('triangle', 1800, 600, 0.25, 0.25 * v);
        break;
      case 'explosion':
        this.thump(70, 25, 0.5, 0.9 * v);
        this.hiss(0.5, 700, 0.8 * v, 200);
        break;
      case 'bigExplosion':
        this.thump(55, 20, 0.9, 1 * v);
        this.hiss(1.1, 900, 1 * v, 120);
        break;
      case 'hit':
        this.tone('square', 300, 120, 0.06, 0.15 * v);
        break;
      case 'bounce':
        this.tone('sine', 1800, 2600, 0.08, 0.12 * v);
        break;
      case 'crate':
        this.hiss(0.25, 1200, 0.5 * v, 400);
        this.thump(160, 80, 0.15, 0.4 * v);
        break;
      case 'pickup':
        this.arp([660, 880, 1320], 0.06, 'triangle', 0.25 * v);
        break;
      case 'flagStolen':
        this.arp([523, 659, 784, 1046], 0.08, 'square', 0.18 * v);
        break;
      case 'flagLost':
        this.arp([523, 415, 330, 262], 0.12, 'sawtooth', 0.2 * v);
        break;
      case 'flagCaptured':
        this.arp([523, 659, 784, 1046, 1318, 1568], 0.08, 'square', 0.2 * v);
        break;
      case 'flagReturned':
        this.arp([784, 1046], 0.1, 'triangle', 0.25 * v);
        break;
      case 'move':
        this.tone('triangle', 900, 900, 0.04, 0.12);
        break;
      case 'select':
        this.arp([880, 1320], 0.05, 'triangle', 0.18);
        break;
      case 'back':
        this.arp([660, 440], 0.05, 'triangle', 0.18);
        break;
      case 'zap':
        this.tone('sawtooth', 120, 60, 0.5, 0.35 * v);
        this.hiss(0.5, 7000, 0.45 * v, 1500);
        this.thump(70, 25, 0.5, 0.8 * v);
        break;
      case 'cluck':
        this.tone('square', 900, 600, 0.06, 0.15 * v);
        this.tone('square', 1100, 700, 0.08, 0.15 * v, 0.09);
        this.hiss(0.2, 1500, 0.3 * v);
        break;
      case 'bumper':
        this.tone('triangle', 520, 1040, 0.12, 0.3 * v);
        this.tone('sine', 1560, 1560, 0.08, 0.12 * v, 0.03);
        break;
      case 'jump':
        this.tone('triangle', 180, 620, 0.2, 0.28 * v);
        this.hiss(0.18, 1400, 0.25 * v, 4200);
        break;
      case 'land':
        this.thump(100, 38, 0.2, 0.75 * v);
        this.hiss(0.12, 900, 0.3 * v, 300);
        break;
      case 'teleport':
        this.tone('sine', 380, 1700, 0.28, 0.25 * v);
        this.tone('triangle', 1700, 420, 0.3, 0.2 * v, 0.1);
        this.hiss(0.25, 6000, 0.15 * v, 1500, 0.05);
        break;
      case 'nitro':
        this.hiss(0.45, 600, 0.4 * v, 2600);
        this.tone('sawtooth', 90, 220, 0.4, 0.12 * v);
        break;
      case 'overheat':
        this.hiss(0.7, 3500, 0.5 * v, 700);
        this.tone('sawtooth', 320, 110, 0.45, 0.2 * v);
        break;
      case 'cooled':
        this.tone('triangle', 900, 1500, 0.1, 0.18 * v);
        this.tone('triangle', 1500, 1500, 0.08, 0.12 * v, 0.09);
        break;
      case 'smoke':
        // A canister popping, and the hiss of the cloud coming out.
        this.thump(170, 60, 0.12, 0.5 * v);
        this.hiss(0.7, 4200, 0.4 * v, 600, 0.04);
        break;
      case 'repair':
        // Hydraulics, and two rising beeps: the repair has begun.
        this.hiss(0.3, 1100, 0.18 * v, 450);
        this.tone('triangle', 330, 330, 0.08, 0.16 * v, 0.05);
        this.tone('triangle', 495, 495, 0.1, 0.16 * v, 0.15);
        break;
      case 'repaired':
        this.arp([660, 880, 1320], 0.08, 'sine', 0.22 * v);
        break;
      case 'win':
        this.arp([523, 659, 784, 1046, 784, 1046, 1318], 0.13, 'square', 0.2);
        break;
      case 'lose':
        this.arp([392, 370, 349, 262], 0.22, 'sawtooth', 0.2);
        break;
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Building blocks.

  private env(g: GainNode, start: number, peak: number, dur: number): void {
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, bus?: AudioNode): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, vol, dur);
    o.connect(g).connect(bus ?? this.sfxBus!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private thump(f0: number, f1: number, dur: number, vol: number): void {
    this.tone('sine', f0 * 2, f1, dur, vol);
  }

  private hiss(dur: number, freq: number, vol: number, toFreq?: number, delay = 0, bus?: AudioNode): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
    const g = ctx.createGain();
    this.env(g, t, vol, dur);
    src.connect(f).connect(g).connect(bus ?? this.sfxBus!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private arp(freqs: number[], step: number, type: OscillatorType, vol: number): void {
    freqs.forEach((f, i) => this.tone(type, f, f, step * 1.4, vol, i * step));
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Music: a tiny step sequencer, scheduled a little ahead of time.

  playMusic(kind: MusicKind): void {
    if (this.music === kind) return;
    this.music = kind;
    this.restartMusic();
  }

  private restartMusic(): void {
    if (this.seqTimer !== null) {
      window.clearInterval(this.seqTimer);
      this.seqTimer = null;
    }
    if (!this.ctx || !this.musicOn || !this.music) return;
    this.nextNote = this.ctx.currentTime + 0.1;
    this.stepIdx = 0;
    this.seqTimer = window.setInterval(() => this.schedule(), 50);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    const song = SONGS[this.music];
    const stepDur = 60 / song.bpm / 4;
    while (this.nextNote < ctx.currentTime + 0.2) {
      this.playStep(song, this.stepIdx, this.nextNote, stepDur);
      this.nextNote += stepDur;
      this.stepIdx = (this.stepIdx + 1) % (16 * song.chords.length);
    }
  }

  private playStep(song: Song, i: number, t: number, stepDur: number): void {
    const ctx = this.ctx!;
    const bus = this.musicBus!;
    const bar = Math.floor(i / 16);
    const s = i % 16;
    const root = song.chords[bar]!;
    const delay = t - ctx.currentTime;
    if (song.kick[s] === 'x') this.tone('sine', 150, 40, 0.18, 0.9, delay, bus);
    if (song.snare[s] === 'x') this.hiss(0.14, 3000, 0.35, 1200, delay, bus);
    if (song.hat[s] === 'x') this.hiss(0.03, 9000, 0.12, undefined, delay, bus);
    const b = song.bass[s];
    if (b !== '.' && b !== undefined) {
      const semis = Number.parseInt(b, 16) - 0;
      this.tone('sawtooth', midi(root - 24 + semis), midi(root - 24 + semis), stepDur * 1.8, 0.22, delay, bus);
    }
    const l = song.lead[s];
    if (l !== '.' && l !== undefined) {
      const semis = song.scale[Number.parseInt(l, 16) % song.scale.length]!;
      this.tone('square', midi(root + semis), midi(root + semis), stepDur * 1.5, 0.07, delay, bus);
    }
  }
}

interface Song {
  bpm: number;
  /** Root note (MIDI) of each bar. */
  chords: number[];
  scale: number[];
  kick: string;
  snare: string;
  hat: string;
  /** Semitones above the root, in hex, or '.' for rest. */
  bass: string;
  /** Scale degrees, in hex, or '.' for rest. */
  lead: string;
}

const SONGS: Record<'menu' | 'battle', Song> = {
  menu: {
    bpm: 100,
    chords: [57, 53, 55, 52],
    scale: [0, 3, 5, 7, 10, 12, 15],
    kick: 'x.......x.......',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    bass: '0..0..7.0..0..5.',
    lead: '4...3...2.1.....',
  },
  battle: {
    bpm: 138,
    chords: [52, 52, 48, 50],
    scale: [0, 3, 5, 7, 10, 12, 15, 17],
    kick: 'x..x..x.x..x..x.',
    snare: '....x.......x..x',
    hat: 'x.xxx.xxx.xxx.xx',
    bass: '00.0c.0.00.07.5.',
    lead: '5.4.3.2.5.6.7...',
  },
};

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);
