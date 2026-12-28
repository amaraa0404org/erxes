/**
 * What the server that runs here keeps open or counts, made when first asked for. A Worker's
 * request finds only plain values in it: it may not use what another request opened.
 */
export const serverState = <T>(create: () => T) => {
  let made: { value: T } | null = null;

  return () => {
    made ??= { value: create() };

    return made.value;
  };
};
