-- Core's tables without org_id, each with the reason; tools/check-rls.sql reads
-- them. A tenant_key names the column the table's core_tenant policy keys on.
insert into no_org_id (table_name, tenant_key, reason) values
  ('core_account_logins', null, 'Account sign-in before selecting a workspace. Forced account RLS.'),
  ('core_account_identities', null, 'A person at Google or another sign-in method. Forced account RLS.'),
  ('core_account_codes', null, 'Emailed sign-in codes, before any account exists: system work only.'),
  ('core_personal_connections', null, 'Personal grants protected by account RLS.'),
  ('core_personal_notes', null, 'Private memory and skills protected by account RLS.'),
  ('core_personal_threads', null, 'Personal chats protected by account RLS.'),
  ('core_organizations', 'id', 'The organisations themselves: their policy keys on id.'),
  ('core_plugins', null, 'The deployment''s plugin registry. Installations per organisation are core_plugin_installations.'),
  ('core_used_tokens', null, 'Ids of used single-use sign-in links, unique across the deployment.'),
  ('core_extension_values', null, 'What the server''s own extensions keep, each under its name: they serve every organisation.'),
  ('core_rate_limits', null, 'Request counts per client address, shared by every replica, before any organisation is known.'),
  ('core_oauth_clients', null, 'Apps that registered themselves for OAuth, before any organisation is known.'),
  ('core_server_license', null, 'The server''s one erxes license, fetched from erxes.io: it covers every organisation.'),
  ('core_accounts', null, 'People''s own accounts, apart from any organisation so they outlive one: the forced core_account policy keys on id (app.account_id).'),
  ('core_account_events', null, 'A personal account''s own log: the forced core_account policy keys on account_id (app.account_id).');
