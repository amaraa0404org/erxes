// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vite-plus/test';
import { askForOpenPluginFiles, PLUGIN_FILES, type PluginFiles } from '../openPluginFiles';

const KEY = 'erxes:o:acme:plugins:files';
const FOLDER = 'https://tms.test/ui/';
const TMS = { folder: FOLDER, files: ['remoteEntry.js', 'static/js/a.12345678.js'] };

const keep = (key: string, value: Record<string, PluginFiles>) => {
  window.localStorage.setItem(key, JSON.stringify(value));
};

const links = () => [...document.head.querySelectorAll('link')];

const askedAt = (address: string) => {
  window.history.replaceState(null, '', address);
  askForOpenPluginFiles(PLUGIN_FILES);

  return links().map(({ rel, href }) => `${rel} ${href}`);
};

const TMS_ASKED = TMS.files.map((file) => `preload ${FOLDER}${file}`);

afterEach(() => {
  window.localStorage.clear();
  document.head.replaceChildren();
});

it('asks for the files of the plugin the address names, as its last visit left them', () => {
  keep(KEY, { '/tms': TMS, '/pms': { ...TMS, folder: 'https://pms.test/ui/' } });

  expect(askedAt('/o/acme/tms/bookings?tab=1')).toEqual(TMS_ASKED);
});

it.each(['/o/acme/tmsx', '/o/acme', '/o/other/tms', '/tms'])(
  'asks for nothing at %s',
  (address) => {
    keep(KEY, { '/tms': TMS });

    expect(askedAt(address)).toEqual([]);
  },
);

it('knows a page outside a workspace address too', () => {
  keep('erxes:plugins:files', { '/tms': TMS });

  expect(askedAt('/tms')).toEqual(TMS_ASKED);
});

it('never asks outside the folder of the plugin', () => {
  const outside = ['https://other.test/a.js', '//other.test/a.js', '../a.js', '/a.js', 'data:,a'];

  keep(KEY, { '/tms': { ...TMS, files: [...outside, ...TMS.files] } });

  expect(askedAt('/o/acme/tms')).toEqual(TMS_ASKED);
});

it('drops the list when a file in it is gone', () => {
  keep(KEY, { '/tms': TMS });
  askedAt('/o/acme/tms');
  links()[1]?.dispatchEvent(new Event('error'));

  expect(window.localStorage.getItem(KEY)).toBeNull();
});

it.each(['', '{', 'null', '[]', '{"/tms":3}', '{"/tms":{"folder":"x","files":["a"]}}'])(
  'leaves the page alone when it finds %j',
  (kept) => {
    window.localStorage.setItem(KEY, kept);

    expect(askedAt('/o/acme/tms')).toEqual([]);
  },
);
