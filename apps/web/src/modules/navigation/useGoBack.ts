import { useEffect, useEffectEvent, useRef } from 'react';
import { NavigationType, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { losesChanges } from '~/lib/useLeaveWarning';
import { linkHref, useWorkspaces } from '~/modules/workspaces/workspaces';
import { goToPage, pageBefore, useAddressBefore } from './pageHistory';
import { useLeaveConfirm } from './useLeaveConfirm';

/** The page a level up; `loads` when it is outside this router, such as a workspace's from Profile. */
export interface Above {
  to: string;
  loads?: boolean;
}

/** An address as the levels go by it. */
export interface Place {
  pathname: string;
  search: string;
}

/** Pages found to send the person on to another, such as an app's root to its first list. */
const sendsOnTo = new Map<string, string>();

/** The nearest page above that doesn't lead straight back to `place`. */
const nearestAbove = (place: Place, aboveOf: (place: Place) => Above | null) => {
  let above = aboveOf(place);

  while (above && !above.loads && sendsOnTo.get(above.to) === place.pathname) {
    above = aboveOf({ pathname: above.to, search: '' });
  }

  return above;
};

/**
 * The way back from the open page: the one before it, as it was left, or `aboveOf` it when there
 * is none, in its place, so the next step back doesn't return here. Null on the very first page.
 * `href` is its address: a plugin with unsaved work asks when a link leaves it, not a button.
 */
export const useGoBack = (aboveOf: (place: Place) => Above | null) => {
  const { pathname, search } = useLocation();
  const redirected = useNavigationType() === NavigationType.Replace;
  const workspaces = useWorkspaces();
  const before = useAddressBefore(workspaces);
  const navigate = useNavigate();
  const confirmLeave = useLeaveConfirm();
  // The last step back: the pages it left, more than one when clicks come faster than pages open,
  // and where to, until another page settles it.
  const step = useRef<{ from: string[]; to: string } | null>(null);
  const shown = useRef(pathname);

  const stepTo = (to: string) => {
    const last = step.current;

    step.current = { from: last?.to === pathname ? [...last.from, pathname] : [pathname], to };
  };

  const go = () => {
    const page = pageBefore(workspaces);

    if (page) {
      if (page.pathname === null) step.current = null;
      else stepTo(page.pathname);

      goToPage(page, navigate);

      return;
    }

    const above = nearestAbove({ pathname, search }, aboveOf);

    if (!above) return;

    if (above.loads) {
      window.location.replace(above.to);

      return;
    }

    stepTo(above.to);
    void navigate(above.to, { replace: true });
  };

  // A page that sends the person right back is no way back: past it.
  const settle = useEffectEvent((at: string, byItself: boolean) => {
    const taken = step.current;
    const sender = shown.current;

    shown.current = at;

    if (!taken || at === taken.to) return;

    step.current = null;

    if (byItself && taken.from.includes(at)) {
      sendsOnTo.set(sender === at ? taken.to : sender, at);
      go();
    }
  });

  useEffect(() => settle(pathname, redirected), [pathname, redirected]);

  const above = aboveOf({ pathname, search });

  if (before === null && !above) return null;

  const levelUp = above?.loads ? above.to : linkHref(above?.to ?? paths.home);

  return {
    href: before || levelUp,
    // A page load asks by itself, in the browser's own words.
    go: () => confirmLeave(losesChanges() && !pageBefore(workspaces)?.loads, go),
  };
};
