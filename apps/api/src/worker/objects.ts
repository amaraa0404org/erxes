/** The objects of one class, as Cloudflare binds them. */
export interface Objects<T> {
  getByName: (name: string, options?: { locationHint?: string }) => T;
}

/**
 * The object of this name, near Postgres (`CORE_LOCATION`): Cloudflare starts an object near its
 * first caller otherwise.
 */
export const objectNamed = <T>(objects: Objects<T>, name: string, location: string | undefined) =>
  objects.getByName(name, location ? { locationHint: location } : {});
