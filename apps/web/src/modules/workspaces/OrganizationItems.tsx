import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { DropdownMenu, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useSession } from '~/modules/auth/session';

/**
 * The member's organisations on a server that lets them move between those that have their email
 * (`ORG_SWITCHER`): picking one opens it, signed in. Nothing for a member of one.
 */
export const OrganizationItems = () => {
  const { organization } = useSession();
  const { t } = useTranslation('organization');
  const { toast } = useToast();

  // It goes with the page, so whoever signs in next gets their own.
  const { data } = useQuery(
    orpc.auth.organizations.queryOptions({ input: {}, staleTime: Infinity, gcTime: 0 }),
  );

  const switchTo = useMutation(
    orpc.auth.switchOrganization.mutationOptions({
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('switch-failed'),
          description: messageOf(error),
        }),
    }),
  );

  if (!data || data.data.length < 2) return null;

  return (
    <>
      <DropdownMenu.RadioGroup
        aria-label={t('switch-organization')}
        value={organization.id}
        onValueChange={(organizationId: string) => switchTo.mutate({ organizationId })}
      >
        {data.data.map(({ id, name }) => (
          <DropdownMenu.RadioItem key={id} value={id} disabled={switchTo.isPending}>
            <span className="truncate">{name}</span>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
      <DropdownMenu.Separator />
    </>
  );
};
