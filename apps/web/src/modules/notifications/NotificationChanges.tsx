import type { ContentType, PersonalNotification } from '@erxes/core-contract';
import { ChangeList, useChangeLookups } from '~/components/ChangeList';

/** What changed, with names for owners, tags and properties of the record. */
export const NotificationChanges = ({
  notification,
  changes,
}: {
  notification: PersonalNotification;
  changes: Record<string, [unknown, unknown]>;
}) => {
  const contentType: ContentType = notification.entityType === 'company' ? 'company' : 'customer';
  const lookups = useChangeLookups(contentType, [changes]);

  return <ChangeList changes={changes} lookups={lookups} />;
};
