import { expect, test } from '@playwright/test';

test('QEEG keeps the browser-only state usable across Windows desktop sizes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'QEEG Brain Mapping', exact: true }).click();
  const workspace = page.getByRole('region', { name: 'QEEG Brain Mapping', exact: true });
  await expect(workspace.getByRole('status')).toHaveText('Open the Windows desktop app to process cleaned recordings.');
  await expect(workspace.getByRole('button', { name: 'Open completed batch' })).toBeDisabled();
  await expect(workspace.getByText(/validated reference required/i)).toBeVisible();
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(workspace.getByRole('heading', { name: 'Figures and channel power' })).toBeVisible();
    expect(await workspace.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  }
});
