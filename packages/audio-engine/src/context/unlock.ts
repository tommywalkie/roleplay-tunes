// iOS does not treat touchstart / pointerdown as user activation.
const GESTURE_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const;

/** Calls `unlock` on each user gesture until it reports success. Returns a remover. */
export function installGestureUnlock(target: EventTarget, unlock: () => Promise<boolean>) {
  let removed = false;
  const remove = () => {
    removed = true;
    for (const type of GESTURE_EVENTS) target.removeEventListener(type, handler, true);
  };
  const handler = () => {
    void unlock().then((ok) => {
      if (ok && !removed) remove();
    });
  };
  for (const type of GESTURE_EVENTS) target.addEventListener(type, handler, true);
  return remove;
}

/**
 * Must run inside the gesture handler, before `ctx.resume()` settles.
 * - `navigator.audioSession.type = 'playback'` (Safari 16.4+): plays through the iOS silent switch.
 * - 1-sample silent buffer: unlocks older iOS WebKit.
 */
export function primeContext(ctx: AudioContext) {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const session = (nav as { audioSession?: { type: string } } | undefined)?.audioSession;
  if (session) {
    try {
      session.type = 'playback';
    } catch {
      // Best effort.
    }
  }
  const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = () => source.disconnect();
  source.start(0);
}

/** Browser names other iOS browsers add to Safari's user agent (Edge, Firefox, Chrome, Opera). */
const IOS_THIRD_PARTY_BROWSER = /EdgiOS|FxiOS|CriOS|OPiOS|OPT\//;

/**
 * True for Edge, Firefox, Chrome and Opera on iPhone and iPad. They embed WebKit, where
 * `navigator.audioSession` does not lift the silent switch: Web Audio stays muted in silent
 * mode. Safari and every other platform get false and keep their usual unlock.
 */
export function isIosThirdPartyBrowser(
  nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> | undefined =
    typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  if (!nav) return false;
  const ios =
    /iPad|iPhone|iPod/.test(nav.userAgent) ||
    // iPadOS reports itself as a Mac.
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  return ios && IOS_THIRD_PARTY_BROWSER.test(nav.userAgent);
}

/** A short silent WAV (8 kHz, 8-bit mono, unsigned: silence is 0x80), as a data URI. */
export function silentWavDataUri(seconds = 0.25): string {
  const sampleRate = 8000;
  const samples = Math.round(sampleRate * seconds);
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(0x80, 44);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * A looping silent `<audio>` element. While a media element plays, iOS puts the whole page in
 * media playback, which ignores the silent switch, so Web Audio is heard too.
 * Must start inside the gesture handler. A refusal is ignored: playback then behaves as before.
 */
export class SilentAudioKeepAlive {
  private element: HTMLAudioElement | null = null;

  start() {
    if (typeof Audio === 'undefined') return;
    try {
      if (!this.element) {
        const element = new Audio();
        element.loop = true;
        element.setAttribute('playsinline', '');
        element.preload = 'auto';
        element.src = silentWavDataUri();
        this.element = element;
      }
      if (this.element.paused) void this.element.play()?.catch(() => {});
    } catch {
      // Best effort.
    }
  }

  stop() {
    const element = this.element;
    this.element = null;
    if (!element) return;
    try {
      element.pause();
      element.removeAttribute('src');
      element.load();
    } catch {
      // Ignore.
    }
  }
}
