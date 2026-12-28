import { connectFakeModel } from './assistantPanel';
import { hire } from './employee';
import { expect, expectAccessible, test, unique } from './fixtures';

test.beforeEach(connectFakeModel);

test('a manager hires from a role, then pauses the employee and lets it work again', async ({
  page,
  api,
}) => {
  const name = `Ava ${unique()}`;
  const main = page.getByRole('main');

  await page.goto('/ai-team/new');
  await main.getByRole('radio', { name: 'Support' }).click();
  await main.getByRole('checkbox', { name: 'Tag urgent cases' }).click();
  await main.getByRole('radio', { name: 'Friendly' }).click();
  await expectAccessible(page);
  await main.getByRole('textbox', { name: 'Its name' }).fill(name);
  await main.getByRole('button', { name: `Hire ${name}` }).click();
  await expect(page).toHaveURL(/\/ai-team\/(?!new$)[\w-]+$/);

  const id = new URL(page.url()).pathname.split('/').at(-1) ?? '';

  expect((await api.agents.get({ id })).instructions).toMatch(/urgent[^]*Write warmly/);

  await main.getByRole('button', { name: 'Pause' }).click();
  await expect(main.getByText(`${name} is paused`)).toBeVisible();
  await expectAccessible(page);
  await expect(api.agents.try({ id, text: 'Hello', restart: true })).rejects.toThrow('is paused');

  await page.reload();
  await main.getByRole('button', { name: 'Resume' }).first().click();
  await expect(main.getByText(`${name} is paused`)).toBeHidden();
  await expect.poll(async () => (await api.agents.get({ id })).paused).toBe(false);
});

test('a quick start opens with its task picked, and its draft can be tested before it is on', async ({
  page,
  api,
}) => {
  const { id } = await hire(api, `Max ${unique()}`);
  const main = page.getByRole('main');

  await page.goto(`/ai-team/${id}?tab=workflows`);
  await main.getByRole('button', { name: /Morning brief/ }).click();

  const form = page.getByRole('dialog');

  await expect(form.getByRole('radio', { name: 'Morning brief' })).toBeChecked();
  await expect(form.getByRole('textbox', { name: 'Custom task' })).toBeHidden();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save as draft' }).click();
  await expect(main.getByText('Draft', { exact: true })).toBeVisible();
  await main.getByRole('button', { name: 'Test run' }).click();
  await expect(page.getByText('Morning brief is running')).toBeVisible();
  await expect(main.getByText('Draft', { exact: true })).toBeVisible();
  await expect(main.getByText('1 done')).toBeVisible({ timeout: 20_000 });
});
