import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isIosThirdPartyBrowser,
  SilentAudioKeepAlive,
  silentWavDataUri,
} from '../src/context/unlock';
import { flush, setup } from './helpers';

type Nav = Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>;

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

const NAVS = {
  edgeIphone: {
    userAgent: `${IPHONE} (KHTML, like Gecko) Version/17.0 EdgiOS/120.0.2210.126 Mobile/15E148 Safari/605.1.15`,
    platform: 'iPhone',
    maxTouchPoints: 5,
  },
  firefoxIphone: {
    userAgent: `${IPHONE} (KHTML, like Gecko) FxiOS/121.0 Mobile/15E148 Safari/605.1.15`,
    platform: 'iPhone',
    maxTouchPoints: 5,
  },
  chromeIphone: {
    userAgent: `${IPHONE} (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1`,
    platform: 'iPhone',
    maxTouchPoints: 5,
  },
  operaIphone: {
    userAgent: `${IPHONE} (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 OPT/4.4.0`,
    platform: 'iPhone',
    maxTouchPoints: 5,
  },
  edgeIpados: {
    userAgent: `${MAC} (KHTML, like Gecko) Version/17.0 EdgiOS/120.0.2210.126 Mobile/15E148 Safari/605.1.15`,
    platform: 'MacIntel',
    maxTouchPoints: 5,
  },
  safariIphone: {
    userAgent: `${IPHONE} (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1`,
    platform: 'iPhone',
    maxTouchPoints: 5,
  },
  safariIpados: {
    userAgent: `${MAC} (KHTML, like Gecko) Version/17.2 Safari/605.1.15`,
    platform: 'MacIntel',
    maxTouchPoints: 5,
  },
  chromeAndroid: {
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv81',
    maxTouchPoints: 5,
  },
  chromeWindows: {
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    platform: 'Win32',
    maxTouchPoints: 0,
  },
  edgeWindows: {
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
    platform: 'Win32',
    maxTouchPoints: 0,
  },
  safariMac: {
    userAgent: `${MAC} (KHTML, like Gecko) Version/17.2 Safari/605.1.15`,
    platform: 'MacIntel',
    maxTouchPoints: 0,
  },
  firefoxAndroid: {
    userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:121.0) Gecko/121.0 Firefox/121.0',
    platform: 'Linux aarch64',
    maxTouchPoints: 5,
  },
} satisfies Record<string, Nav>;

/** Minimal HTMLAudioElement stand-in; every instance is recorded in `FakeAudio.instances`. */
class FakeAudio {
  static instances: FakeAudio[] = [];
  static playResult: () => Promise<void> = () => Promise.resolve();

  paused = true;
  loop = false;
  preload = '';
  src = '';
  readonly attributes = new Map<string, string>();
  readonly play = vi.fn(() => {
    this.paused = false;
    return FakeAudio.playResult();
  });
  readonly pause = vi.fn(() => {
    this.paused = true;
  });
  readonly load = vi.fn();

  constructor() {
    FakeAudio.instances.push(this);
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string) {
    this.attributes.delete(name);
    if (name === 'src') this.src = '';
  }
}

function stubAudio() {
  FakeAudio.instances = [];
  FakeAudio.playResult = () => Promise.resolve();
  vi.stubGlobal('Audio', FakeAudio);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isIosThirdPartyBrowser', () => {
  it.each([
    ['Edge on iPhone', NAVS.edgeIphone],
    ['Firefox on iPhone', NAVS.firefoxIphone],
    ['Chrome on iPhone', NAVS.chromeIphone],
    ['Opera on iPhone', NAVS.operaIphone],
    ['Edge on iPadOS', NAVS.edgeIpados],
  ])('is true for %s', (_, nav) => {
    expect(isIosThirdPartyBrowser(nav)).toBe(true);
  });

  it.each([
    ['Safari on iPhone', NAVS.safariIphone],
    ['Safari on iPadOS', NAVS.safariIpados],
    ['Chrome on Android', NAVS.chromeAndroid],
    ['Chrome on Windows', NAVS.chromeWindows],
    ['Edge on Windows', NAVS.edgeWindows],
    ['Safari on macOS', NAVS.safariMac],
    ['Firefox on Android', NAVS.firefoxAndroid],
  ])('is false for %s', (_, nav) => {
    expect(isIosThirdPartyBrowser(nav)).toBe(false);
  });

  it('is false without a navigator', () => {
    expect(isIosThirdPartyBrowser(undefined)).toBe(false);
  });
});

