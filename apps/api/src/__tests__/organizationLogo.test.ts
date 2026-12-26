import { describe, expect, it } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { type CoreClient, useTwoOrgs } from './support';

/** The organisation's logo: a public picture of its own, set by those who manage settings. */
describe('organisation logo', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  /** Uploads a picture; its public address, or null when it isn't public. */
  const picture = async (as: CoreClient, open: boolean) => {
    const bytes = Buffer.from('png');

    const { file, upload } = await as.files.createUpload({
      name: 'logo.png',
      contentType: 'image/png',
      size: bytes.length,
      public: open,
    });

    await fetch(t.url(upload.url), { method: 'PUT', headers: upload.headers, body: bytes });

    return as.files.complete({ id: file.id });
  };

  it('is shown with the workspace, opens for anyone, and can be removed', async () => {
    const { publicUrl: logoUrl } = await picture(t.owner(), true);

    expect(await t.owner().organizations.update({ logoUrl })).toMatchObject({ logoUrl });
    expect(await t.member().organizations.current()).toMatchObject({ logoUrl });
    expect((await t.member().workspaces.list()).organizations).toMatchObject([{ logoUrl }]);
    expect(await (await fetch(t.url(logoUrl ?? ''))).text()).toBe('png');

    // Saving something else keeps it.
    expect(await t.owner().organizations.update({ name: 'Acme' })).toMatchObject({ logoUrl });
    expect(await t.owner().organizations.update({ logoUrl: null })).toMatchObject({
      logoUrl: null,
    });
  });

  it("refuses an address that isn't the organisation's own public picture", async () => {
    const hidden = await picture(t.owner(), false);
    const theirs = await picture(t.other(), true);

    for (const logoUrl of [
      'https://example.com/logo.png',
      `/core/v1/files/public/${hidden.id}`,
      theirs.publicUrl,
    ])
      await expect(t.owner().organizations.update({ logoUrl })).rejects.toMatchObject({
        code: 'INVALID_REFERENCE',
      });
  });

  it('is for those who manage settings', async () => {
    await expect(t.member().organizations.update({ logoUrl: null })).rejects.toMatchObject({
      status: 403,
    });
  });
});
