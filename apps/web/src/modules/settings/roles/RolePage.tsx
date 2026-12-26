import type { Role } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { ScrollArea } from 'erxes-ui';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { RoleEditor } from './RoleEditor';
import { rolesQuery } from './useRoles';

const NEW_ROLE: Role = {
  key: '',
  name: '',
  description: null,
  permissions: [],
  grantablePermissions: [],
  builtin: false,
  editable: true,
  members: 0,
};

/** `/settings/roles/:key`: one role, or a new one at `new`, which no role's key is. */
export const RolePage = () => {
  const { key = '' } = useParams();
  const navigate = useNavigate();
  const roles = useQuery(rolesQuery());
  const catalog = useQuery(orpc.roles.permissions.queryOptions());

  // In place of the page: what was new or is deleted isn't gone back to.
  const show = (path: string) => void navigate(path, { replace: true });

  return (
    <ScrollArea className="min-h-0 flex-1" fitWidth key={key}>
      <div className="mx-auto w-full max-w-4xl px-3 pt-5 pb-6 sm:px-8 sm:pt-8">
        <QueryState query={roles}>
          {({ data }) => {
            const role = key === 'new' ? NEW_ROLE : data.find((item) => item.key === key);

            if (!role) return <Navigate to={paths.settings.roles} replace />;

            return (
              <QueryState query={catalog}>
                {(permissions) => (
                  <RoleEditor
                    role={role}
                    catalog={permissions.data}
                    onClose={() => show(paths.settings.roles)}
                    onSaved={(saved) => show(paths.settings.role(saved))}
                  />
                )}
              </QueryState>
            );
          }}
        </QueryState>
      </div>
    </ScrollArea>
  );
};