describe('silentWavDataUri', () => {
  it('encodes a valid 8 kHz 8-bit mono PCM WAV of silence', () => {
    const uri = silentWavDataUri();
    const prefix = 'data:audio/wav;base64,';
    expect(uri.startsWith(prefix)).toBe(true);
    const bytes = new Uint8Array(Buffer.from(uri.slice(prefix.length), 'base64'));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ascii = (offset: number, length: number) =>
      String.fromCharCode(...bytes.subarray(offset, offset + length));
    const samples = 8000 * 0.25;

    expect(bytes.length).toBe(44 + samples);
    expect(ascii(0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + samples);
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(8000);
    expect(view.getUint32(28, true)).toBe(8000);
    expect(view.getUint16(32, true)).toBe(1);
    expect(view.getUint16(34, true)).toBe(8);
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples);
    expect(bytes.subarray(44).every((b) => b === 0x80)).toBe(true);
  });

  it('honours a custom duration', () => {
    const uri = silentWavDataUri(1);
    const bytes = Buffer.from(uri.split(',')[1], 'base64');
    expect(bytes.length).toBe(44 + 8000);
    expect(bytes.readUInt32LE(40)).toBe(8000);
  });
});

describe('SilentAudioKeepAlive', () => {
  it('starts a looping inline silent element and plays it once', () => {
    stubAudio();
    const keepAlive = new SilentAudioKeepAlive();
    keepAlive.start();

    expect(FakeAudio.instances).toHaveLength(1);
    const [audio] = FakeAudio.instances;
    expect(audio.loop).toBe(true);
    expect(audio.attributes.has('playsinline')).toBe(true);
    expect(audio.src.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(1);

    keepAlive.start();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('swallows a rejected play() without an unhandled rejection', async () => {
    stubAudio();
    FakeAudio.playResult = () => Promise.reject(new Error('NotAllowedError'));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const keepAlive = new SilentAudioKeepAlive();
      expect(() => keepAlive.start()).not.toThrow();
      await flush();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
      expect(FakeAudio.instances[0].play).toHaveBeenCalledTimes(1);
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('is a no-op when Audio is undefined', () => {
    vi.stubGlobal('Audio', undefined);
    const keepAlive = new SilentAudioKeepAlive();
    expect(() => keepAlive.start()).not.toThrow();
    expect(() => keepAlive.stop()).not.toThrow();
  });

  it('stop() pauses and releases the element', () => {
    stubAudio();
    const keepAlive = new SilentAudioKeepAlive();
    keepAlive.start();
    const [audio] = FakeAudio.instances;
    keepAlive.stop();
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe('');
    expect(audio.load).toHaveBeenCalledTimes(1);
  });
});

describe('engine silent keep-alive', () => {
  it.each([
    ['Safari on iPhone', NAVS.safariIphone],
    ['Chrome on Android', NAVS.chromeAndroid],
    ['Chrome on Windows', NAVS.chromeWindows],
  ])('never creates an Audio element on %s', async (_, nav) => {
    vi.stubGlobal('navigator', nav);
    stubAudio();
    const { engine, ctx } = setup();
    await engine.unlock();
    expect(ctx.state).toBe('running');
    engine.dispose();
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it('plays the silent element on unlock in Edge on iPhone and pauses it on dispose', async () => {
    vi.stubGlobal('navigator', NAVS.edgeIphone);
    stubAudio();
    const { engine, ctx } = setup();
    await engine.unlock();
    expect(ctx.state).toBe('running');
    expect(FakeAudio.instances).toHaveLength(1);
    const [audio] = FakeAudio.instances;
    expect(audio.play).toHaveBeenCalledTimes(1);

    engine.dispose();
    expect(audio.pause).toHaveBeenCalledTimes(1);
  });
});
