import { AudioLines, FolderOpen, Globe } from 'lucide-react';
import { useDownloaders } from '../api/downloaders';
import { BrowseRow, describeSource, sourcePath } from '../components/Discover';
import { Page, PUBLIC_SOURCE_PATH } from '../components/Page';
import { ErrorNote, Spinner } from '../components/ui';
import { useI18n } from '../i18n';

/**
 * Discover: where new sounds come from. First the sources, one row each: what everybody shares
 * on this server, then every source this server connects to. Each row goes into its source,
 * whose own page holds its list.
 */
export function DiscoverPage() {
  const { t, locale, errorText } = useI18n();
  const downloaders = useDownloaders();
  const plugins = downloaders.data?.downloaders ?? [];

  return (
    <Page title={t('discover.title')} description={t('discover.description')}>
      <ul
        aria-label={t('discover.sources')}
        className="flex max-w-[1040px] flex-col overflow-hidden rounded-[16px] border border-line bg-card"
      >
        <BrowseRow
          name={t('discover.public.title')}
          description={t('discover.public.description')}
          fallback={Globe}
          to={PUBLIC_SOURCE_PATH}
        />
        {plugins.map((plugin) => (
          <BrowseRow
            key={plugin.id}
            name={plugin.name}
            description={describeSource(plugin, locale)}
            icon={plugin.icon ?? undefined}
            illustration={plugin.illustration}
            fallback={plugin.kind === 'local' ? FolderOpen : AudioLines}
            to={sourcePath(plugin.id)}
          />
        ))}
      </ul>
      {downloaders.isLoading && <Spinner label={t('discover.loading')} />}
      {downloaders.error ? (
        <ErrorNote>
          {t('discover.sourcesFailed')}: {errorText(downloaders.error)}
        </ErrorNote>
      ) : null}
    </Page>
  );
}
