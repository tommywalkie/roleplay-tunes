import type { Downloader, SourcePageInfo } from '@dnd/shared';
import { Music } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useDownloaderPage, useDownloaderPageSearch } from '../api/downloaders';
import {
  BrowseRow,
  itemsOf,
  Listing,
  ListingPager,
  pagePath,
  sourcePath,
  useListing,
  useSource,
  useTrackRows,
} from '../components/Discover';
import { FALLBACK_ICONS } from '../components/kinds';
import { pageSizeOf, useListView } from '../components/ListView';
import { PAGE_SIZE, Page, QueryGate } from '../components/Page';
import { Button, EmptyState, SearchField } from '../components/ui';
import { useI18n } from '../i18n';


/** The source named in the address, or the page that says it is missing. */
function WithSource({ children }: { children: (source: Downloader) => ReactNode }) {
  const { t } = useI18n();
  const { id } = useParams();
  const found = useSource(id);
  if (found.source) return <>{children(found.source)}</>;
  return (
    <Page title={t('discover.title')} parent={{ label: t('discover.title'), to: '/discover' }}>
      <QueryGate loading={found.isLoading} error={found.error} onRetry={() => void found.refetch()}>
        <EmptyState icon={FALLBACK_ICONS.sound} title={t('discover.sourceMissing')} />
      </QueryGate>
    </Page>
  );
}

/** A page's name or description in the app's language, falling back to English, then its id. */
const localized = (text: Record<string, string> | undefined, locale: string, fallback: string) =>
  text?.[locale] ?? text?.en ?? fallback;

/**
 * A listing's remembered page (sessionStorage, `listing-page:<key>`) is kept only while the
 * reader stays within this source: leaving it for Discover, the library or anywhere else
 * forgets them, so the next visit starts at the top.
 */
function useForgetListingPagesOnLeave(sourceId: string) {
  useEffect(
    () => () => {
      if (window.location.pathname.startsWith(`/discover/sources/${sourceId}`)) return;
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('listing-page:') && key.includes(`:${sourceId}`)) {
          sessionStorage.removeItem(key);
        }
      }
    },
    [sourceId],
  );
}

/**
 * One source of Discover: its pages, one row each. Each goes into its own page under the
 * source, which holds only its list.
 */
export function SourcePage() {
  const { t, locale } = useI18n();
  useForgetListingPagesOnLeave(useParams().id ?? '');
  return (
    <WithSource>
      {(source) => {
        const guide = localized(source.guide, locale, '');
        return (
          <Page
            title={source.name}
            description={guide || undefined}
            parent={{ label: t('discover.title'), to: '/discover' }}
          >
            {source.pages.length === 0 ? (
              <EmptyState icon={FALLBACK_ICONS.sound} title={t('discover.noFeatures')} />
            ) : (
              <ul
                aria-label={t('discover.features')}
                className="flex max-w-[1040px] flex-col overflow-hidden rounded-[16px] border border-line bg-card"
              >
                {source.pages.map((page) => (
                  <BrowseRow
                    key={page.id}
                    name={localized(page.name, locale, page.id)}
                    description={localized(page.description, locale, '')}
                    illustration={page.illustration}
                    fallback={Music}
                    to={pagePath(source.id, page.id)}
                  />
                ))}
              </ul>
            )}
          </Page>
        );
      }}
    </WithSource>
  );
}

/** One page of a source, from the address: what the page lists, and a search within it. */
export function SourcePageBrowse() {
  const { t } = useI18n();
  const { page } = useParams();
  useForgetListingPagesOnLeave(useParams().id ?? '');
  return (
    <WithSource>
      {(source) => {
        const found = source.pages.find((entry) => entry.id === page);
        if (!source.functions.includes('listPage') || !found) {
          return (
            <Page title={source.name} parent={{ label: t('discover.title'), to: '/discover' }}>
              <EmptyState icon={FALLBACK_ICONS.sound} title={t('discover.featureMissing')} />
            </Page>
          );
        }
        return <PageBrowse key={`${source.id}:${found.id}`} source={source} page={found} />;
      }}
    </WithSource>
  );
}

/** A page of a source: its listing, or the search within it once there are words in the address. */
function PageBrowse({ source, page }: { source: Downloader; page: SourcePageInfo }) {
  const { t, locale } = useI18n();
  const view = useListView('discover');
  const [params, setParams] = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  const [text, setText] = useState(query);
  const name = localized(page.name, locale, page.id);
  const pageDescription = localized(page.description, locale, '');
  const listed = useDownloaderPage(source.id, page.id, query === '');
  const searched = useDownloaderPageSearch(source.id, page.id, query);
  const data = query === '' ? listed : searched;
  const items = itemsOf(data);
  // In auto, the page fits the screen but never exceeds what a full cursor holds: a first
  // cursor with a nextCursor is a full page, so its count is the per-cursor max (a source page
  // of 14 shows whole, as 14). A last cursor may be partial, so it caps nothing.
  const first = data.data?.pages[0];
  const perCursor = data.hasNextPage ? (first?.items.length ?? 0) : 0;
  const autoCap = perCursor > 0 ? Math.min(PAGE_SIZE, perCursor) : PAGE_SIZE;
  const choice = view.pageSize;
  const listing = useListing(
    items,
    `page:${source.id}:${page.id}:${query}`,
    data,
    choice === 'auto' ? 'auto' : pageSizeOf(choice, PAGE_SIZE, items.length),
    autoCap,
  );
  const rows = useTrackRows(source, name);
  const submit = (next: string) => setParams(next ? { q: next } : {}, { replace: true });
  return (
    <Page
      title={name}
      parent={{ label: source.name, to: sourcePath(source.id) }}
      bar={<ListingPager listing={listing} />}
    >
      <div className="flex max-w-[1040px] flex-col gap-5 pb-16 lg:pb-0">
        {pageDescription && (
          <p className="text-[14px] leading-5 text-ink-2">{pageDescription}</p>
        )}
        {source.functions.includes('searchPage') && (
          <form
            className="sticky top-0 z-10 flex min-w-0 items-center gap-2 py-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit(text.trim());
            }}
          >
            <SearchField
              value={text}
              onChange={(next) => {
                setText(next);
                if (!next.trim()) submit('');
              }}
              label={t('discover.searchPlaceholder')}
              className="min-w-0 flex-1 md:max-w-[420px]"
            />
            <Button type="submit" variant="primary" disabled={!text.trim()}>
              {t('discover.search')}
            </Button>
          </form>
        )}
        <Listing listing={listing} renderItem={(item) => rows.row(item)} />
      </div>
      {rows.dialog}
    </Page>
  );
}
