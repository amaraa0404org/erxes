import { test as setup } from '@playwright/test';
import { coreClient, OWNER_STATE } from './fixtures';
import { OWNER } from './owner';
import { signUp } from './person';

// On a server many organisations share, the owner signs up as a person, who owns theirs.
setup('the owner signs up', async ({ request, baseURL }) => {
  const api = coreClient(request, baseURL);

  // A rerun on the same local database signs in as the person it made before.
  await api.auth
    .signIn({ email: OWNER.email, password: OWNER.password })
    .catch(() => signUp(api, OWNER));

  await request.storageState({ path: OWNER_STATE });
});
