import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Package } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { Dialog } from './Dialog';
import { LicenseGlyphs, licenseMark } from './licenseMarks';
import { Button, cx, Icon, Spinner } from './ui';

/** One icon set as `scripts/build-icon-libraries.mjs` writes it into `/icons/index.json`. */
interface IconLibrary {
  id: string;
  label: string;
  /** The licence, then who holds it: `CC-BY 4.0 — Twitter and contributors`. */
  licence: string;
  version: string;
  count: number;
  /** Up to three icons the set is shown by in the credits, as SVG markup. */
  sample: string[];
}

/** One third-party library, as `vite.config.ts` reads it into `VITE_LIBRARIES`. */
interface Library {
  /** Names the logo under `/libraries`, when the app ships one. */
  id: string;
  name: string;
  version: string;
  licence: string;
  home: string;
}
const LIBRARIES = JSON.parse(
  (import.meta.env.VITE_LIBRARIES as string | undefined) ?? '[]',
) as Library[];

/**
 * The logos the app ships in `/libraries`, by id. The rest show the plain package glyph.
 * `tinted` ones are single-colour marks with no colour of their own: they are drawn in the
 * text colour instead, so a black or white logo never disappears on the card.
 */
const LOGOS: Record<string, 'colour' | 'tinted'> = {
  react: 'colour',
  'react-router': 'colour',
  fastify: 'tinted',
  tanstack: 'tinted',
  tailwind: 'colour',
  vite: 'colour',
  vitest: 'colour',
  'drizzle-orm': 'colour',
  zod: 'colour',
  sharp: 'colour',
  marked: 'colour',
  playwright: 'colour',
  'better-sqlite3': 'colour',
  tiptap: 'tinted',
  ioredis: 'colour',
  'react-toastify': 'colour',
};

/** A shipped brand logo, in its own colours, or tinted like the text when it has none. */
function LibraryLogo({ id, name }: { id: string; name: string }) {
  if (LOGOS[id] === 'tinted') {
    const url = `url(/libraries/${id}.svg)`;
    return (
      <span
        aria-hidden
        className="block size-6 bg-ink"
        style={{
          maskImage: url,
          WebkitMaskImage: url,
          maskSize: 'contain',
          WebkitMaskSize: 'contain',
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          maskPosition: 'center',
          WebkitMaskPosition: 'center',
        }}
      />
    );
  }
  return (
    <img
      src={`/libraries/${id}.svg`}
      alt=""
      aria-hidden
      draggable={false}
      className="size-6 object-contain"
      title={name}
    />
  );
}

/**
 * Where each icon set comes from. Its licence is shown as plain text: the sets are credited
 * by name, without linking each one's terms.
 */
const ICON_LINKS: Record<string, string> = {
  tabler: 'https://tabler.io/icons',
  lucide: 'https://lucide.dev',
  healthicons: 'https://healthicons.org',
  material: 'https://fonts.google.com/icons',
  twemoji: 'https://github.com/discord/twemoji',
};

/** The typefaces bundled with the app, all under the SIL Open Font License. */
const FONTS = [
  {
    id: 'instrument-sans',
    label: 'Instrument Sans',
    family: 'var(--font-sans)',
    licence: 'OFL-1.1',
    home: 'https://github.com/Instrument/instrument-sans',
  },
  {
    id: 'geist-mono',
    label: 'Geist Mono',
    family: 'var(--font-mono)',
    licence: 'OFL-1.1',
    home: 'https://github.com/vercel/geist-font',
  },
  {
    id: 'cinzel',
    label: 'Cinzel',
    family: 'var(--font-display)',
    licence: 'OFL-1.1',
    home: 'https://github.com/NDISCOVER/Cinzel',
  },
];

const LINK =
  'inline-flex items-center gap-1 underline underline-offset-4 transition-colors duration-150 hover:text-ink';

