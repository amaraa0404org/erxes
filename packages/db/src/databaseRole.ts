/**
 * Postgres roles, for whatever connects: core, its scripts and the doorbell's Worker, which is
 * small. So nothing is imported here.
 */

/** A role's name that needs no quotes, in SQL or in a connection's options. */
export const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export const checkedRole = (role: string) => {
  if (!ROLE_NAME.test(role)) throw new Error(`invalid role name: ${role}`);

  return role;
};

/** Asks who Postgres sees a connection as, and whether row level security holds for that role. */
export const WHO_AM_I = `
  select current_user as name, r.rolbypassrls or r.rolsuper as "bypassesRls"
  from pg_roles r where r.rolname = current_user
`;
