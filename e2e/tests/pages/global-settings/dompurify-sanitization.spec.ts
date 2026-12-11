import type { Page } from '@playwright/test';
import { test, expect } from '@/support/fixtures';
import type { RancherApi } from '@/support/fixtures/rancher-api';
import { BannersPagePo } from '@/e2e/po/pages/global-settings/banners.po';
import HomePagePo from '@/e2e/po/pages/home.po';
import WelcomeDialogPo from '@/e2e/po/prompts/welcome-dialog.po';
import { LONG_TIMEOUT_OPT } from '@/support/timeouts';

/**
 * rancher/dashboard#20093 (backport of the dompurify 3.5.0 bump): the dashboard sanitizes user-editable HTML with
 * DOMPurify and registers two hooks in shell/plugins/clean-html.js (keep `target="_blank"`, add
 * `rel="noopener noreferrer nofollow"`). These checks fail if a bump drops the hooks or lets active markup through.
 *
 * Not covered here: the javascript: Home Link (see home-links.spec.ts), the chart README markdown, the
 * RichTranslation tips line and the tooltips. The last three stay manual, see
 * plans/qa-20093-dompurify-dependency-bumps.md in ui-qa-plans (Scenarios 1, 3 and 6).
 */
const SETTINGS = 'management.cattle.io.settings';
const BANNERS_SETTING = 'ui-banners';
const HEADER_BANNER_SETTING = 'ui-banner-header';
const REL_TOKENS = /^(?=.*\bnoopener\b)(?=.*\bnoreferrer\b)(?=.*\bnofollow\b).*$/;

const runSuffix = Date.now();
const linkLabel = `e2e-20093-link-${runSuffix}`;
const jsLinkLabel = `e2e-20093-js-link-${runSuffix}`;
const bannerLinkUrl = `https://example.com/e2e-20093-${runSuffix}`;
const jsUrl = `javascript:alert('e2e-20093-${runSuffix}')`;

const linkBannerHtml = `<b>${linkLabel}</b> <a href="${bannerLinkUrl}" target="_blank">${linkLabel}</a>`;
const xssBannerHtml =
  `<b>ok-${runSuffix}</b><script>window.__e2e20093 = true;</script>` +
  `<img src="x" onerror="alert('e2e-20093-img')">` +
  `<a href="${jsUrl}">${jsLinkLabel}</a>`;

async function readSettingValue(rancherApi: RancherApi, id: string): Promise<string> {
  const resp = await rancherApi.getRancherResource('v1', SETTINGS, id);

  return resp.body.value ?? '';
}

async function writeSettingValue(rancherApi: RancherApi, id: string, value: string): Promise<void> {
  const resp = await rancherApi.getRancherResource('v1', SETTINGS, id);

  resp.body.value = value;
  await rancherApi.setRancherResource('v1', SETTINGS, id, resp.body);
}

async function showHeaderBannerHtml(rancherApi: RancherApi, html: string): Promise<void> {
  const original = await readSettingValue(rancherApi, BANNERS_SETTING);
  const value = original ? JSON.parse(original) : {};

  value.showHeader = 'true';
  value.bannerHeader = { html, background: '#ddd603', color: '#141419' };
  await writeSettingValue(rancherApi, BANNERS_SETTING, JSON.stringify(value));
}

function collectDialogs(page: Page): string[] {
  const dialogs: string[] = [];

  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });

  return dialogs;
}

test.describe('DOMPurify sanitization of HTML banners (#20093)', { tag: ['@globalSettings', '@adminUser'] }, () => {
  const original = { banners: '', headerBanner: '' };

  test.beforeEach(async ({ rancherApi }) => {
    original.banners = await readSettingValue(rancherApi, BANNERS_SETTING);
    original.headerBanner = await readSettingValue(rancherApi, HEADER_BANNER_SETTING);

    await writeSettingValue(rancherApi, HEADER_BANNER_SETTING, '');
  });

  test.afterEach(async ({ rancherApi }) => {
    await writeSettingValue(rancherApi, BANNERS_SETTING, original.banners);
    await writeSettingValue(rancherApi, HEADER_BANNER_SETTING, original.headerBanner);

    expect(await readSettingValue(rancherApi, BANNERS_SETTING)).toBe(original.banners);
    expect(await readSettingValue(rancherApi, HEADER_BANNER_SETTING)).toBe(original.headerBanner);
  });

  test('HTML banner link keeps target _blank and gains rel noopener noreferrer nofollow', async ({
    page,
    login,
    rancherApi,
  }) => {
    await showHeaderBannerHtml(rancherApi, linkBannerHtml);
    await login();

    const banners = new BannersPagePo(page);

    await new HomePagePo(page).goTo();
    await new WelcomeDialogPo(page).dismissIfVisible();

    const link = banners.headerBannerLinks().filter({ hasText: linkLabel });

    await expect(link).toHaveAttribute('href', bannerLinkUrl, LONG_TIMEOUT_OPT);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', REL_TOKENS);
  });

  test('HTML banner payload is stripped of script, onerror and javascript: links', async ({
    page,
    login,
    rancherApi,
  }) => {
    await showHeaderBannerHtml(rancherApi, xssBannerHtml);
    await login();

    const banners = new BannersPagePo(page);
    const dialogs = collectDialogs(page);

    await new HomePagePo(page).goTo();
    await new WelcomeDialogPo(page).dismissIfVisible();

    await expect(banners.headerBannerContent()).toContainText(`ok-${runSuffix}`, LONG_TIMEOUT_OPT);
    await expect(banners.headerBannerImages()).toHaveCount(1);
    await expect(banners.headerBannerScripts()).toHaveCount(0);
    await expect(banners.headerBannerOnerrorElements()).toHaveCount(0);
    await expect(banners.headerBannerJavascriptLinks()).toHaveCount(0);

    await banners.headerBannerLinks().filter({ hasText: jsLinkLabel }).click();

    expect(dialogs).toEqual([]);
  });
});
