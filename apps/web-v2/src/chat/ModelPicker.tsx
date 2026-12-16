import type { AiProviderSettings } from '@dnd/shared';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dialog } from '../components/Dialog';
import { matches } from '../components/Page';
import { Icon, SearchField } from '../components/ui';
import { useI18n } from '../i18n';
import { ProviderIcon } from './ProviderIcon';

interface Choice {
  provider: string;
  model: string;
}

export function ModelPicker({ providers, selected, onSelect, onClear, onClose }: {
  providers: AiProviderSettings[];
  selected?: Choice;
  onSelect: (choice: Choice) => void;
  onClear?: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  // The list filters only once the typing pauses, not on every keystroke.
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const filtered = providers.flatMap((p) =>
    p.models.filter((m) => matches(`${p.name} ${m.name} ${m.id}`, debounced)).map((m) => ({ p, m })),
  );
  const row = 'flex w-full items-center justify-between gap-3 rounded-[8px] p-3 text-left hover:bg-raised';
  return (
    <Dialog fixedHeight title={t(onClear ? 'ai.defaultModel' : 'chat.model')} onClose={onClose}>
      <div className="flex h-full flex-col gap-3">
        <SearchField label={t('chat.searchModels')} value={search} onChange={setSearch} />
        <div className="scroll-quiet min-h-0 overflow-y-auto">
          {onClear && !search.trim() && (
            <button type="button" className={row} aria-pressed={!selected} onClick={onClear}>
              <span className="text-[14px]">{t('ai.noDefaultModel')}</span>
              {!selected && <Icon icon={Check} className="size-4" />}
            </button>
          )}
          {filtered.map(({ p, m }) => {
            const active = selected?.provider === p.provider && selected.model === m.id;
            return (
              <button
                type="button"
                key={`${p.provider}:${m.id}`}
                className={row}
                aria-pressed={active}
                onClick={() => onSelect({ provider: p.provider, model: m.id })}
              >
                <span className="flex w-10 shrink-0 items-center">
                  <ProviderIcon id={m.id} name={m.name} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[14px]">{m.name}</span>
                  <span className="truncate text-[13px] text-ink-2">{p.name}</span>
                </span>
                {active && <Icon icon={Check} className="size-4" />}
              </button>
            );
          })}
          {!filtered.length && <p>{t('common.noMatch', { query: debounced })}</p>}
        </div>
      </div>
    </Dialog>
  );
}
