import type { Page } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures';

const back = (page: Page) => page.getByRole('link', { name: 'Back', exact: true });

/** The same button on the first page of all, where there is nothing to go back to. */
const noBack = (page: Page) => page.getByRole('button', { name: 'Back', exact: true });

const scrolled = (page: Page) =>
  page
    .getByRole('main')
    .evaluate((main) =>
      Math.max(0, ...[...main.querySelectorAll('*')].map((element) => element.scrollTop)),
    );

test('back leads through records to the list as it was left', async ({ page, api }) => {
  test.setTimeout(60_000);
  const group = `Back${unique()}`;

  await Promise.all(
    Array.from({ length: 40 }, (_, index) =>
      api.customers.create({ firstName: group, lastName: String(index).padStart(2, '0') }),
    ),
  );

  await page.goto(`/contacts/customers?searchValue=${group}`);
  const rows = page.getByRole('button', { name: new RegExp(`Name ${group}`) });

  await expect(rows.first()).toBeVisible();
  await rows.first().hover();
  await page.mouse.wheel(0, 600);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(300);

  const list = page.url();
  const seen: string[] = [];

  for (const lastName of ['20', '22']) {
    await page.getByRole('button', { name: `Name ${group} ${lastName}` }).click();
    await expect(page.getByRole('heading', { name: `${group} ${lastName}` })).toBeVisible();
    seen.push(page.url());
  }

  // Where a row is on the screen: the list may reopen from there, not from its top.
  const place = async () =>
    (await page.getByRole('button', { name: `Name ${group} 22` }).boundingBox())?.y;

  const left = await place();

  await page.getByRole('link', { name: 'Companies', exact: true }).first().click();
  await expect(page).toHaveURL(/\/contacts\/companies/);

  await back(page).click();
  await expect(page).toHaveURL(seen[1] ?? '');
  await expect(page.getByRole('heading', { name: `${group} 22` })).toBeVisible();
  await back(page).click();
  await expect(page).toHaveURL(seen[0] ?? '');
  await expect(page.getByRole('heading', { name: `${group} 20` })).toBeVisible();
  await back(page).click();
  await expect(page).toHaveURL(list);
  // To the pixel, but for the browser's rounding.
  await expect.poll(async () => Math.abs(((await place()) ?? 0) - (left ?? 0))).toBeLessThan(2);
});

test('back goes through settings one page at a time, and Exit settings leaves them', async ({
  page,
}) => {
  await page.goto('/contacts/companies');
  await page.getByRole('button', { name: /settings$/i }).click();

  const visited: string[] = [];

  for (const [name, heading] of [
    ['Team', 'Members'],
    ['Email', 'Email'],
    ['Audit log', 'Audit log'],
  ] as const) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByText(heading, { exact: true }).last()).toBeVisible();
    visited.push(page.url());
  }

  await back(page).click();
  await expect(page).toHaveURL(visited[1] ?? '');
  await back(page).click();
  await expect(page).toHaveURL(visited[0] ?? '');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Exit settings' }).click();
  await expect(page).toHaveURL(/\/contacts\/companies/);
});

test('a page opened from a link goes a level up, never off erxes', async ({ page, api }) => {
  const customer = await api.customers.create({ firstName: `Linked ${unique()}` });

  await page.goto(`/contacts/customers/${customer.id}`);
  await expect(page.getByRole('heading', { name: customer.firstName ?? '' })).toBeVisible();

  // The keyboard presses it too.
  await back(page).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/contacts\/customers$/);

  // As fast as a finger can, and then more: the first page is the end.
  const { x, y } = (await back(page).boundingBox()) ?? { x: 0, y: 0 };

  await page.mouse.click(x + 10, y + 10, { clickCount: 12, delay: 20 });
  await expect(noBack(page)).toBeDisabled();
  await page.mouse.click(x + 10, y + 10, { clickCount: 3 });
  await expect(page).toHaveURL(/\/$/);
});

test('back from Profile opens the page left in the workspace', async ({ page }) => {
  await page.goto('/contacts/companies');
  await expect(back(page)).toBeVisible();
  await page.goto('/profile');
  await back(page).click();
  await expect(page).toHaveURL(/\/contacts\/companies/);
});

test('back asks before it leaves a changed role', async ({ page }) => {
  await page.goto('/settings/roles');
  await page.getByRole('link', { name: 'New role' }).click();
  await page.getByRole('checkbox', { name: 'Can do — See customers and companies' }).click();
  await back(page).click();

  const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'));

  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(/\/settings\/roles\/new$/);
  await back(page).click();
  await ask.getByRole('button', { name: 'Leave' }).click();
  await expect(page).toHaveURL(/\/settings\/roles$/);
});

test('back from a detour returns to the automation with its draft', async ({ page, api }) => {
  const { id } = await api.automations.create({
    name: `Follow-up ${unique()}`,
    definition: {
      trigger: {
        kind: 'date',
        subject: 'customer',
        field: 'birthDate',
        yearly: true,
        offsetDays: 0,
        at: '09:00',
      },
      steps: [
        { id: 'n1', type: 'action', action: 'core.note.add', input: { body: 'Happy birthday' } },
      ],
    },
  });

  await page.goto(`/automations/${id}`);
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  const draft = `Birthday wish ${unique()}`;

  await name.fill(draft);
  await page.getByRole('button', { name: /^When /i }).click();
  await page.getByText('Companies', { exact: true }).click();
  await page.getByRole('link', { name: 'Add a date field' }).click();
  await expect(page).toHaveURL(/\/settings\//);

  // Looking around there keeps the way back.
  await page.getByRole('link', { name: 'Team', exact: true }).click();
  await page.getByRole('link', { name: 'Back to Automations' }).click();
  await expect(page).toHaveURL(new RegExp(`/automations/${id}`));
  await expect(name).toHaveValue(draft);
});

for (const width of [390, 375, 360, 320]) {
  test(`every button of the bar fits a phone ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });

    for (const path of ['/contacts/customers', '/settings/roles', '/profile']) {
      await page.goto(path);
      await expect(back(page)).toBeVisible();

      const bar = page.getByRole('banner').first();

      const boxes = await bar.locator('button:visible, a:visible').evaluateAll((all) =>
        all.map((element) => {
          const { left, right, width: wide, height } = element.getBoundingClientRect();

          return { name: element.ariaLabel ?? element.textContent, left, right, wide, height };
        }),
      );

      for (const box of boxes) {
        expect.soft(box.left, `${path} ${box.name} left`).toBeGreaterThanOrEqual(0);
        expect.soft(box.right, `${path} ${box.name} right`).toBeLessThanOrEqual(width);
        expect
          .soft(Math.min(box.wide, box.height), `${path} ${box.name}`)
          .toBeGreaterThanOrEqual(32);
      }
    }
  });
}
