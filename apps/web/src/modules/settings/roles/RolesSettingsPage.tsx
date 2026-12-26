import type { Role } from '@erxes/core-contract';
import { IconChevronRight, IconLock, IconPlus, IconSearch } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, InputGroup, ScrollArea } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { SettingsActions } from '../components/SettingsPage';
import { rolesQuery, useRoleText } from './useRoles';

const grid =
  'grid grid-cols-[minmax(0,1fr)_18%_17%_23%_1rem] items-center gap-1 px-2 text-center sm:px-4';

const RoleSearch = ({ query, onQuery }: { query: string; onQuery: (value: string) => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'roles' });

  return (
    <InputGroup className="max-w-sm">
      <InputGroup.Addon>
        <IconSearch />
      </InputGroup.Addon>
      <InputGroup.Input
        type="search"
        aria-label={t('search-roles')}
        placeholder={t('search-roles')}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
      />
    </InputGroup>
  );
};

const RoleList = ({ roles }: { roles: Role[] }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'roles' });
  const roleText = useRoleText();
  const can = useCan();
  const [query, setQuery] = useState('');

  const visible = roles
    .map(roleText)
    .filter((role) => role.name.toLowerCase().includes(query.trim().toLowerCase()));

  const count = (actions: string[]) => (actions.includes('*') ? t('filter-all') : actions.length);

  return (
    <div className="space-y-5">
      <SettingsActions>
        {can('roles.manage') && (
          <Link to={paths.settings.roleNew} className={buttonVariants()}>
            <IconPlus />
            {t('create')}
          </Link>
        )}
      </SettingsActions>
      {roles.length > 7 && <RoleSearch query={query} onQuery={setQuery} />}
      <div className="divide-y overflow-hidden rounded-lg border">
        <div className={grid + ' bg-muted/50 py-3 text-xs font-medium text-muted-foreground'}>
          <span className="text-left">{t('role')}</span>
          <span>{t('people')}</span>
          <span>{t('can-do')}</span>
          <span>{t('can-give')}</span>
        </div>
        {visible.map((role) => (
          <Link
            to={paths.settings.role(role.key)}
            className={
              grid +
              ' w-full py-4 text-sm tabular-nums hover:bg-muted/50 focus-visible:ring-inset focus-visible:ring-2'
            }
            key={role.key}
          >
            <span className="min-w-0 text-left">
              <span className="flex items-center gap-2 font-medium">
                <span className="wrap-anywhere">{role.name}</span>
                {!role.editable && (
                  <IconLock
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-label={t('fixed')}
                  />
                )}
              </span>
              {role.description && (
                <span className="mt-1 hidden wrap-anywhere text-xs text-muted-foreground sm:block">
                  {role.description}
                </span>
              )}
            </span>
            <span>{role.members}</span>
            <span>{count(role.permissions)}</span>
            <span>{count(role.grantablePermissions)}</span>
            <IconChevronRight aria-hidden className="size-4 text-muted-foreground" />
          </Link>
        ))}
        {!visible.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">{t('no-roles-found')}</p>
        )}
      </div>
    </div>
  );
};

export const RolesSettingsPage = () => {
  const roles = useQuery(rolesQuery());

  return (
    <ScrollArea className="min-h-0 flex-1" fitWidth>
      <div className="mx-auto w-full max-w-4xl px-3 pt-5 pb-6 sm:px-8 sm:pt-8">
        <QueryState query={roles}>{({ data }) => <RoleList roles={data} />}</QueryState>
      </div>
    </ScrollArea>
  );
};
