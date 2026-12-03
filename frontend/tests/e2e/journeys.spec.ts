// T090: three journeys against the built workbench and the real backend (synthetic oracle model, fixed clock).
import { expect, test, type Page } from '@playwright/test';

const chooseRole = async (page: Page, role: string): Promise<void> => {
  await page.goto('/');
  await page.getByLabel('Signed-in role (development simulation)').selectOption(role);
  await expect(page.getByTestId('kpi-total-active')).toBeVisible();
};

const openCase = async (page: Page, id: string): Promise<void> => {
  await page.getByLabel('Case or customer id starts with').fill(id);
  await page.getByRole('link', { name: id, exact: true }).click();
  await expect(page.getByTestId('case-title')).toContainText(id);
};

test('1. A Manager views an STP case: dispatched, straight-through, £60.00, valid audit chain', async ({
  page,
}) => {
  await chooseRole(page, 'MANAGER');
  for (const k of ['total-active', 'in-flight', 'p1-breach', 'avg-redress', 'stp-rate'])
    await expect(page.getByTestId(`kpi-${k}`)).toBeVisible();

  await openCase(page, 'CMP-GOLD-0412');
  await expect(page.getByTestId('case-title')).toContainText('Dispatched');
  await expect(page.getByTestId('case-title')).toContainText('STP');
  await expect(page.getByTestId('banner-vulnerable')).toHaveCount(0);

  // Monitor: composite confidence, all eight gate conditions.
  await expect(page.getByTestId('composite')).toBeVisible();
  for (const g of ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'])
    await expect(page.getByTestId(`gate-${g}`)).toBeVisible();

  await page.getByRole('tab', { name: 'Policy and redress' }).click();
  await expect(page.getByTestId('total-redress')).toHaveText('£60.00');

  await page.getByRole('tab', { name: 'Audit Trail' }).click();
  await expect(page.getByTestId('chain-status')).toContainText('Hash chain valid');

  await page.getByRole('tab', { name: 'Human Validation Panel' }).click();
  await expect(page.getByTestId('panel-closed')).toBeVisible();
});

test('2. A Team Lead approves the vulnerable case; the banner has no dismiss control and stays after dispatch', async ({
  page,
}) => {
  await chooseRole(page, 'TEAM_LEAD');
  await openCase(page, 'CMP-GOLD-0094');

  const banner = page.getByTestId('banner-vulnerable');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Vulnerable customer');
  await expect(page.getByRole('region', { name: 'Safety guardrails' }).getByRole('button')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Human Validation Panel' }).click();
  await page.getByRole('button', { name: 'Approve and dispatch' }).click();
  await expect(page.getByTestId('case-title')).toContainText('Dispatched');
  await expect(banner).toBeVisible();

  await page.getByRole('tab', { name: 'Audit Trail' }).click();
  await expect(page.getByRole('cell', { name: 'HUMAN_APPROVED' })).toBeVisible();
  await expect(page.getByTestId('chain-status')).toContainText('Hash chain valid');
});

test('3. An Analyst is refused on a Manager-level case and the message names the required authority', async ({
  page,
}) => {
  await chooseRole(page, 'ANALYST');
  await openCase(page, 'CMP-GOLD-1189');
  await page.getByRole('tab', { name: 'Human Validation Panel' }).click();

  // Convenience only: the control is hidden below the required authority.
  await expect(page.getByRole('button', { name: 'Approve and dispatch' })).toHaveCount(0);
  await expect(page.getByTestId('approve-hidden')).toContainText('Manager');

  // The server is the control: the same action sent directly is refused and names the authority.
  const r = await page.request.post('/api/reviews/CMP-GOLD-1189/approve', { data: {} });
  expect(r.status()).toBe(403);
  expect(await r.json()).toEqual({ error: 'INSUFFICIENT_AUTHORITY', required_authority: 'MANAGER' });
});
