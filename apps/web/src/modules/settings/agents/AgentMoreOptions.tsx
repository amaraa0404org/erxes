import type { AgentSettings } from '@erxes/core-contract';
import { Collapsible } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ProviderLogo } from '~/modules/assistant/ProviderLogo';
import { useOffered } from '~/modules/assistant/providers';
import { usePlan } from '~/modules/plan/usePlan';
import { AgentOptions } from './AgentFields';

const useOptionsSummary = (draft: AgentSettings, aiLocked: boolean | undefined) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const offered = useOffered();

  const { provider, model } = draft;
  const own = !aiLocked && provider && model && offered(provider) ? { provider, model } : null;

  const modelSummary = aiLocked
    ? null
    : (own?.model ?? t('summary-default-model', 'Default model'));

  const text = [
    modelSummary,
    draft.memory ? t('summary-memory-on', 'Memory on') : t('summary-memory-off', 'Memory off'),
    draft.web ? t('summary-web-on', 'Web on') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return { own, text };
};

/** Model, the web, memory and its monthly limit: right as they are for most, so folded. */
export const AgentMoreOptions = ({
  draft,
  used,
  onChange,
}: {
  draft: AgentSettings;
  used: number;
  onChange: (draft: AgentSettings) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const plan = usePlan();
  const { own, text } = useOptionsSummary(draft, plan.data?.aiLocked);

  return (
    <div className="rounded-lg border bg-background">
      <Collapsible>
        <Collapsible.Trigger className="w-full">
          <span className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
            <span className="flex shrink-0 items-center gap-2 font-medium">
              <span className="text-muted-foreground">
                <Collapsible.TriggerIcon className="size-3.5" />
              </span>
              {t('more-options', 'More options')}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              {own && <ProviderLogo {...own} />}
              <span className="truncate">{text}</span>
            </span>
          </span>
        </Collapsible.Trigger>
        <Collapsible.Panel>
          <div className="border-t px-1">
            <AgentOptions draft={draft} used={used} onChange={onChange} />
          </div>
        </Collapsible.Panel>
      </Collapsible>
    </div>
  );
};
