import { WORKSPACE_NOTICE } from '@erxes/core-contract';
import { organizations, runAs, system, users, withOrg, withSystem } from '@erxes/core-db';
import type { WorkspaceNotice } from '@erxes/extension';
import { and, eq } from 'drizzle-orm';
import { appPageLink, sendEmail } from '~/modules/email/email';
import { notify } from '~/modules/notifications/notifications.service';
import { allowedTo } from '~/modules/users/userRows';
import { languagesIn, spokenBy } from './languages';

const OPEN = { en: 'Open in erxes', mn: 'erxes-д нээх' };

const tellManagers = (
  orgId: string,
  { key, en, mn, link }: WorkspaceNotice,
  languages: Awaited<ReturnType<typeof languagesIn>>,
) =>
  withOrg(orgId, async (tx) => {
    const managers = await tx
      .select({
        id: users.id,
        email: users.email,
        country: organizations.country,
        workspace: organizations.name,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(
        and(
          allowedTo(tx, 'plugins.manage'),
          eq(users.status, 'active'),
          eq(users.canSignIn, true),
          eq(users.kind, 'member'),
        ),
      );

    if (!managers.length) return;

    const { created } = await runAs(system('workspace notice'), () =>
      notify(tx, {
        userIds: managers.map(({ id }) => id),
        kind: WORKSPACE_NOTICE,
        title: en.title,
        body: en.body,
        link,
        priority: 'high',
        data: { en, mn },
        dedupeKey: key,
      }),
    );

    if (!created) return;

    const page = await appPageLink(tx, link);

    await sendEmail(
      tx,
      orgId,
      managers.flatMap(({ id, email, country, workspace }) => {
        if (!email) return [];

        const said = spokenBy(languages.get(id), country);
        const { title, body } = said === 'mn' ? mn : en;

        return [
          {
            to: email,
            template: 'message' as const,
            data: {
              subject: `${title} · ${workspace}`,
              body: body ?? title,
              button: { label: OPEN[said], link: page },
            },
          },
        ];
      }),
      { source: 'notification' },
    );
  });

/** Tells everybody who may install plugins in a workspace, in their inbox and by email. */
export const tellPluginManagers = (orgId: string, notice: WorkspaceNotice) =>
  withSystem('workspace notice', async (tx) =>
    tellManagers(orgId, notice, await languagesIn(tx, orgId)),
  );
