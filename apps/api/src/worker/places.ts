import { env, waitUntil } from 'cloudflare:workers';
import { type Place, readName } from './cores';
import { askNearest, warn } from './nearest';

/** Where a home keeps the name of the core it stands for. */
const PLACE = 'place';

/** How long a note stays: 90 days. Few deploys run longer, and their homes know it still. */
const NOTE_S = 90 * 24 * 60 * 60;

/** Notes a home's place where a caller reads it while the home sleeps (`PLACES`). */
const notePlace = (home: string, place: string) =>
  env.PLACES.put(home, place, { expirationTtl: NOTE_S }).catch((err: unknown) =>
    warn({ core: home, err }, 'could not note where a core is'),
  );

interface Storage {
  get: <T>(key: string) => Promise<T | undefined>;
  put: (key: string, value: unknown) => Promise<void>;
}

/** What an object knows of the one that has its role (`Core.place`): that is itself, or a spare. */
export class Home {
  private looking: Promise<Place> | null = null;
  /** A spare, or one that belongs to no deploy, stands for itself only. */
  private readonly isAlone: boolean;

  constructor(
    private readonly storage: Storage,
    private readonly name: string,
  ) {
    const { deploy, isSpare } = readName(name);

    this.isAlone = deploy === null || isSpare;
  }

  /** The place it noted, or itself until it has looked for one. */
  private async kept(): Promise<Place> {
    const kept = await this.storage.get<string>(PLACE);

    return { name: kept ?? this.name, isNoted: kept !== undefined };
  }

  private async look(): Promise<Place> {
    const kept = await this.kept();

    if (kept.isNoted) return kept;

    const name = await askNearest(this.name);

    // The next time it starts, it asks again.
    if (name === null) return kept;

    await this.storage.put(PLACE, name);
    waitUntil(notePlace(this.name, name));

    return { name, isNoted: true };
  }

  /** The place it noted, else the one it finds and notes now, when it may look for it. */
  place(mayLook = true) {
    if (this.isAlone) return Promise.resolve({ name: this.name, isNoted: true });

    if (!mayLook && !this.looking) return this.kept();

    this.looking ??= this.look().catch((error: unknown) => {
      this.looking = null;

      throw error;
    });
    // It goes on when the one that asked stops waiting.
    waitUntil(this.looking);

    return this.looking;
  }
}
