import type { PersonalNotification } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';
import { CORE_INBOX } from './memberFeed';

/**
 * A notification's title and body in the reader's language. erxes' own are translated by kind,
 * their bodies filled from `data`; a plugin's come translated in the feed.
 */
export const useNotificationText = () => {
  const { t, i18n } = useTranslation('common', { keyPrefix: 'notifications' });

  return ({ source, kind, title, body, data }: PersonalNotification) => {
    if (source !== CORE_INBOX) return { title, body };

    // Only a kind with a translated body: another's (a note's text) is never read as a template.
    const isTranslated = body && i18n.exists(`notifications.bodies.${kind}`, { ns: 'common' });

    return {
      title: t(`kinds.${kind}`, { ...data, defaultValue: title }),
      body: isTranslated ? t(`bodies.${kind}`, { ...data, defaultValue: body }) : body,
    };
  };
};
