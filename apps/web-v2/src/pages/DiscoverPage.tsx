import { AudioLines, Check, FlaskConical, FolderOpen, Globe, Puzzle, Scale, TriangleAlert } from 'lucide-react';
import { useDownloaders } from '../api/downloaders';
import { BrowseRow, describeSource, licenseTierOf, Pill, sourcePath } from '../components/Discover';
import { Page, PUBLIC_SOURCE_PATH } from '../components/Page';
import { ErrorNote, Spinner } from '../components/ui';
import { licenseText } from '../editors/LicenseField';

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
        {plugins.map((plugin) => {
          const tier = licenseTierOf(plugin.trackLicenses);
          return (
            <BrowseRow
              key={plugin.id}
              name={plugin.name}
              description={describeSource(plugin, locale)}
              icon={plugin.icon ?? undefined}
              illustration={plugin.illustration}
              fallback={plugin.kind === 'local' ? FolderOpen : AudioLines}
              to={sourcePath(plugin.id)}
              tags={
                <>
                  <Pill icon={plugin.kind === 'local' ? FolderOpen : Puzzle}>
                    {t(plugin.kind === 'local' ? 'discover.kind.local' : 'discover.kind.plugin')}
                  </Pill>
                  {plugin.kind !== 'local' &&
                    (plugin.ready ? (
                      <Pill icon={Check}>{t('discover.ready')}</Pill>
                    ) : (
                      <Pill icon={TriangleAlert}>{t('discover.needsSetup')}</Pill>
                    ))}
                  {plugin.kind !== 'local' && (
                    <Pill icon={FlaskConical}>{t('discover.kind.experimental')}</Pill>
                  )}
                  {tier && (
                    <Pill icon={Scale}>
                      {'tier' in tier
                        ? t(`discover.licenseTier.${tier.tier}`)
                        : licenseText(tier.license, t)}
                    </Pill>
                  )}
                </>
              }
            />
          );
        })}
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
