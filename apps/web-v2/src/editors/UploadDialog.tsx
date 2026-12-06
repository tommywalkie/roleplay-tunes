import type { Me } from '@dnd/shared';
import { Check, CircleAlert, FileAudio, LoaderCircle, Pencil, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useMixes, useScenes, useSounds, useUploadSound } from '../api/hooks';
import { Dialog } from '../components/Dialog';
import { Thumb } from '../components/Illustration';
import { FALLBACK_ICONS } from '../components/kinds';
import { Button, cx, Icon, IconButton } from '../components/ui';
import { useI18n } from '../i18n';
import { SoundEditor } from './SoundEditor';

interface Row {
  key: number;
  name: string;
  state: 'waiting' | 'uploading' | 'done' | 'error';
  error?: string;
  /** The sound it became, once uploaded. */
  soundId?: string;
}

/**
 * Sends audio files one after the other and reports on each, so one refusal stops nothing.
 * Each uploaded sound can be edited right away: its editor opens over the summary, and closing
 * it comes back here.
 */
export function UploadDialog({
  me,
  sceneIds,
  onClose,
}: {
  me: Me;
  /** Scenes the new sounds join right away, when uploading from a scene's page. */
  sceneIds?: string[];
  onClose: () => void;
}) {
  const { t, bytes, errorText } = useI18n();
  const upload = useUploadSound();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const nextKey = useRef(0);
  const sounds = useSounds();
  const scenes = useScenes();
  const mixes = useMixes();
  const [editingId, setEditingId] = useState<string | null>(null);
  const soundOf = (id?: string) => (id ? sounds.data?.find((s) => s.id === id) : undefined);
  const editing = soundOf(editingId ?? undefined);

  const send = async (files: File[]) => {
    if (files.length === 0) return;
    const batch = files.map((file) => ({ file, key: nextKey.current++ }));
    setRows((list) => [
      ...list,
      ...batch.map(({ file, key }): Row => ({ key, name: file.name, state: 'waiting' })),
    ]);
    const set = (key: number, change: Partial<Row>) =>
      setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));
    setBusy(true);
    for (const { file, key } of batch) {
      set(key, { state: 'uploading' });
      try {
        const sound = await upload.mutateAsync({ file, sceneIds });
        set(key, { state: 'done', soundId: sound.id });
      } catch (e) {
        set(key, { state: 'error', error: errorText(e) });
      }
    }
    setBusy(false);
  };

  const done = rows.filter((r) => r.state === 'done').length;

  const row = (r: Row) => {
    // Its current name: an edit made from here shows on the summary.
    const sound = soundOf(r.soundId);
    // What the file's tags gave it: shown as soon as the sound exists.
    const details = sound && [sound.artists, sound.album, sound.year].filter(Boolean).join(' · ');
    return (
      <li key={r.key} className="flex min-h-12 items-center gap-3 px-3 py-2">
        <Thumb
          value={sound?.illustration ?? { type: 'none' }}
          fallback={sound ? FALLBACK_ICONS.sound : FileAudio}
          size="size-10"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14px] leading-5">{sound?.name ?? r.name}</span>
          {details && <span className="truncate text-[13px] leading-5 text-ink-2">{details}</span>}
          {r.error && <span className="text-[13px] leading-5 text-danger">{r.error}</span>}
        </div>
        <span
          className={cx(
            'flex shrink-0 items-center gap-2 text-[13px] leading-5',
            r.state === 'error' ? 'text-danger' : 'text-ink-3',
          )}
        >
          {r.state === 'uploading' && <Icon icon={LoaderCircle} className="animate-spin" />}
          {r.state === 'done' && <Icon icon={Check} className="text-ok" />}
          {r.state === 'error' && <Icon icon={CircleAlert} />}
          {r.state === 'waiting' && t('upload.waiting')}
          {r.state === 'uploading' && t('upload.uploading')}
          {r.state === 'done' && t('upload.done')}
        </span>
        {sound && (
          <IconButton
            icon={Pencil}
            label={t('upload.edit', { name: sound.name })}
            onClick={() => setEditingId(sound.id)}
            className="-my-1.5 shrink-0"
          />
        )}
      </li>
    );
  };

  return (
    <>
      <Dialog
        title={t('upload.title')}
        onClose={onClose}
        footer={
          <>
            <span className="text-[13px] leading-5 text-ink-3 tabular-nums" aria-live="polite">
              {rows.length > 0 && t('upload.summary', { done, total: rows.length })}
            </span>
            <Button variant="primary" onClick={onClose} disabled={busy} className="ml-auto">
              {t('common.close')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-start gap-3">
          <Button icon={Upload} busy={busy} onClick={() => input.current?.click()}>
            {t('upload.pick')}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            accept="audio/*,.mp3,.m4a,.aac,.ogg,.oga,.wav,.flac,.webm"
            className="sr-only"
            tabIndex={-1}
            aria-label={t('upload.pick')}
            onChange={(e) => {
              void send([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <p className="text-[13px] leading-5 text-ink-3">
            {t('upload.formats', {
              size: bytes(me.limits.audioFileBytes),
              minutes: Math.floor(me.limits.audioDurationSec / 60),
            })}
          </p>
          <p className="text-[13px] leading-5 text-ink-3">{t('upload.libraryHint')}</p>
        </div>

        {rows.length > 0 && (
          <ul className="flex flex-col gap-0.5 rounded-[12px] border border-line bg-deep p-1">
            {rows.map(row)}
          </ul>
        )}
      </Dialog>

      {editing && (
        <SoundEditor
          key={editing.id}
          sound={editing}
          scenes={scenes.data ?? []}
          mixes={mixes.data}
          me={me}
          onClose={() => setEditingId(null)}
        />
      )}
    </>
  );
}
