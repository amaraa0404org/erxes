import { destination } from './signInFlow';
import { useAuthWords } from './useAuthWords';

/** The way to the sign-in server (`start`), and back to where the person was going. */
export const useStartAddress = (start: string) => {
  const { i18n } = useAuthWords();

  return `${start}?${new URLSearchParams({ next: destination(), lang: i18n.language }).toString()}`;
};
