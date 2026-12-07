import fs from 'fs';
import path from 'path';
import type { Locator } from '@playwright/test';
import { test, expect } from '@/support/fixtures';
import type { RancherApi } from '@/support/fixtures/rancher-api';
import { POLL_INTERVAL, VERY_LONG } from '@/support/timeouts';
import HomePagePo from '@/e2e/po/pages/home.po';
import ClusterManagerListPagePo from '@/e2e/po/pages/cluster-manager/cluster-manager-list.po';
import ClusterDashboardPagePo from '@/e2e/po/pages/explorer/cluster-dashboard.po';
import BurgerMenuPo from '@/e2e/po/side-bars/burger-side-menu.po';
import WelcomeDialogPo from '@/e2e/po/prompts/welcome-dialog.po';
import { clusterBadgeDimmingImportedPayload } from '@/e2e/blueprints/manager/cluster-badge-dimming-payloads';

const EVIDENCE_DIR = path.join(__dirname, 'evidence-20010');
const PROV_NS = 'fleet-default';
const UNEXPLORABLE_NAME = `e2e-badge-dimming-${Date.now()}`;
const DIMMED = /(^|\s)disabled(\s|$)/;

// `local` is Active and has no machine pools, the shape that used to be dimmed in both lists.
const EXPLORABLE_NAME = 'local';

function snap(target: Locator, name: string): Promise<Buffer> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  return target.screenshot({ path: path.join(EVIDENCE_DIR, `${name}.png`) });
}

async function ensureUnexplorableCluster(rancherApi: RancherApi): Promise<void> {
  const id = `${PROV_NS}/${UNEXPLORABLE_NAME}`;

  await rancherApi.createRancherResource(
    'v1',
    'provisioning.cattle.io.clusters',
    clusterBadgeDimmingImportedPayload(UNEXPLORABLE_NAME, PROV_NS),
  );

  const linked = await rancherApi.waitForRancherResource(
    'v1',
    'provisioning.cattle.io.clusters',
    id,
    (resp: any) => Boolean(resp.body?.status?.clusterName),
    VERY_LONG / POLL_INTERVAL,
    POLL_INTERVAL,
  );

  expect(linked, 'imported fixture never linked a management cluster').toBe(true);
}

async function deleteUnexplorableCluster(rancherApi: RancherApi): Promise<void> {
  try {
    await rancherApi.deleteClusterAndWait(UNEXPLORABLE_NAME, PROV_NS, 5, 2500);
  } catch (err) {
    console.warn(`[cluster-badge-dimming cleanup] deleteClusterAndWait failed: ${(err as Error)?.message ?? err}`);
    await rancherApi.deleteRancherResource(
      'v1',
      `provisioning.cattle.io.clusters/${PROV_NS}`,
      UNEXPLORABLE_NAME,
      false,
    );
  }
}

