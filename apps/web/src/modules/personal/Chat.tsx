import type { AssistantAppearance, PersonalIdentity } from '@erxes/core-contract';
import { IconPalette, IconPlus, IconSparkles } from '@tabler/icons-react';
import { Button, Dialog, IconTip, ScrollArea } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { BloubAvatar } from '~/modules/assistant/AssistantAvatar';
import { BloubPicker } from '~/modules/assistant/BloubPicker';
import { personalAskState } from './chat/personalChatState';
import { PersonalChat } from './chat/PersonalConversation';
import { PersonalAvatar } from './chat/PersonalMessages';
import { PersonalThreadList, PersonalThreadSwitcher } from './chat/PersonalThreadList';
import { usePersonalThreads } from './chat/usePersonalChat';
import { usePersonalSave } from './personalSave';
import { ProfileSection } from './ProfileSection';

type Props = { person: PersonalIdentity };

/** How the assistant looks, picked in a dialog and saved to the person as each choice is made. */
const LookDialog = ({ person }: Props) => {
  const { t } = useTranslation('personal');
  const { t: lookT } = useTranslation('assistant', { keyPrefix: 'appearance' });
  const save = usePersonalSave();

  const appearance: AssistantAppearance = {
    body: person.assistantBody,
    color: person.assistantColor,
    expression: person.assistantExpression,
  };

  return (
    <Dialog>
      <IconTip label={t('look')}>
        <Dialog.Trigger
          render={<Button variant="ghost" size="icon" tone="muted" aria-label={t('look')} />}
        >
          <IconPalette />
        </Dialog.Trigger>
      </IconTip>
      <Dialog.Content>
        <Dialog.Header>
          <Dialog.Title>{t('look')}</Dialog.Title>
        </Dialog.Header>
        <div className="flex max-h-128 flex-col gap-5 overflow-y-auto">
          <BloubPicker
            value={appearance}
            onChange={(next) =>
              save.mutate({
                assistantBody: next.body,
                assistantColor: next.color,
                assistantExpression: next.expression,
              })
            }
            preview={
              <figure className="flex flex-col items-center gap-3 rounded-lg border py-8">
                <BloubAvatar
                  size={128}
                  appearance={appearance}
                  follow
                  label={lookT('preview', 'Preview')}
                />
                <figcaption className="text-sm text-muted-foreground">
                  {lookT('preview', 'Preview')}
                </figcaption>
              </figure>
            }
          />
        </div>
      </Dialog.Content>
    </Dialog>
  );
};

/** The conversations beside the chat: New chat on top, then the list. */
const ThreadRail = ({
  current,
  open,
  fresh,
}: {
  current: string | null;
  open: (id: string | null) => void;
  fresh: () => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <aside className="flex w-64 shrink-0 flex-col gap-2 border-r border-border/80 bg-sidebar/55 p-3 max-md:hidden dark:bg-sidebar/40">
      <Button variant="outline" className="justify-start" onClick={fresh}>
        <IconPlus />
        {t('fresh')}
      </Button>
      <h2 className="px-2 pt-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
        {t('recent')}
      </h2>
      <ScrollArea fitWidth className="min-h-0 flex-1">
        <PersonalThreadList
          current={current}
          onOpen={open}
          onRemoved={(id) => id === current && open(null)}
        />
      </ScrollArea>
    </aside>
  );
};

/** `/profile/assistant`: every conversation with the person's own assistant, one open. */
export const AssistantPage = ({ person }: Props) => {
  const { t } = useTranslation('personal');
  const [id, setId] = useQueryState('thread');
  const clearAsk = useSetAtom(personalAskState);
  const title = usePersonalThreads().data?.find((thread) => thread.id === id)?.title ?? t('fresh');
  const open = (next: string | null) => void setId(next);

  const fresh = () => {
    clearAsk(null);
    open(null);
  };

  return (
    <ProfileSection
      to={paths.personal.assistant}
      title={t('assistant')}
      icon={IconSparkles}
      fill
      actions={
        <>
          <Button variant="ghost" size="sm" className="md:hidden" onClick={fresh}>
            <IconPlus />
            {t('fresh')}
          </Button>
          <LookDialog person={person} />
        </>
      }
    >
      <ThreadRail current={id} open={open} fresh={fresh} />
      <section aria-label={t('assistant')} className="flex min-w-0 flex-1 flex-col bg-background">
        <div className="flex items-center gap-2.5 border-b border-border/70 px-4 py-2.5">
          <PersonalAvatar person={person} size={28} />
          <h1 className="sr-only">{t('assistant')}</h1>
          <span className="min-w-0 truncate text-sm font-semibold max-md:hidden">{title}</span>
          <PersonalThreadSwitcher current={id} onOpen={open} className="md:hidden" />
        </div>
        <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
          <PersonalChat person={person} id={id} onThread={open} />
        </div>
      </section>
    </ProfileSection>
  );
};
