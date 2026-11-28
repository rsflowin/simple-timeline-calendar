import { expect, test } from '@playwright/test';
import { seed, TODAY } from './helpers.ts';

const doc = (id: string, title: string) =>
  JSON.stringify({
    format: 'timeline-calendar',
    version: 1,
    tags: [],
    tasks: [{ id, title, details: '', start: TODAY, end: TODAY, tagIds: [] }],
  });

test('hiding a calendar hides its tasks, and stays hidden after a reload', async ({ page }) => {
  await seed(page, { default: doc('d1', 'Home task'), work: doc('w1', 'Work task') }, [
    { id: 'default', name: 'Default', color: 'blue', hidden: false },
    { id: 'work', name: 'Work', color: 'green', hidden: false },
  ]);
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00`));
  await page.goto('/');
  const workBar = page.getByRole('button', { name: /^Work task,/ });
  await expect(workBar).toBeVisible();
  await expect(page.getByRole('button', { name: /^Home task,/ })).toBeVisible();

  await page.getByRole('button', { name: 'Calendars' }).click();
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/calendars') && r.request().method() === 'PUT' && r.ok(),
  );
  await page.getByRole('checkbox', { name: 'Show Work' }).uncheck();
  await saved;
  await expect(workBar).toBeHidden();

  await page.reload();
  await expect(page.getByRole('button', { name: /^Home task,/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Work task,/ })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Calendars (1 of 2)' })).toBeVisible();
});
