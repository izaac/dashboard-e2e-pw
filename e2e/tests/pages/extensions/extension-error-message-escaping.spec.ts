import type { Page } from '@playwright/test';
import { test, expect } from '@/support/fixtures';
import ExtensionsPagePo from '@/e2e/po/pages/extensions.po';
import WelcomeDialogPo from '@/e2e/po/prompts/welcome-dialog.po';
import { LONG, STANDARD } from '@/support/timeouts';

// i18n key whose en-us text contains an apostrophe: "...so we won't load the external version"
const ERROR_KEY = 'plugins.error.developerPkg';
const ERROR_TEXT = "This Extension has been loaded internally, so we won't load the external version";
const TOOLTIP_TEXT = "we won't load the external version";
const ESCAPED_APOSTROPHE = '&#39;';

const PLUGIN_NAME = 'qa-test-plugin';

/**
 * Inject a synthetic loaded extension plus the load error the extension manager sets for an extension
 * shadowed by a built-in one. Catalog repos are not populated in a standalone cluster, so the plugin is
 * added straight into the uiplugins store; it then renders as a card on the Installed tab.
 */
async function injectPlugin(page: Page, name: string, error: string): Promise<void> {
  await page.evaluate(
    ({ name, error }) => {
      const store = (window as any).$globalApp?.$store;

      if (!store) {
        return;
      }

      store.commit('uiplugins/addPlugin', {
        name,
        id: name,
        builtin: false,
        metadata: {
          name,
          version: '1.0.0',
          description: 'QA validation extension',
        },
      });
      store.commit('uiplugins/setError', { name, error });
    },
    { name, error },
  );
}

/** Remove the synthetic extension and clear its error */
async function removePlugin(page: Page, name: string): Promise<void> {
  await page.evaluate(
    ({ name }) => {
      const store = (window as any).$globalApp?.$store;

      if (!store) {
        return;
      }

      store.commit('uiplugins/removePlugin', name);
      store.commit('uiplugins/setError', { name, error: false });
    },
    { name },
  );
}

test.describe('Extensions Error Message Escaping (#19590)', { tag: ['@generic', '@adminUser'] }, () => {
  let extensions: ExtensionsPagePo;

  test.beforeEach(async ({ login, page }) => {
    // Wide viewport so the slide-out detail drawer and its banner text are not wrapped or truncated
    await page.setViewportSize({ width: 1440, height: 900 });
    await login();

    extensions = new ExtensionsPagePo(page);
    await extensions.goTo();
    await new WelcomeDialogPo(page).dismissIfVisible();
    await extensions.waitForTitle();
    await expect(extensions.loading()).toHaveCount(0, { timeout: LONG });

    // The panel snapshots the plugin when opened, so the error must be injected before clicking the card
    await injectPlugin(page, PLUGIN_NAME, ERROR_KEY);
    await extensions.extensionTabInstalledClick();

    await expect(pluginCard()).toBeVisible({ timeout: LONG });
  });

  test.afterEach(async ({ page }) => {
    await removePlugin(page, PLUGIN_NAME);
  });

  const pluginCard = () => extensions.extensionCards().filter({ hasText: PLUGIN_NAME }).first();

  test('extension detail panel banner shows clean punctuation without raw HTML entities', async () => {
    // The panel snapshots the plugin when opened, so the error must be injected before clicking the card (beforeEach)
    await pluginCard().click();

    const details = extensions.extensionDetails();

    await expect(details).toBeVisible({ timeout: STANDARD });

    const banner = extensions.extensionDetailsErrorBanner();

    await expect(banner).toBeVisible({ timeout: STANDARD });
    await expect(banner).toContainText(ERROR_TEXT);
    await expect(banner).not.toContainText(ESCAPED_APOSTROPHE);
    await expect(banner).not.toContainText('won&#39;t');
  });

  test('extension card status tooltip shows clean punctuation without raw HTML entities', async () => {
    const statusIcon = pluginCard()
      .getByTestId(/^item-card-header-status-/)
      .first();

    await expect(statusIcon).toBeVisible({ timeout: STANDARD });
    await statusIcon.hover();

    const tooltip = extensions.extensionCardHeaderStatusTooltip();

    await expect(tooltip).toBeVisible({ timeout: STANDARD });
    await expect(tooltip).toContainText(TOOLTIP_TEXT);
    await expect(tooltip).not.toContainText(ESCAPED_APOSTROPHE);
    await expect(tooltip).not.toContainText('won&#39;t');
  });
});
