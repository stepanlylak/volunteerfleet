import { expect, test } from '@playwright/test';

test('Playwright package is wired', async ({ page }) => {
  await page.setContent('<main><h1>VolunteerFleet E2E</h1></main>');

  await expect(page.getByRole('heading', { name: 'VolunteerFleet E2E' })).toBeVisible();
});
