import type { Illustration } from '@dnd/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

/** A Discover track being listened to before it is saved. Nothing of it is kept anywhere. */
export interface Preview {
  /** The source and track, as Discover names a row. */
  key: string;
  title: string;
  /** Its cover's address, when the source has one. */
  coverUrl?: string;
  /** Where it comes from: the source's own picture or icon, or none. */
  from: Illustration;
  /** The kind of source, for the icon shown when it has no picture (as Discover lists it). */
  fromKind: 'plugin' | 'local';
  /** `loading` until the sound actually starts: the server paces each source. */
  phase: 'loading' | 'playing';
  muted: boolean;
  volume: number;
}

export interface Previews {
  previews: Preview[];
  /** Paused from the player, with the rest of what plays. */
  paused: boolean;
  /** Plays a track, in place of the one before; the same key again stops it. */
  toggle: (input: {
    key: string;
    url: string;
    title: string;
    coverUrl?: string;
    from: Illustration;
    fromKind: 'plugin' | 'local';
  }) => void;
  setMuted: (key: string, muted: boolean) => void;
  setVolume: (key: string, volume: number) => void;
  remove: (key: string) => void;
  pause: () => void;
  resume: () => void;
  clear: () => void;
}

const idle: Previews = {
  previews: [],
  paused: false,
  toggle: () => {},
  setMuted: () => {},
  setVolume: () => {},
  remove: () => {},
  pause: () => {},
  resume: () => {},
  clear: () => {},
};

const PreviewContext = createContext<Previews>(idle);

/**
 * Discover's previews, kept above the pages so one goes on playing while the user browses and
 * shows in the player. One track plays at a time, through the server. Its loudness follows the
 * player's master volume.
 */
export function PreviewProvider({ masterVolume = 1, children }: { masterVolume?: number; children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [paused, setPaused] = useState(false);

  const stop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    setPreview(null);
  }, []);

  useEffect(() => () => audio.current?.pause(), []);

  // Loudness: the preview's own volume under the master volume, or nothing when muted.
  useEffect(() => {
    if (!audio.current || !preview) return;
    audio.current.volume = preview.muted ? 0 : Math.min(1, Math.max(0, preview.volume * masterVolume));
  }, [preview, masterVolume]);

  const toggle = useCallback<Previews['toggle']>(
    ({ key, url, title, coverUrl, from, fromKind }) => {
      if (preview?.key === key) {
        stop();
        return;
      }
      audio.current?.pause();
      audio.current = null;
      setPaused(false);
      if (typeof Audio === 'undefined') {
        setPreview(null);
        return;
      }
      const next = new Audio(url);
      const only = (update: () => void) => () => {
        if (audio.current === next) update();
      };
      const end = only(() => {
        audio.current = null;
        setPreview(null);
      });
      next.addEventListener('playing', only(() => setPreview((p) => (p ? { ...p, phase: 'playing' } : p))));
      next.addEventListener('ended', end);
      next.addEventListener('error', end);
      next.volume = Math.min(1, masterVolume);
      audio.current = next;
      setPreview({ key, title, coverUrl, from, fromKind, phase: 'loading', muted: false, volume: 1 });
      void next.play().catch(end);
    },
    [preview?.key, stop, masterVolume],
  );

  const value = useMemo<Previews>(
    () => ({
      previews: preview ? [preview] : [],
      paused,
      toggle,
      setMuted: (key, muted) => setPreview((p) => (p?.key === key ? { ...p, muted } : p)),
      setVolume: (key, volume) => setPreview((p) => (p?.key === key ? { ...p, volume } : p)),
      remove: (key) => {
        if (preview?.key === key) stop();
      },
      pause: () => {
        audio.current?.pause();
        setPaused(true);
      },
      resume: () => {
        setPaused(false);
        if (audio.current) void audio.current.play().catch(() => {});
      },
      clear: () => {
        stop();
        setPaused(false);
      },
    }),
    [preview, paused, toggle, stop],
  );

  return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>;
}

export const usePreviews = () => useContext(PreviewContext);
