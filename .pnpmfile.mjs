// Better Auth's optional peers that core has no use for. pnpm links any the workspace has, which
// would put test and build tools in the production image.
const UNUSED_PEERS = ['@types/react', 'drizzle-kit', 'react', 'react-dom', 'vitest', 'vue'];

export const hooks = {
  /**
   * @param {{
   *   name: string;
   *   peerDependencies: Record<string, string>;
   *   peerDependenciesMeta: Record<string, { optional?: boolean }>;
   * }} pkg
   */
  readPackage: (pkg) => {
    if (pkg.name === 'better-auth') {
      for (const peer of UNUSED_PEERS) {
        delete pkg.peerDependencies[peer];
        delete pkg.peerDependenciesMeta[peer];
      }
    }

    return pkg;
  },
};
