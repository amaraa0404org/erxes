import { useSyncExternalStore } from 'react';

let printing = false;

const subscribe = (onChange: () => void) => {
  const start = () => {
    printing = true;
    onChange();
  };

  const end = () => {
    printing = false;
    onChange();
  };

  window.addEventListener('beforeprint', start);
  window.addEventListener('afterprint', end);

  return () => {
    window.removeEventListener('beforeprint', start);
    window.removeEventListener('afterprint', end);
  };
};

/** Whether the page is being printed; it renders before the browser lays out the paper. */
export const usePrinting = () => useSyncExternalStore(subscribe, () => printing);
