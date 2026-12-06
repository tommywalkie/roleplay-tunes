import type { Downloader } from '@dnd/shared';
import { Clock, Disc3, Search, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useDownloaderAlbums, useDownloaderLatest, useDownloaderSearch } from '../api/downloaders';
import {
  BrowseRow,
  FEATURE_FUNCTIONS,
  featurePath,
  itemsOf,
  Listing,
  ListingPager,
  SOURCE_FEATURES,
  sourcePath,
  useListing,
  useSource,
  useTrackRows,
  type ListingState,
  type SourceFeature,
} from '../components/Discover';
import { FALLBACK_ICONS } from '../components/kinds';
import { Page, QueryGate } from '../components/Page';
import { Button, EmptyState, SearchField } from '../components/ui';
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n/en';

const FEATURE_ITEMS: Record<
  SourceFeature,
  { label: MessageKey; hint: MessageKey; icon: LucideIcon }
> = {
  latest: { label: 'discover.feature.latest', hint: 'discover.feature.latest.hint', icon: Clock },
  albums: { label: 'discover.feature.albums', hint: 'discover.feature.albums.hint', icon: Disc3 },
  search: { label: 'discover.feature.search', hint: 'discover.feature.search.hint', icon: Search },
};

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

/**
 * One source of Discover: what it offers, one row each (what it added last, its albums, a
 * search), as its plugin exports them. Each goes into its own page, which holds only its list.
 */
export function SourcePage() {
  const { t } = useI18n();
  return (
    <WithSource>
      {(source) => {
        const offered = SOURCE_FEATURES.filter((f) =>
          source.functions.includes(FEATURE_FUNCTIONS[f]),
        );
        return (
          <Page title={source.name} parent={{ label: t('discover.title'), to: '/discover' }}>
            {offered.length === 0 ? (
              <EmptyState icon={FALLBACK_ICONS.sound} title={t('discover.noFeatures')} />
            ) : (
              <ul
                aria-label={t('discover.features')}
                className="flex max-w-[1040px] flex-col overflow-hidden rounded-[16px] border border-line bg-card"
              >
                {offered.map((feature) => (
                  <BrowseRow
                    key={feature}
                    name={t(FEATURE_ITEMS[feature].label)}
                    description={t(FEATURE_ITEMS[feature].hint)}
                    fallback={FEATURE_ITEMS[feature].icon}
                    to={featurePath(source.id, feature)}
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

/** One feature of a source on its own page: its list, and nothing else. */
export function SourceFeaturePage({ feature }: { feature: SourceFeature }) {
  const { t } = useI18n();
  return (
    <WithSource>
      {(source) =>
        source.functions.includes(FEATURE_FUNCTIONS[feature]) ? (
          feature === 'search' ? (
            <SearchFeature key={source.id} source={source} />
          ) : (
            <BrowseFeature key={`${source.id}:${feature}`} source={source} feature={feature} />
          )
        ) : (
          <FeatureFrame source={source} feature={feature}>
            <EmptyState icon={FALLBACK_ICONS.sound} title={t('discover.featureMissing')} />
          </FeatureFrame>
        )
      }
    </WithSource>
  );
}

/** The frame of a feature page: under its source, titled with the feature. */
function FeatureFrame({
  source,
  feature,
  bar,
  children,
}: {
  source: Downloader;
  feature: SourceFeature;
  bar?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Page
      title={t(FEATURE_ITEMS[feature].label)}
      description={t(FEATURE_ITEMS[feature].hint)}
      parent={{ label: source.name, to: sourcePath(source.id) }}
      bar={bar}
    >
      {children}
    </Page>
  );
}

/** What the source lists by itself: what it added last, or its albums. */
function BrowseFeature({ source, feature }: { source: Downloader; feature: 'latest' | 'albums' }) {
  const { t } = useI18n();
  const latest = useDownloaderLatest(source.id, feature === 'latest');
  const albums = useDownloaderAlbums(source.id, feature === 'albums');
  const data = feature === 'latest' ? latest : albums;
  const listing = useListing(itemsOf(data), `${feature}:${source.id}`, data);
  return (
    <FeatureList
      source={source}
      feature={feature}
      listing={listing}
      label={t(FEATURE_ITEMS[feature].label)}
    />
  );
}

/** A search of the source. The words live in the address, so coming back keeps them. */
function SearchFeature({ source }: { source: Downloader }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  const [text, setText] = useState(query);
  const search = useDownloaderSearch(source.id, query);
  const listing = useListing(itemsOf(search), `search:${source.id}:${query}`, search);
  const submit = (next: string) => setParams(next ? { q: next } : {}, { replace: true });
  return (
    <FeatureList
      source={source}
      feature="search"
      listing={listing}
      label={t('discover.feature.search')}
      top={
        <form
          className="flex min-w-0 items-center gap-2"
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
      }
      showList={query !== ''}
    />
  );
}

function FeatureList({
  source,
  feature,
  listing,
  label,
  top,
  showList = true,
}: {
  source: Downloader;
  feature: SourceFeature;
  listing: ListingState;
  /** The page's name, for the back link of an album opened from it. */
  label: string;
  top?: ReactNode;
  showList?: boolean;
}) {
  const rows = useTrackRows(source, label);
  return (
    <FeatureFrame
      source={source}
      feature={feature}
      bar={showList ? <ListingPager listing={listing} /> : undefined}
    >
      <div className="flex max-w-[1040px] flex-col gap-5 pb-16 lg:pb-0">
        {top}
        {showList && <Listing listing={listing} renderItem={(item) => rows.row(item)} />}
      </div>
      {rows.dialog}
    </FeatureFrame>
  );
}
