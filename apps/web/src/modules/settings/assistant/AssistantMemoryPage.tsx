import { ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { MemoryManager } from '../agentMind/MemoryManager';
import { useAssistantMemory, useAssistantSkills } from '../agentMind/mindStores';
import { SkillsManager } from '../agentMind/SkillsManager';

/** What the member's own assistant keeps, for those who may chat with it. */
const OwnMind = ({ children }: { children: ReactNode }) =>
  useCan()('assistant.chat') ? (
    <ScrollArea className="flex-1">
      <div className="mx-auto max-w-4xl p-6">{children}</div>
    </ScrollArea>
  ) : (
    <Navigate to={paths.settings.root} replace />
  );

const Memory = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'mind' });

  return (
    <MemoryManager
      store={useAssistantMemory()}
      label={t('auto-memory', 'Auto-memory')}
      tip={t('auto-memory-tip', 'Your assistant saves lasting facts about how you work')}
    />
  );
};

const Skills = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'mind' });

  return <SkillsManager store={useAssistantSkills()} ownTitle={t('my-skills', 'My skills')} />;
};

/** Settings › AI › Memory: what the assistant remembers about the member. */
export const AssistantMemoryPage = () => (
  <OwnMind>
    <Memory />
  </OwnMind>
);

/** Settings › AI › Skills: what the member taught the assistant to do. */
export const AssistantSkillsPage = () => (
  <OwnMind>
    <Skills />
  </OwnMind>
);
