-- Core's tables without org_id, each with the reason; tools/check-rls.sql reads
-- them. A tenant_key names the column the table's core_tenant policy keys on.
insert into no_org_id (table_name, tenant_key, reason) values
  ('core_account_sessions', null, 'The browsers a person is signed in on. Forced account RLS.'),
  ('core_account_identities', null, 'A person''s password, and who they are at Google or another sign-in method. Forced account RLS.'),
  ('core_account_two_factors', null, 'A person''s authenticator app. Forced account RLS.'),
  ('core_account_passkeys', null, 'The public halves of a person''s passkeys. Forced account RLS.'),
  ('core_account_verifications', null, 'Emailed codes and pending second steps, some before any account exists: system work only.'),
  ('core_account_codes', null, 'How many codes an address was sent, before any account exists: system work only.'),
  ('core_personal_connections', null, 'Personal grants protected by account RLS.'),
  ('core_personal_notes', null, 'Private memory and skills protected by account RLS.'),
  ('core_personal_threads', null, 'Personal chats protected by account RLS.'),
  ('core_organizations', 'id', 'The organisations themselves: their policy keys on id.'),
  ('core_plugin_versions', null, 'The versions of plugins an extension keeps. Which one an organisation runs is in core_plugin_installations.'),
  ('core_plugins', null, 'The deployment''s plugin registry. Installations per organisation are core_plugin_installations.'),
  ('core_used_tokens', null, 'Ids of used single-use sign-in links, unique across the deployment.'),
  ('core_extension_values', null, 'What the server''s own extensions keep, each under its name: they serve every organisation.'),
  ('core_rate_limits', null, 'Request counts per client address, shared by every replica, before any organisation is known.'),
  ('core_oauth_clients', null, 'Apps that registered themselves for OAuth, before any organisation is known.'),
  ('core_server_license', null, 'The server''s one erxes license, fetched from erxes.io: it covers every organisation.'),
  ('core_server_rules', null, 'The limits every organisation of this server lives by: one row for the deployment.'),
  ('core_accounts', null, 'People''s own accounts, apart from any organisation so they outlive one: the forced core_account policy keys on id (app.account_id).'),
  ('core_account_events', null, 'A personal account''s own log: the forced core_account policy keys on account_id (app.account_id).');
