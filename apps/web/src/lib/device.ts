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
