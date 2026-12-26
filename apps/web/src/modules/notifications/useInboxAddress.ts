import { parseAsString, useQueryStates } from 'nuqs';
import { useParams } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import type { Scope } from './scope';

/** Every workspace, on a page whose address alone means this tab's. */
const ALL = 'all';

/**
 * What the inbox page shows, as its address says. In a workspace `/notifications` is that one's,
 * and `/notifications/<plugin>` one plugin's inbox there, which the plugin links to; on Profile
 * it is every workspace's. `?workspace=` and `?source=` say anything else.
 */
export const useInboxAddress = () => {
  const state = useWorkspaces();
  const onProfile = state?.personal === true && !state.current;
  const page = onProfile ? paths.personal.notifications : paths.notifications;
  const here = onProfile ? undefined : (state?.current?.orgId ?? '');
  const { source: named } = useParams<{ source?: string }>();
  const [asked] = useQueryStates({ workspace: parseAsString, source: parseAsString });

  const scope: Scope = asked.workspace
    ? {
        workspace: asked.workspace === ALL ? undefined : asked.workspace,
        source: asked.source ?? undefined,
      }
    : { workspace: here, source: named };

  /** The page showing `scope`, without leaving the workspace this tab is in, or Profile. */
  const hrefOf = ({ workspace, source }: Scope) => {
    if (workspace !== here) return paths.notificationsOf(page, workspace ?? ALL, source);

    return source && !onProfile ? paths.notificationSource(source) : page;
  };

  return { page, scope, hrefOf };
};
