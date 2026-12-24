import type { Extension, ExtensionTools } from '@erxes/extension';

export const extension = ({ oidcSignIn }: ExtensionTools): Extension => ({
  name: 'made',
  signIn: [
    oidcSignIn({
      id: 'keycloak',
      label: 'Keycloak',
      issuer: 'https://id.example.test',
      clientId: 'erxes',
      clientSecret: 'fake',
    }),
  ],
});
