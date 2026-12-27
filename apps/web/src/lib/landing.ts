import { useLocation } from 'react-router-dom';
import { z } from 'zod';
import { paths } from './paths';

export const LANDING = { landing: true } as const;

const HOME_MARK = '#home';

/** Home itself, opened as a page of its own: a new tab that doesn't lead on to the start page. */
export const HOME_ITSELF = `${paths.home}${HOME_MARK}`;

const Landing = z.object({ landing: z.literal(true) });

export const useLanding = () => {
  const location = useLocation();

  return (
    location.hash !== HOME_MARK &&
    (location.key === 'default' || Landing.safeParse(location.state).success)
  );
};
