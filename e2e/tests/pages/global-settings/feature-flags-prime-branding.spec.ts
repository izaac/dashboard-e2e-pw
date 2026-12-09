import { test, expect } from '@/support/fixtures';
import { FeatureFlagsPagePo } from '@/e2e/po/pages/global-settings/feature-flags.po';

test.describe('Feature Flags - Prime branding', { tag: ['@globalSettings', '@adminUser', '@prime'] }, () => {
  test('restart column header uses the Rancher Prime vendor name', async ({ page, login, isPrime }) => {
    test.skip(!isPrime, 'Prime branding is only asserted on Rancher Prime builds');

    await login();

    const featureFlagsPage = new FeatureFlagsPagePo(page);

    await featureFlagsPage.navTo();

    const restartHeader = featureFlagsPage.columnHeader('Restart Rancher');

    await expect(restartHeader).toContainText('Restart Rancher Prime');
    await expect(restartHeader).not.toContainText('Community');
  });

  test('restart column header keeps the Prime name after reload and after navigating away and back', async ({
    page,
    login,
    isPrime,
  }) => {
    test.skip(!isPrime, 'Prime branding is only asserted on Rancher Prime builds');

    await login();

    const featureFlagsPage = new FeatureFlagsPagePo(page);

    await featureFlagsPage.navTo();
    await expect(featureFlagsPage.columnHeader('Restart Rancher')).toContainText('Restart Rancher Prime');

    await page.reload();

    const restartHeaderAfterReload = featureFlagsPage.columnHeader('Restart Rancher');

    await expect(restartHeaderAfterReload).toContainText('Restart Rancher Prime');
    await expect(restartHeaderAfterReload).not.toContainText('Community');

    await featureFlagsPage.navToSideMenuEntryByLabel('Settings');
    await expect(page).toHaveURL(/management\.cattle\.io\.setting$/);

    await featureFlagsPage.navToSideMenuEntryByLabel('Feature Flags');

    const restartHeaderAfterNav = featureFlagsPage.columnHeader('Restart Rancher');

    await expect(restartHeaderAfterNav).toContainText('Restart Rancher Prime');
    await expect(restartHeaderAfterNav).not.toContainText('Community');
  });

  test('restart column header uses the Rancher Community vendor name', async ({ page, login, isPrime }) => {
    test.skip(isPrime, 'Community branding is only asserted on Rancher Community builds');

    await login();

    const featureFlagsPage = new FeatureFlagsPagePo(page);

    await featureFlagsPage.navTo();

    const restartHeader = featureFlagsPage.columnHeader('Restart Rancher');

    await expect(restartHeader).toContainText('Restart Rancher Community');
    await expect(restartHeader).not.toContainText('Prime');
  });

  test('rest of the list columns are unchanged and the restart column follows Description', async ({ page, login }) => {
    await login();

    const featureFlagsPage = new FeatureFlagsPagePo(page);

    await featureFlagsPage.navTo();
    await expect(featureFlagsPage.columnHeader('Restart Rancher')).toBeVisible();

    const names = (await featureFlagsPage.columnHeaderNames()).filter((name) => name !== '');

    // The trailing Actions column renders no header text, so only the labelled columns are compared.
    expect(names).toHaveLength(4);
    expect(names.slice(0, 3)).toEqual(['State', 'Name', 'Description']);
    expect(names[3]).toMatch(/^Restart Rancher (Prime|Community)$/);
  });
});
