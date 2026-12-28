/** Runs `run` every `ms`, for as long as a stream is open: whoever begins it ends it. */
export const every = (ms: number, run: () => void) => {
  const timer = setInterval(run, ms);

  return () => clearInterval(timer);
};
