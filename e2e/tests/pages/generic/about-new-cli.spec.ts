import { test, expect } from '@/support/fixtures';
import AboutPagePo from '@/e2e/po/pages/about.po';

test.describe('About Page New CLI Section (#19704)', { tag: ['@generic', '@adminUser'] }, () => {
  test.beforeEach(async ({ login }) => {
    await login();
  });

  test('shows New CLI section with New badge and legacy rename', async ({ page }) => {
    const aboutPage = new AboutPagePo(page);

    await aboutPage.goTo();
    await aboutPage.waitForPage();

    await expect(page.getByText('Rancher CLI (legacy)')).toBeVisible();
    await expect(page.getByText(/deprecat/i).first()).toBeVisible();

    const newHeading = page.getByText('New Rancher CLI (AI & Agent Edition)');

    await expect(newHeading).toBeVisible();
    await expect(aboutPage.newBadge()).toBeVisible();
    await expect(
      page.getByText('The intelligent CLI built for AI, AI agents and autonomous Kubernetes.'),
    ).toBeVisible();
  });

  test('GitHub link targets rancher/rancher-cli and opens in a new tab', async ({ page }) => {
    const aboutPage = new AboutPagePo(page);

    await aboutPage.goTo();
    await aboutPage.waitForPage();

    const link = page.getByTestId('about__new_cli_github_link');

    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', 'https://github.com/rancher/rancher-cli');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toContainText('View on GitHub (rancher/rancher-cli)');
  });
});
