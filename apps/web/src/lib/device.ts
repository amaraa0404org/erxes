/** "Chrome · macOS" from a user agent, enough to recognise a device. */
export const deviceOf = (agent: string | null) => {
  if (!agent) return '—';

  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Chrome\//.test(agent)
      ? 'Chrome'
      : /Firefox\//.test(agent)
        ? 'Firefox'
        : /Safari\//.test(agent)
          ? 'Safari'
          : (agent.split(' ')[0] ?? agent);

  // An iPhone says "like Mac OS X" too.
  const system = /iPhone|iPad/.test(agent)
    ? 'iOS'
    : /Mac OS X/.test(agent)
      ? 'macOS'
      : /Windows/.test(agent)
        ? 'Windows'
        : /Android/.test(agent)
          ? 'Android'
          : /Linux/.test(agent)
            ? 'Linux'
            : '';

  return system ? `${browser} · ${system}` : browser;
};

const DEVICES: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Mac OS X/, 'Mac'],
  [/Windows/, 'Windows'],
  [/Android/, 'Android'],
  [/CrOS/, 'Chromebook'],
  [/Linux/, 'Linux'],
];

/** What the person would call the device this page is open on, when the browser says enough. */
export const thisDevice = () => {
  const name = DEVICES.find(([sign]) => sign.test(navigator.userAgent))?.[1];

  // An iPad says it is a Mac, which has no screen to touch.
  return name === 'Mac' && navigator.maxTouchPoints > 1 ? 'iPad' : name;
};
