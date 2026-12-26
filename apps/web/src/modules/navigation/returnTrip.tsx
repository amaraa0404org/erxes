import { stored } from 'erxes-ui';
import { useAtom, useSetAtom, useStore } from 'jotai';
import { type ComponentProps, type MouseEvent, useEffect } from 'react';
import { Link, type Location as RouterLocation, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { appOfPath, SETTINGS_APP, useCoreAppLabel, useNavApps } from './apps';
import { currentPageKey, returnToPage } from './pageHistory';

/**
 * A detour: the member left `from` (path and query, with the history `state` that holds a
 * side panel's tab, and its `page` in the tab's history) to make something in the `via` app;
 * `away` once the page changed, since the router moves in a transition after the click. Per
 * browser tab, so an OAuth sign-in's full reload keeps it.
 */
const tripSchema = z.object({
  from: z.string(),
  page: z.string().nullable(),
  state: z.json().nullable(),
  via: z.string(),
  label: z.string().nullable(),
  away: z.boolean(),
});

type Trip = z.infer<typeof tripSchema>;

const tripState = stored({
  key: 'erxes:return-trip',
  schema: tripSchema.nullable(),
  initial: null,
  session: true,
});

/** A plain click the router follows in this tab, not one that opens a new tab or window. */
const inThisTab = (event: MouseEvent<HTMLAnchorElement>, target?: string) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !(event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) &&
  (!target || target === '_self');

const pathnameOf = (path: string) => path.split(/[?#]/)[0] ?? path;

const appSegmentOf = (path: string) => pathnameOf(path).split('/')[1] ?? '';

const useStartTrip = () => {
  const setTrip = useSetAtom(tripState);
  const location: RouterLocation<unknown> = useLocation();
  const { pathname, search } = location;
  const kept = z.json().safeParse(location.state);

  return (to: string, back?: string) => {
    if (to === pathname + search) return;

    setTrip({
      from: pathname + search,
      page: currentPageKey(),
      state: kept.success ? kept.data : null,
      via: appSegmentOf(to),
      label: back ?? null,
      away: false,
    });
  };
};

/** Opens `to` to make something there; `back` names this page on the way back. */
export const useDetour = () => {
  const start = useStartTrip();
  const navigate = useNavigate();

  return (to: string, back?: string) => {
    start(to, back);
    void navigate(to);
  };
};

/** A link to make something elsewhere; once it is made, the member comes back here. */
export const DetourLink = ({
  to,
  back,
  onClick,
  ...props
}: Omit<ComponentProps<typeof Link>, 'to'> & { to: string; back?: string }) => {
  const start = useStartTrip();

  return (
    <Link
      {...props}
      to={to}
      onClick={(event) => {
        onClick?.(event);

        if (inThisTab(event, props.target)) start(to, back);
      }}
    />
  );
};

/** Ends a detour by going back where it started; false when there is none. */
export const useReturnTrip = () => {
  const store = useStore();
  const navigate = useNavigate();

  return () => {
    const trip = store.get(tripState);

    if (!trip) return false;

    store.set(tripState, null);

    // As it was left; after signing in at another site, its address again.
    if (!returnToPage(trip.page)) void navigate(trip.from, { state: trip.state });

    return true;
  };
};

/** The name of the app `trip` started in, unless its start named the page itself. */
const useTripPlace = (trip: Trip | null) => {
  const apps = useNavApps();
  const coreLabel = useCoreAppLabel();

  if (!trip) return undefined;

  if (trip.label) return trip.label;

  const from = pathnameOf(trip.from);

  return (
    appOfPath(apps, from)?.label ??
    (appOfPath([SETTINGS_APP], from) ? coreLabel(SETTINGS_APP) : undefined)
  );
};

/**
 * The detour the member is on, by the name of the place it goes back to, for the bar's back
 * button; null when on none. Arriving back, or leaving for another app, ends it.
 */
export const useTrip = () => {
  const [trip, setTrip] = useAtom(tripState);
  const { pathname, search } = useLocation();
  const goBack = useReturnTrip();
  const place = useTripPlace(trip);
  const here = appSegmentOf(pathname);
  const atStart = trip !== null && pathname + search === trip.from;
  const strayed = trip !== null && here !== appSegmentOf(trip.from) && here !== trip.via;
  const away = trip?.away ?? false;

  useEffect(() => {
    if (strayed || (away && atStart)) setTrip(null);
    else if (!away && trip && !atStart) setTrip({ ...trip, away: true });
  }, [strayed, away, atStart, trip, setTrip]);

  if (!trip || !away || atStart || strayed) return null;

  return { place, from: trip.from, end: () => void goBack() };
};
