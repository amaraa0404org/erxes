import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { loadReferenceWords, loadTranslatedDocument } from '../developer/referenceWords';

const DOCUMENT = {
  openapi: '3.1.1',
  info: { title: 'erxes team member API', version: 'v1' },
  paths: {
    '/tags': { get: { summary: 'List tags', tags: ['Tags'] } },
    '/new': { get: { summary: 'List new things', tags: ['New things'] } },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const load = async () => {
  const words = await loadReferenceWords('mn');

  if (!words) throw new Error('no Mongolian words');

  return loadTranslatedDocument('/core/v1/openapi/member.json', 'member', words);
};

describe("the API reference's words", () => {
  it('shows the document in Mongolian, and in English what has no translation', async () => {
    vi.stubGlobal('fetch', async () => Response.json(DOCUMENT));

    const { info, paths, tags } = await load();

    expect(info).toMatchObject({ title: 'erxes ажилтны API', version: 'v1' });
    expect(paths).toEqual({
      '/tags': { get: { summary: 'Шошгуудыг жагсаах', tags: ['Tags'] } },
      '/new': { get: { summary: 'List new things', tags: ['New things'] } },
    });
    expect(tags).toEqual([
      { name: 'Tags', 'x-displayName': 'Шошго' },
      // One without a translation keeps its name.
      { name: 'New things', 'x-displayName': 'New things' },
    ]);
  });

  it('fails when the document cannot be read', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));

    await expect(load()).rejects.toThrow('answered 503');
  });

  it('has none for English, which the document is in', async () => {
    expect(await loadReferenceWords('en')).toBeNull();
  });
});
