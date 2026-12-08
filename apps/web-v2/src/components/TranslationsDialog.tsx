import {
  KEY_DESCRIPTIONS,
  LANGUAGE_MANIFESTS,
  SUPPORTED_LOCALES,
  type AppLocale,
  type LanguageManifest,
} from '../i18n/manifests';

import { Bot, ChevronDown, ChevronUp, CircleCheck, Info, Languages, X } from 'lucide-react';

import { useState } from 'react';

import { messageOf, useI18n } from '../i18n';

import { type MessageKey } from '../i18n/translations/en';

import { Dialog } from './Dialog';

import { Popover } from './Popover';

import { Button, cx, Icon } from './ui';

/** One language's progress bar, split by translation kind: reviewed, machine, missing. */
function Progress({ manifest }: { manifest: LanguageManifest }) {
  const entries = Object.values(manifest.keys);
  const total = entries.length;
  const human = entries.filter((k) => k.ok && !k.ai).length;
  const ai = entries.filter((k) => k.ok && k.ai).length;
  const ok = human + ai;
  const pct = total === 0 ? 0 : Math.round((ok / total) * 100);
  return (
    <div
      className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-line"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={manifest.name}
    >
      {total > 0 && human > 0 && (
        <div className="h-full rounded-full bg-ok" style={{ width: `${(human / total) * 100}%` }} />
      )}
      {total > 0 && ai > 0 && (
        <div className="h-full rounded-full bg-lamp" style={{ width: `${(ai / total) * 100}%` }} />
      )}
    </div>
  );
}

/** The counts per translation kind: reviewed by a person, machine-translated, missing. */
function Stats({ manifest }: { manifest: LanguageManifest }) {
  const entries = Object.values(manifest.keys);
  const human = entries.filter((k) => k.ok && !k.ai).length;
  const ai = entries.filter((k) => k.ok && k.ai).length;
  const missing = entries.length - human - ai;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4">
      <span className="flex items-center gap-1.5 text-ok">
        <Icon icon={CircleCheck} className="size-3.5" aria-hidden />
        {human}
      </span>
      <span className="flex items-center gap-1.5 text-lamp">
        <Icon icon={Bot} className="size-3.5" aria-hidden />
        {ai}
      </span>
      <span className="flex items-center gap-1.5 text-ink-3">
        <Icon icon={X} className="size-3.5" aria-hidden />
        {missing}
      </span>
    </div>
  );
}

/** The per-key breakdown of one language, shown when the language is expanded. */
function KeyList({ manifest }: { manifest: LanguageManifest }) {
  const { t } = useI18n();
  const keys = Object.entries(manifest.keys);
  // The popover shows the string in the language being inspected, English when it has none.
  const locale = (SUPPORTED_LOCALES as readonly string[]).includes(manifest.code)
    ? (manifest.code as AppLocale)
    : 'en';
  return (
    <ul className="max-h-64 flex-col gap-1 overflow-y-auto pr-3 flex">
      {keys.map(([key, status]) => {
        // One colour per translation kind: reviewed green, machine amber, missing neutral.
        const tone = !status.ok ? 'text-ink-3' : status.ai ? 'text-lamp' : 'text-ok';
        const Glyph = !status.ok ? X : status.ai ? Bot : CircleCheck;
        return (
          <li key={key} className="flex items-center gap-2 text-[12px] leading-4">
            <Icon icon={Glyph} className={cx('size-3.5 shrink-0', tone)} aria-hidden />
            <span className="flex min-w-0 flex-1 items-center gap-1">
              <span className="break-all font-mono text-ink-2">{key}</span>
              <Popover
                label={key}
                triggerClassName="size-3.5 text-ink-3 hover:text-ink focus-visible:text-ink"
                note={
                  <span className="flex flex-col">
                    <span className="flex flex-col gap-0.5">
                      <span className="text-[10px] leading-3 text-ink-3">
                        {t('translations.key.englishDescription')}
                      </span>
                      <span className="text-[11px] leading-4 text-ink-2">
                        {KEY_DESCRIPTIONS[key] ?? key}
                      </span>
                    </span>
                    <span className="mt-1.5 break-words border-t border-line pt-1.5 font-mono text-[12px] leading-5 text-ink">
                      {messageOf(locale, key as MessageKey)}
                    </span>
                  </span>
                }
              >
                <Icon icon={Info} className="size-3.5" aria-hidden />
              </Popover>
            </span>
            <span className={cx('shrink-0', tone)}>
              {!status.ok
                ? t('translations.key.missing')
                : status.ai
                  ? t('translations.key.ai')
                  : t('translations.key.translated')}
            </span>
            {status.translatorNotes !== '' && (
              <span className="shrink-0 italic text-ink-3">
                {t('translations.notes')}: {status.translatorNotes}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The translation progress of every known language, straight from the manifests in
 * `@dnd/shared`: the counts of reviewed, machine-translated and missing strings, and the
 * per-key state. Read-only, shown from the profile menu and the sign-in page.
 */
export function TranslationsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);

  return (
    <Dialog
      title={t('translations.title')}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose} className="ml-auto">
          {t('common.close')}
        </Button>
      }
    >
      <p className="flex items-start gap-2 text-[13px] leading-5 text-ink-2">
        <Icon icon={Languages} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
        {t('translations.intro')}
      </p>

      <ul className="flex flex-col gap-3">
        {LANGUAGE_MANIFESTS.map((manifest) => {
          const expanded = open === manifest.code;
          return (
            <li
              key={manifest.code}
              className="flex flex-col gap-2.5 rounded-[12px] border border-line bg-raised/40 p-3.5"
            >
              <div className="flex flex-wrap items-baseline gap-1.5">
                <span className="text-[14px] leading-5 font-medium">{manifest.name}</span>
                <span className="font-mono text-[12px] leading-4 text-ink-3">{manifest.code}</span>
              </div>
              <Progress manifest={manifest} />
              <Stats manifest={manifest} />
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : manifest.code)}
                aria-expanded={expanded}
                className="flex items-center gap-1 self-start text-[12px] leading-4 text-ink-2 underline-offset-4 hover:underline"
              >
                <Icon icon={expanded ? ChevronUp : ChevronDown} className="size-3.5" aria-hidden />
                {expanded ? t('translations.collapse') : t('translations.expand')}
              </button>
              {expanded && <KeyList manifest={manifest} />}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
