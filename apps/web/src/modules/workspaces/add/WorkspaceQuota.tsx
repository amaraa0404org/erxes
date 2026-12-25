import type { PersonalIdentity } from '@erxes/core-contract';
import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** Past this many a mark for each says less than the number. */
const MARKS_MAX = 10;

/** How many workspaces the person owns, of how many they may: a mark for each, the taken ones filled. */
export const WorkspaceQuota = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const { ownedWorkspaces: owned, workspaceLimit: limit } = person;
  const places = Array.from({ length: limit }, (_, index) => index + 1);

  return (
    <span className="flex shrink-0 items-center gap-2.5 text-sm text-muted-foreground tabular-nums">
      {limit <= MARKS_MAX && (
        <span aria-hidden className="flex gap-1">
          {places.map((place) => (
            <span
              key={place}
              className={cn('h-1.5 w-5 rounded-full', place <= owned ? 'bg-primary' : 'bg-border')}
            />
          ))}
        </span>
      )}
      {t('quota', { owned, limit })}
    </span>
  );
};
