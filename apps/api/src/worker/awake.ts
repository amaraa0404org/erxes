/**
 * How long an object stays awake after a person's last call. Starting one takes about two seconds,
 * which nobody should wait for after a break; an hour awake costs less than a cent.
 */
const AWAKE_MS = 2 * 60 * 60_000;

/**
 * Until when a call keeps the object awake. Only browsers say where a call comes from
 * (`Sec-Fetch-Site`): keys, plugins' servers and monitors find it asleep.
 */
export const awakeUntil = (request: Request) =>
  request.headers.has('sec-fetch-site') ? Date.now() + AWAKE_MS : 0;

/** Whether an object stays awake for the next call of a person: until the latest time it was told. */
export const awakeTime = () => {
  let until = 0;

  return {
    extend: (to: number) => {
      until = Math.max(until, to);
    },
    isOn: () => Date.now() < until,
  };
};
