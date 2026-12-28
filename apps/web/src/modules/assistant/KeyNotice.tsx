import { IconKey } from '@tabler/icons-react';
import { buttonVariants, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { DetourLink } from '~/modules/navigation/returnTrip';
import { useManagedAi } from './providers';

/** What to do when no AI provider is connected. */
export const KeyNotice = () => {
  const { t } = useTranslation('assistant');
  const canManage = useCan()('assistant.manage');
  const erxesAiOnly = useManagedAi();

  return (
    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/50 p-3 text-left text-sm">
      <IconKey aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex flex-col gap-2">
        {erxesAiOnly ? (
          <p>{t('erxes-ai-unavailable', 'Erxes AI is not available right now')}</p>
        ) : canManage ? (
          <>
            <p>
              {t(
                'no-provider',
                'Connect an AI provider in Integrations to start. Everyone in the workspace uses it.',
              )}
            </p>
            <DetourLink
              to={paths.settings.aiIntegrations}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'self-start')}
            >
              {t('connect-provider', 'Connect an AI provider')}
            </DetourLink>
          </>
        ) : (
          <p>{t('no-provider-ask', 'Ask an admin to connect an AI provider in Integrations.')}</p>
        )}
      </div>
    </div>
  );
};
