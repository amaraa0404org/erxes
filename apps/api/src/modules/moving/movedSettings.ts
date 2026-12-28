import { z } from 'zod';

/**
 * What a browser kept at a workspace's old address (theme, columns, open tabs, drafts), under the
 * names web reads it by at today's (`stored` in erxes-ui).
 */
export interface MovedSettings {
  /** The person's in every workspace (`erxes:ui:`), and how they like this one's screens. */
  views: [name: string, value: string][];
  /** Theirs alone: open tabs, drafts. Only for the member it is of. */
  own: [name: string, value: string][];
}

const SHARED = 'erxes:ui:';

/** Named a view since (`view` in `stored`), whatever follows the name. */
const VIEWS = [
  'assistant:canvas-size',
  'assistant:rail-collapsed',
  'assistant:width',
  'chat:width',
  'home:dashboard:v2',
  'layout:open',
  'layout:width',
  'list-display',
  'record-list:collapsed',
  'side-panel:open-mode',
  'side-panel:width',
  'table:prefs',
  'view',
  'views:folded',
];

/** Of the address or the moment: a permission the browser gave there, a build, one of many workspaces. */
const NOT_MOVED = [
  'erxes:account:',
  'erxes:o:',
  'erxes:chat:browser-notify-asked',
  'erxes:portal-sign-in',
  'erxes:return-trip',
  'erxes:stale-build:',
  'erxes:tabs:',
  'erxes:ui:last-workspace',
  'erxes:ui:moved:',
];

const isView = (name: string) => VIEWS.some((view) => name === view || name.startsWith(`${view}:`));

const TABS = { open: 'erxes:tabs:open', last: 'erxes:tabs:last' };

const jsonOf = (value: string) => {
  try {
    const parsed: unknown = JSON.parse(value);

    return parsed;
  } catch {
    return null;
  }
};

/** The open tabs, and where each was last: two values there, one here (`useAppTabsState`). */
const tabsOf = (orgId: string, kept: Record<string, string>): MovedSettings['own'] => {
  const open = z.array(z.string()).safeParse(jsonOf(kept[TABS.open] ?? '')).data;
  const last = z.record(z.string(), z.string()).safeParse(jsonOf(kept[TABS.last] ?? '')).data;

  if (!open) return [];

  const tabs = open.map((appId) => ({ orgId, appId }));

  return [
    [`erxes:o:${orgId}:tabs`, JSON.stringify({ owner: '', tabs, last: { [orgId]: last ?? {} } })],
  ];
};

export const movedSettings = (orgId: string, kept: Record<string, string>): MovedSettings => {
  const moved: MovedSettings = { views: [], own: tabsOf(orgId, kept) };

  for (const [key, value] of Object.entries(kept)) {
    if (NOT_MOVED.some((prefix) => key.startsWith(prefix))) continue;

    const name = key.replace(/^erxes:/, '');

    if (key.startsWith(SHARED)) moved.views.push([key, value]);
    else if (isView(name))
      moved.views.push([`erxes:o:${orgId}:view:${name.replace(/^view:/, '')}`, value]);
    else moved.own.push([`erxes:o:${orgId}:${name}`, value]);

    // A plugin that reads the browser's storage itself, past `stored`, finds it by its own name.
    if (name === key) moved.own.push([key, value]);
  }

  return moved;
};