test.describe('Cluster badge dimming follows canExplore', { tag: ['@manager', '@adminUser'] }, () => {
  test.beforeAll(async ({ rancherApi }) => {
    test.setTimeout(VERY_LONG * 3);
    await ensureUnexplorableCluster(rancherApi);
  });

  test.afterAll(async ({ rancherApi }) => {
    test.setTimeout(VERY_LONG * 3);
    await deleteUnexplorableCluster(rancherApi);
  });

  test.beforeEach(async ({ login }) => {
    await login();
  });

  test('Home list shows an explorable cluster at full strength with a name link, and a non-explorable one dimmed without', async ({
    page,
  }) => {
    const homePage = new HomePagePo(page);

    await homePage.goTo();
    await new WelcomeDialogPo(page).dismissIfVisible();
    await expect(homePage.list()).toBeVisible();

    await expect(homePage.clusterRowBadgeChip(EXPLORABLE_NAME)).toBeVisible();
    await expect(homePage.clusterRowBadgeChip(EXPLORABLE_NAME)).not.toHaveClass(DIMMED);
    await expect(homePage.clusterRowNameLink(EXPLORABLE_NAME)).toBeVisible();
    await snap(homePage.clusterRow(EXPLORABLE_NAME), 'scenario-01-home-explorable-full-strength');

    await expect(homePage.clusterRowBadgeChip(UNEXPLORABLE_NAME)).toBeVisible();
    await expect(homePage.clusterRowBadgeChip(UNEXPLORABLE_NAME)).toHaveClass(DIMMED);
    await expect(homePage.clusterRowNameLink(UNEXPLORABLE_NAME)).toHaveCount(0);
    await snap(homePage.clusterRow(UNEXPLORABLE_NAME), 'scenario-02-home-unexplorable-dimmed');
  });

  test('Cluster Management list dims the badge and disables Explore on the same rule', async ({ page }) => {
    const clusterList = new ClusterManagerListPagePo(page);

    await clusterList.goTo();
    await clusterList.waitForPage();
    await clusterList.sortableTable().checkLoadingIndicatorNotVisible();
    await new WelcomeDialogPo(page).dismissIfVisible();

    const explorableRow = clusterList.sortableTable().rowWithName(EXPLORABLE_NAME);

    await expect(explorableRow.badgeChip()).toBeVisible();
    await expect(explorableRow.badgeChip()).not.toHaveClass(DIMMED);
    await expect(clusterList.list().explore(EXPLORABLE_NAME)).toBeVisible();
    await snap(explorableRow.self(), 'scenario-03-manager-explorable-full-strength');

    const unexplorableRow = clusterList.sortableTable().rowWithName(UNEXPLORABLE_NAME);

    await expect(unexplorableRow.badgeChip()).toBeVisible();
    await expect(unexplorableRow.badgeChip()).toHaveClass(DIMMED);
    await expect(clusterList.list().exploreDisabled(UNEXPLORABLE_NAME)).toBeDisabled();
    await snap(unexplorableRow.self(), 'scenario-04-manager-unexplorable-dimmed');
  });

  test('Home list badges match the side nav cluster switcher for both clusters', async ({ page, rancherApi }) => {
    const homePage = new HomePagePo(page);
    const burgerMenu = new BurgerMenuPo(page);

    // The side nav only renders `local` and pinned clusters; every other cluster lives in the switcher
    // flyout. Pin the fixture so its chip is in the side nav, then restore the previous pref.
    const prefs = await rancherApi.getRancherResource('v1', 'userpreferences');
    const previousPinned = prefs.body?.data?.[0]?.data?.['pinned-clusters'] ?? '[]';
    const provCluster = await rancherApi.getRancherResource(
      'v1',
      'provisioning.cattle.io.clusters',
      `${PROV_NS}/${UNEXPLORABLE_NAME}`,
    );

    await rancherApi.setUserPreference({ 'pinned-clusters': JSON.stringify([provCluster.body.status.clusterName]) });

    try {
      await homePage.goTo();
      await new WelcomeDialogPo(page).dismissIfVisible();
      await expect(homePage.clusterRowBadgeChip(UNEXPLORABLE_NAME)).toBeVisible();

      await burgerMenu.open();

      await expect(burgerMenu.clusterBadgeChip(EXPLORABLE_NAME)).not.toHaveClass(DIMMED);
      await expect(burgerMenu.clusterBadgeChip(UNEXPLORABLE_NAME)).toHaveClass(DIMMED);
      await snap(burgerMenu.self(), 'scenario-05-side-nav-switcher-badges');

      await burgerMenu.close();
    } finally {
      await rancherApi.setUserPreference({ 'pinned-clusters': previousPinned });
    }
  });

  test('Cluster Appearance dialog previews the side nav badge at full strength for an explorable cluster', async ({
    page,
  }) => {
    const dashboard = new ClusterDashboardPagePo(page, EXPLORABLE_NAME);

    await dashboard.goToAndWait();
    await new WelcomeDialogPo(page).dismissIfVisible();
    await dashboard.customizeAppearanceButton().click();

    const dialog = dashboard.customBadgeDialog();

    await expect(dialog.sideNavPreview()).toBeVisible();
    await expect(dialog.sideNavPreview()).not.toHaveClass(DIMMED);
    await snap(dialog.badgePreview(), 'scenario-06-appearance-dialog-preview');
  });
});

test.describe('Cluster badge dimming as a Standard User', { tag: ['@manager', '@adminUser'] }, () => {
  test('Standard User who owns the cluster sees the same full strength badge in the home list and dialog', async ({
    page,
    login,
    rancherApi,
  }) => {
    const password = 'standard-password';
    const userResp = await rancherApi.createUser({
      username: `badge-dimming-${Date.now()}`,
      globalRole: { role: 'user' },
      clusterRole: { clusterId: 'local', role: 'cluster-owner' },
      password,
    });

    try {
      await login({ username: userResp.body.username, password });

      const homePage = new HomePagePo(page);

      await homePage.goTo();
      await new WelcomeDialogPo(page).dismissIfVisible();

      await expect(homePage.clusterRowBadgeChip(EXPLORABLE_NAME)).toBeVisible();
      await expect(homePage.clusterRowBadgeChip(EXPLORABLE_NAME)).not.toHaveClass(DIMMED);
      await expect(homePage.clusterRowNameLink(EXPLORABLE_NAME)).toBeVisible();
      await snap(homePage.clusterRow(EXPLORABLE_NAME), 'scenario-07-standard-user-home-full-strength');

      const dashboard = new ClusterDashboardPagePo(page, EXPLORABLE_NAME);

      await dashboard.goToAndWait();
      await new WelcomeDialogPo(page).dismissIfVisible();
      await dashboard.customizeAppearanceButton().click();

      const dialog = dashboard.customBadgeDialog();

      await expect(dialog.sideNavPreview()).toBeVisible();
      await expect(dialog.sideNavPreview()).not.toHaveClass(DIMMED);
      await snap(dialog.badgePreview(), 'scenario-08-standard-user-appearance-preview');
    } finally {
      await rancherApi.deleteRancherResource('v1', 'management.cattle.io.users', userResp.body.id, false);
    }
  });
});