function Out({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${LINK} ${className ?? ''}`}
    >
      {children}
    </a>
  );
}

/** The mini rectangle every credit is shown by, on the left of its card. Only icon sets
 *  take the larger tile; the rest keep the small one. */
function Preview({ children, large = false }: { children: ReactNode; large?: boolean }) {
  return (
    <span
      className={cx(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-line bg-page',
        large ? 'h-14 w-24 gap-2' : 'h-11 w-14 gap-1',
      )}
    >
      {children}
    </span>
  );
}

/** The mark(s) a licence is shown by, for a card that is about the marks themselves. */
function markGlyphs(value: string) {
  const mark = licenseMark(value);
  return 'marks' in mark ? <LicenseGlyphs marks={mark.marks} className="size-5" /> : null;
}

/**
 * One credited work: how it looks, its name and source, its licence, and any extra note.
 * The count of an icon set sits under its licence.
 */
function CreditCard({
  label,
  home,
  licence,
  stat,
  preview,
  children,
}: {
  label: string;
  home?: string;
  licence: string;
  stat?: string;
  preview?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 border-t border-line bg-deep px-4 py-3 first:border-t-0">
      {preview}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {home ? (
          <Out href={home} className="w-fit text-[15px] leading-6 font-medium text-ink">
            {label}
            <ExternalLink size={14} strokeWidth={1.5} aria-hidden />
          </Out>
        ) : (
          <span className="text-[15px] leading-6 font-medium">{label}</span>
        )}
        <span className="text-[13px] leading-5 text-ink-2">{licence}</span>
        {stat && <span className="text-[12px] leading-4 text-ink-3 tabular-nums">{stat}</span>}
        {children}
      </div>
    </li>
  );
}

/** One group of credited works: rounded as a whole, its rows separated by hairlines. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[13px] leading-5 text-ink-2">{title}</h3>
      <ul className="flex flex-col overflow-hidden rounded-[14px] border border-line">{children}</ul>
    </section>
  );
}

/** A row of a group that is not a credited work: a loading block or a load error. */
function NoteRow({ children }: { children: ReactNode }) {
  return <li className="border-t border-line bg-deep px-4 py-3 first:border-t-0">{children}</li>;
}

/** The open source icon sets, typefaces and libraries the app is built on, each with its licence. */
export function CreditsDialog({ onClose }: { onClose: () => void }) {
  const { t, tn } = useI18n();
  const libraries = useQuery({
    // The icon picker reads the same file under the same key: one fetch for both.
    queryKey: ['icons', 'index'],
    queryFn: async () => {
      const res = await fetch('/icons/index.json');
      if (!res.ok) throw new Error(`/icons/index.json: ${res.status}`);
      return (await res.json()) as IconLibrary[];
    },
    staleTime: Infinity,
  });

  return (
    <Dialog
      title={t('credits.title')}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose} className="ml-auto">
          {t('common.close')}
        </Button>
      }
    >
      <p className="text-[14px] leading-5 text-ink-2">{t('credits.intro')}</p>

      {libraries.isLoading ? (
        <Section title={t('credits.icons')}>
          <NoteRow>
            <Spinner label={t('common.loading')} />
          </NoteRow>
        </Section>
      ) : libraries.isError || !libraries.data ? (
        <Section title={t('credits.icons')}>
          <NoteRow>
            <p className="text-[14px] leading-5 text-danger">{t('common.loadFailed')}</p>
          </NoteRow>
        </Section>
      ) : (
        <Section title={t('credits.icons')}>
          {libraries.data.map((library) => (
            <CreditCard
              key={library.id}
              label={library.label}
              home={ICON_LINKS[library.id]}
              licence={library.licence}
              stat={tn('credits.count', library.count)}
              preview={
                <Preview large>
                  {(library.sample ?? []).slice(0, 3).map((markup, index) => (
                    <span
                      key={index}
                      className="svg-fill block size-5 text-ink-2"
                      aria-hidden
                      dangerouslySetInnerHTML={{ __html: markup }}
                    />
                  ))}
                </Preview>
              }
            >
              {library.id === 'twemoji' && (
                <span className="text-[12px] leading-4 text-ink-3">
                  {t('credits.emojiNames')} <Out href="https://emojibase.dev">emojibase-data</Out>{' '}
                  (MIT)
                </span>
              )}
            </CreditCard>
          ))}
        </Section>
      )}

      <Section title={t('credits.fonts')}>
        {FONTS.map((font) => (
          <CreditCard
            key={font.id}
            label={font.label}
            home={font.home}
            licence={font.licence}
            preview={
              <Preview>
                <span
                  className="text-[18px] leading-none text-ink"
                  style={{ fontFamily: font.family }}
                >
                  Abc
                </span>
              </Preview>
            }
          />
        ))}
      </Section>

      {/* The logos that stand for a licence: used nominatively, not assets under a content
          licence — the CC marks are Creative Commons' trademarks, the Pixabay logo is the
          public-domain file from Wikimedia Commons. */}
      <Section title={t('credits.marks')}>
        <CreditCard
          label="Creative Commons"
          home="https://creativecommons.org/presskit/"
          stat={t('credits.marks.pressKit')}
          licence={t('credits.marks.cc')}
          preview={<Preview>{markGlyphs('CC BY 4.0')}</Preview>}
        />
        <CreditCard
          label="Pixabay"
          home="https://pixabay.com/"
          stat={t('credits.marks.logo')}
          licence={t('credits.marks.pixabay')}
          preview={<Preview>{markGlyphs('Pixabay Content License')}</Preview>}
        />
      </Section>

      <Section title={t('credits.libraries')}>
        {LIBRARIES.map((library) => (
          <CreditCard
            key={library.name}
            label={library.name}
            home={library.home || undefined}
            licence={library.licence}
            preview={
              <Preview>
                {LOGOS[library.id] ? (
                  <LibraryLogo id={library.id} name={library.name} />
                ) : library.id === 'js-tiktoken' ? (
                  <span className="text-[20px] leading-none" aria-hidden>
                    ⏳
                  </span>
                ) : (
                  <Icon icon={Package} className="size-5 text-ink-3" />
                )}
              </Preview>
            }
          >
            {library.id === 'sharp' && (
              <span className="text-[12px] leading-4 text-ink-3">
                {t('credits.libvips')}{' '}
                <Out href="https://libvips.github.io/libvips/">libvips</Out> (LGPL-2.1)
              </span>
            )}
            {library.id === 'playwright' && (
              <span className="text-[12px] leading-4 text-ink-3">
                {t('credits.bringBrowser')}{' '}
                <Out href="https://github.com/chromedp/docker-headless-shell">
                  chromedp/headless-shell
                </Out>{' '}
                {t('credits.or')}{' '}
                <Out href="https://github.com/browserless/browserless">browserless/chrome</Out>
              </span>
            )}
            {library.id === 'ioredis' && (
              <span className="text-[12px] leading-4 text-ink-3">
                {t('credits.bringCache')} <Out href="https://redis.io">Redis</Out>,{' '}
                <Out href="https://valkey.io">Valkey</Out>,{' '}
                <Out href="https://github.com/apache/kvrocks">Apache Kvrocks</Out>{' '}
                {t('credits.or')} <Out href="https://github.com/microsoft/garnet">Garnet</Out>
              </span>
            )}
          </CreditCard>
        ))}
      </Section>

      <Section title={t('credits.skills')}>
        <CreditCard
          label="unslop"
          home="https://github.com/heydamir/unslop"
          licence="CC BY 4.0 — Damir Sokolovsky"
          preview={
            <Preview>
              <Icon icon={Package} className="size-5 text-ink-3" />
            </Preview>
          }
        />
      </Section>
    </Dialog>
  );
}
