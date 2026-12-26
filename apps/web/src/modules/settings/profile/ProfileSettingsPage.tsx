import { useQuery } from '@tanstack/react-query';
import { ScrollArea } from 'erxes-ui';
import { QueryState } from '~/components/QueryState';
import { orpc } from '@erxes/core-contract/client';
import { useSession } from '~/modules/auth/session';
import { ProfileForm } from './ProfileForm';

/** Settings › Profile: the signed-in member's own details (password and sign-ins: Password & security). */
export const ProfileSettingsPage = () => {
  const { user } = useSession();
  const profile = useQuery(orpc.users.get.queryOptions({ input: { id: user.id } }));

  return (
    <ScrollArea className="flex-1">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
        <QueryState query={profile} className="py-12">
          {/* A newer profile (saved here or elsewhere) starts the form again from it. */}
          {(data) => <ProfileForm key={data.updatedAt} user={data} />}
        </QueryState>
      </div>
    </ScrollArea>
  );
};
