// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vite-plus/test';
import { askForOpenPluginFiles, PLUGIN_FILES } from '../openPluginFiles';

const TMS = ['https://tms.test/ui/remoteEntry.js', 'https://tms.test/ui/static/js/a.12345678.js'];

const keep = (key: string, value: string) => {
  window.localStorage.setItem(key, value);
};

const askedAt = (address: string) => {
  window.history.replaceState(null, '', address);
  askForOpenPluginFiles(PLUGIN_FILES);

  return [...document.head.querySelectorAll('link')].map(({ rel, href }) => `${rel} ${href}`);
};

afterEach(() => {
  window.localStorage.clear();
  document.head.replaceChildren();
});

it('asks for the files of the plugin the address names, as its last visit left them', () => {
  keep('erxes:o:acme:plugins:files', JSON.stringify({ '/tms': TMS, '/pms': ['https://pms.test'] }));

  expect(askedAt('/o/acme/tms/bookings?tab=1')).toEqual(TMS.map((href) => `preload ${href}`));
});

it.each(['/o/acme/tmsx', '/o/acme', '/o/other/tms', '/tms'])(
  'asks for nothing at %s',
  (address) => {
    keep('erxes:o:acme:plugins:files', JSON.stringify({ '/tms': TMS }));

    expect(askedAt(address)).toEqual([]);
  },
);

it('knows a page outside a workspace address too', () => {
  keep('erxes:plugins:files', JSON.stringify({ '/tms': TMS }));

  expect(askedAt('/tms')).toHaveLength(2);
});

it.each(['', '{', 'null', '[]', '{"/tms":3}'])('leaves the page alone when it finds %j', (kept) => {
  keep('erxes:o:acme:plugins:files', kept);

  expect(askedAt('/o/acme/tms')).toEqual([]);
});
