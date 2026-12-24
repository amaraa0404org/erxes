import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useAtom, useSetAtom } from 'jotai';
import { useEffect, useId } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { useTranslation } from 'react-i18next';
import { modShortcut } from '~/lib/platform';
import { useCan } from '~/modules/auth/session';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { AssistantPillFace, useAssistantPillClass } from './AssistantPill';
import { assistantOpenState, assistantUnreadState, wantComposerFocus } from './assistantState';
import { useOnAssistantPage } from './useOnAssistantPage';

export const ASSISTANT_SHORTCUT = modShortcut('J');

const focusPageComposer = () => {
  const box = document.querySelector('#main-content form textarea');

  if (box instanceof HTMLElement) box.focus();
};

const useToggleShortcut = (toggle: () => void) =>
  useHotkeys(['meta+j', 'ctrl+j'], toggle, {
    preventDefault: true,
    enableOnFormTags: true,
    enableOnContentEditable: true,
  });

const AssistantToggle = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const [open, setOpen] = useAtom(assistantOpenState);
  const [unread, setUnread] = useAtom(assistantUnreadState);
  const personal = useWorkspaces()?.personal === true;
  const onAssistantPage = useOnAssistantPage();
  const onPage = !personal && onAssistantPage;
  const pillClass = useAssistantPillClass();
  const unreadId = useId();

  const toggle = () => {
    setUnread(false);

    if (onPage) {
      focusPageComposer();

      return;
    }

    if (!open) wantComposerFocus();

    setOpen((current) => !current);
  };

  useToggleShortcut(toggle);

  return (
    <CoreTabTooltip
      label={t('assistant-shortcut', 'Assistant ({{shortcut}})', { shortcut: ASSISTANT_SHORTCUT })}
    >
      <button
        type="button"
        aria-label={t('assistant', 'Assistant')}
        aria-expanded={open && !onPage}
        aria-controls="assistant-panel"
        aria-describedby={unread ? unreadId : undefined}
        className={pillClass}
        onClick={toggle}
      >
        <AssistantPillFace />
        {unread && (
          <>
            <span className="absolute top-0.5 right-0.5 size-2 rounded-full bg-primary ring-2 ring-sidebar group-data-[framed=true]/layout:ring-transparent" />
            <span id={unreadId} hidden>
              {t('assistant-unread', 'New reply')}
            </span>
          </>
        )}
      </button>
    </CoreTabTooltip>
  );
};

export const AssistantButton = () => {
  const can = useCan();
  const setOpen = useSetAtom(assistantOpenState);
  const allowed = useWorkspaces()?.personal === true || can('assistant.chat');

  useEffect(() => {
    if (!allowed) setOpen(false);
  }, [allowed, setOpen]);

  return allowed ? <AssistantToggle /> : null;
};
