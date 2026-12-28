# Moving to a new address

A server that gave each workspace its own address (`https://acme.old.example.com`) can move to one
address for all of them (`https://erxes.example.com/o/<org id>/`). People who go to the old address
arrive at the same page of the new one, signed in, with the settings their browser kept. Programs go
on being answered at the old address.

## Settings

On core:

```sh
APP_URL=https://erxes.example.com
CORE_MULTI_ORG=true
APP_URLS_RETIRED=https://{subdomain}.old.example.com
# From the old server, when it had other keys: what they signed or sealed stays good.
CORE_JWT_SECRETS_RETIRED=…
CORE_SIGNING_KEYS_RETIRED=…
CORE_ENCRYPTION_KEYS_RETIRED=…
# The callback address OAuth apps have at Google and others: keep it until you change it there.
INTEGRATION_OAUTH_CALLBACK_URL=https://{subdomain}.old.example.com/core/v1/integrations/oauth/callback
```

`{subdomain}` is the workspace's name in the settings of the server. `APP_URLS_RETIRED` takes several,
comma separated.

On web:

- **Cloudflare**: `APP_URLS_RETIRED` on the `erxes-web` Worker, the same as core's. Send the old host
  (`*.old.example.com/*`) to `erxes-web`.
- **The `ui` image**: `WEB_HOSTS_RETIRED=.old.example.com` (nginx host names, spaces between).

Unset, nothing of this is there.

## What the old address does

| Asked for                             | Answer                                                        |
| ------------------------------------- | ------------------------------------------------------------- |
| A page                                | The same page at the new address                              |
| `/core/*`, `/.well-known/*`           | Answered there, for the workspace its name says               |
| An app's sign-in (`/oauth/authorize`) | The consent page at the new address; the app stays on its own |
| A service's OAuth callback            | Finished at the new address, where the session is             |
| A name nobody has                     | The page of a workspace that isn't there                      |

The first visit takes along the theme, language, columns, filters, open tabs and unsent messages of
that browser, and what plugins keep there. Later ones change nothing: what the person has at the new
address stays.

The way over is a ticket that works once, for a minute, in the browser that asked for it. Who signed
out at one address is signed out at both.

## Tabs left open

A page opened before the move goes on working at the old address until it is reloaded. Put the old
web build's `static/` files in the bucket `erxes-web-builds` (on Cloudflare), so it still finds the
parts it hasn't loaded.

## How long

Keep the old name, its certificate and these settings as long as a webhook, an API key, a calendar
feed or a link in a sent email uses it: for good, if you can. Whoever gets the name after you gets
what is sent there. Take a retired secret out once nothing it signed is in use: sessions end after
`CORE_SESSION_HOURS`, links in emails don't end.

Passkeys belong to a host and don't move: people add them again.
