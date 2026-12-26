import type { Browser, CDPSession, Page } from '@playwright/test';
import { expect, expectAccessible, expectAccessibleInBothThemes, test } from './fixtures';
import { OWNER } from './owner';

const passkeysOn = async (browser: CDPSession, authenticatorId: string) =>
  (await browser.send('WebAuthn.getCredentials', { authenticatorId })).credentials;

type HeldPasskey = Awaited<ReturnType<typeof passkeysOn>>[number];

/** Chromium's own make-believe device, which holds passkeys and touches itself. */
const plugIn = async (page: Page) => {
  const browser = await page.context().newCDPSession(page);

  await browser.send('WebAuthn.enable');

  const { authenticatorId } = await browser.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  return {
    /** Whether the finger, face or PIN is theirs. */
    recognises: (isUserVerified: boolean) =>
      browser.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified }),
    passkeys: () => passkeysOn(browser, authenticatorId),
    hold: (credential: HeldPasskey) =>
      browser.send('WebAuthn.addCredential', { authenticatorId, credential }),
  };
};

type Device = Awaited<ReturnType<typeof plugIn>>;

/**
 * The sign-in page on another browser, whose device has the same passkeys. It picks one as soon
 * as the email box offers them, so a browser that offers none there shows what the button does.
 */
const elsewhere = async (browser: Browser, device: Device, offers: boolean) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const other = await plugIn(page);

  if (!offers) {
    await page.addInitScript(() => {
      PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
    });
  }

  for (const credential of await device.passkeys()) await other.hold(credential);

  await page.goto('/');

  return { page, device: other };
};

/** The workspace a person lands in once they are signed in. */
const WORKSPACE = /\/o\/\w+/;

test('a person adds a passkey, signs in with it and removes it', async ({ page, browser }) => {
  // Five browsers, one after another.
  test.slow();

  const device = await plugIn(page);

  await page.goto('/profile/security');
  await page.getByRole('button', { name: 'Add a passkey' }).click();

  const dialog = page.getByRole('dialog');

  await dialog.getByLabel('Password', { exact: true }).fill(OWNER.password);
  await dialog.getByRole('button', { name: 'Confirm' }).click();

  const passkey = page.getByRole('button', { name: 'Windows', exact: true });

  await expect(passkey).toBeVisible();
  expect(await device.passkeys()).toHaveLength(1);

  await test.step('its name is theirs to choose', async () => {
    await passkey.click();
    await expectAccessibleInBothThemes(page);
    await dialog.getByLabel('Name').fill('Work laptop');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Work laptop' })).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  await test.step('a finger it does not know changes nothing', async () => {
    const other = await elsewhere(browser, device, false);
    const use = other.page.getByRole('button', { name: 'Use a passkey' });
    const email = other.page.getByRole('textbox', { name: 'Email' });

    await email.fill('somebody@e2e.test');
    await expectAccessible(other.page);
    await other.device.recognises(false);
    await use.click();
    await expect(use).toBeEnabled();
    await expect(email).toHaveValue('somebody@e2e.test');
    await expect(other.page.getByRole('alert')).toHaveCount(0);
    await other.page.context().close();
  });

  await test.step('the button signs in', async () => {
    const other = await elsewhere(browser, device, false);

    await other.page.getByRole('button', { name: 'Use a passkey' }).click();
    await expect(other.page).toHaveURL(WORKSPACE);
    await other.page.context().close();
  });

  await test.step('the email box offers it by itself', async () => {
    const other = await elsewhere(browser, device, true);

    await expect(other.page).toHaveURL(WORKSPACE);

    await other.page.goto('/profile/security');
    await other.page.getByRole('button', { name: 'Work laptop' }).click();
    await other.page.getByRole('button', { name: 'Remove', exact: true }).click();
    await other.page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();

    // To confirm it is them, the passkey comes first.
    await other.page.getByRole('button', { name: 'Use a passkey' }).click();
    await expect(other.page.getByRole('button', { name: 'Work laptop' })).toHaveCount(0);
    await expect(other.page.getByText('Passkey removed')).toBeVisible();
    await other.page.context().close();
  });

  await test.step('it signs in no more', async () => {
    const other = await elsewhere(browser, device, false);

    await other.page.getByRole('button', { name: 'Use a passkey' }).click();
    await expect(other.page.getByRole('alert')).toHaveText("That passkey doesn't work here");
    await expect(other.page.getByRole('textbox', { name: 'Email' })).toBeVisible();
  });
});
