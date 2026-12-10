import { errors, type Page } from '@playwright/test';
import { test, expect } from '@/support/fixtures';
import { WorkloadsPodsListPagePo } from '@/e2e/po/pages/explorer/workloads-pods.po';
import WelcomeDialogPo from '@/e2e/po/prompts/welcome-dialog.po';
import { BRIEF, EXTENDED } from '@/support/timeouts';

/** The Prime welcome dialog mounts a moment after the list renders, and only on Prime builds */
async function dismissWelcomeDialog(page: Page): Promise<void> {
  const welcome = new WelcomeDialogPo(page);

  try {
    await welcome.self().waitFor({ state: 'visible', timeout: BRIEF });
  } catch (e) {
    if (!(e instanceof errors.TimeoutError)) {
      throw e;
    }

    return;
  }

  await welcome.dismissIfVisible();
}

/** Reads the file a download trigger produces, as text */
async function downloadText(page: Page, trigger: () => Promise<void>): Promise<string> {
  const downloadPromise = page.waitForEvent('download');

  await trigger();

  const stream = await (await downloadPromise).createReadStream();
  let text = '';

  for await (const chunk of stream) {
    text += chunk.toString();
  }

  return text;
}

test.describe('Table views: a shared view removed while open (#19861)', { tag: ['@generic', '@adminUser'] }, () => {
  const stamp = Date.now();
  const podName = `e2e-19861-pod-${stamp}`;
  const viewId = `e2e-19861-view-${stamp}`;
  const viewName = `19861 shared ${stamp}`;
  const tcName = `e2e-19861-shared-${stamp}`;

  let originalTableViews: string | undefined;

  test.beforeAll(async ({ rancherApi }) => {
    const prefs = await rancherApi.getRancherResource('v1', 'userpreferences');

    originalTableViews = prefs.body.data[0]?.data?.['table-views'];

    await rancherApi.createPod('default', podName, 'registry.k8s.io/pause:3.10');
    await rancherApi.expectResourceState(
      'v1',
      'pods',
      `default/${podName}`,
      (resp) => resp.body?.status?.phase === 'Running',
    );

    await rancherApi.createRancherResource('v1', 'ui.cattle.io.tableconfigurations', {
      metadata: { name: tcName, labels: { 'qa-issue': '19861' } },
      spec: {
        type: 'View',
        page: 'pod',
        view: {
          id: viewId,
          name: viewName,
          query: `name:${podName}`,
          columns: ['name'],
        },
      },
    });
  });

  test.afterAll(async ({ rancherApi }) => {
    await rancherApi.setUserPreference({ 'table-views': originalTableViews ?? '{}' });
    await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', tcName, false);
    await rancherApi.deleteRancherResource('v1', 'pods', `default/${podName}`, false);
  });

  test.beforeEach(async ({ login, rancherApi }) => {
    // Every run starts from a user with no saved views or default
    await rancherApi.setUserPreference({ 'table-views': '{}' });
    await login();
  });

  test('falls back to All with no stale filter and no unsaved dot', async ({ page, rancherApi }) => {
    const pods = new WorkloadsPodsListPagePo(page);

    await pods.goTo();
    await dismissWelcomeDialog(page);

    const views = pods.tableViews();

    const table = pods.sortableTable();

    await expect(views.allTab()).toBeVisible();
    await table.checkLoadingIndicatorNotVisible();

    const allBefore = (await views.allTab().textContent())?.trim();
    const allCount = allBefore?.match(/\(\d+\)/)?.[0];
    const allHeaders = await table.headerNames();

    expect(allCount).toBeTruthy();

    await expect(views.tab(viewId)).toBeVisible({ timeout: EXTENDED });
    await views.tab(viewId).click();

    await expect(views.searchInput()).toHaveText(`name:${podName}`);
    await expect(views.unsavedDot()).toHaveCount(0);
    await table.checkLoadingIndicatorNotVisible();
    await expect(table.rowWithName(podName).self()).toBeVisible();

    const sharedHeaders = await table.headerNames();

    expect(sharedHeaders).not.toEqual(allHeaders);

    // Record the live-region text: it is written after a delay and cleared again
    await page.evaluate(() => {
      const announced: string[] = [];

      (window as any).__announced = announced;
      new MutationObserver(() => {
        const text = document.querySelector('#aria-live-announcer')?.textContent?.trim();

        if (text) {
          announced.push(text);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

    // Someone else takes the view away
    await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', tcName, false);

    await expect(views.tab(viewId)).toHaveCount(0);
    await expect(views.allTab()).toHaveAttribute('aria-selected', 'true');
    await expect(views.searchInput()).toHaveText('');
    await expect(views.unsavedDot()).toHaveCount(0);
    await table.checkLoadingIndicatorNotVisible();
    await expect(views.allTab()).toContainText(allCount!);
    await expect(table.rowWithName(podName).self()).toBeVisible();
    await expect.poll(() => table.headerNames()).toEqual(allHeaders);
    await expect
      .poll(() => page.evaluate(() => ((window as any).__announced as string[]).join(' | ')))
      .toContain(`The "${viewName}" view is no longer available. Showing "All".`);
  });

  test('does not pull the list back when the same view id returns', async ({ page, rancherApi }) => {
    const stamp2 = Date.now();
    const viewId2 = `e2e-19861-return-view-${stamp2}`;
    const viewName2 = `19861 return ${stamp2}`;
    const tcName2 = `e2e-19861-return-${stamp2}`;
    const tcName2b = `e2e-19861-return-again-${stamp2}`;
    const specView = {
      type: 'View',
      page: 'pod',
      view: { id: viewId2, name: viewName2, query: `name:${podName}` },
    };

    await rancherApi.createRancherResource('v1', 'ui.cattle.io.tableconfigurations', {
      metadata: { name: tcName2, labels: { 'qa-issue': '19861' } },
      spec: specView,
    });

    try {
      const pods = new WorkloadsPodsListPagePo(page);

      await pods.goTo();
      await dismissWelcomeDialog(page);

      const views = pods.tableViews();

      await expect(views.tab(viewId2)).toBeVisible({ timeout: EXTENDED });
      await views.tab(viewId2).click();
      await expect(views.searchInput()).toHaveText(`name:${podName}`);

      await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', tcName2, false);
      await expect(views.tab(viewId2)).toHaveCount(0);
      await expect(views.allTab()).toHaveAttribute('aria-selected', 'true');

      // The same view id comes back under a new resource name, with no reload
      await rancherApi.createRancherResource('v1', 'ui.cattle.io.tableconfigurations', {
        metadata: { name: tcName2b, labels: { 'qa-issue': '19861' } },
        spec: specView,
      });

      await expect(views.tab(viewId2)).toBeVisible({ timeout: EXTENDED });
      await expect(views.allTab()).toHaveAttribute('aria-selected', 'true');
      await expect(views.searchInput()).toHaveText('');
      await expect(views.unsavedDot()).toHaveCount(0);
    } finally {
      await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', tcName2, false);
      await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', tcName2b, false);
    }
  });

  test('an Export opened on the removed view still exports that view', async ({ page, rancherApi }) => {
    const stamp3 = Date.now();
    const exportViewId = `e2e-19861-export-view-${stamp3}`;
    const exportViewName = `19861 export ${stamp3}`;
    const exportTcName = `e2e-19861-export-${stamp3}`;

    await rancherApi.createRancherResource('v1', 'ui.cattle.io.tableconfigurations', {
      metadata: { name: exportTcName, labels: { 'qa-issue': '19861' } },
      spec: {
        type: 'View',
        page: 'pod',
        view: {
          id: exportViewId,
          name: exportViewName,
          query: `name:${podName}`,
          columns: ['name'],
        },
      },
    });

    try {
      const pods = new WorkloadsPodsListPagePo(page);

      await pods.goTo();
      await dismissWelcomeDialog(page);

      const views = pods.tableViews();
      const table = pods.sortableTable();

      await expect(views.tab(exportViewId)).toBeVisible({ timeout: EXTENDED });
      await views.tab(exportViewId).click();
      await table.checkLoadingIndicatorNotVisible();
      await expect(table.rowWithName(podName).self()).toBeVisible();

      await views.tabMenuButton(exportViewId).click();
      await views.menuExportAll(exportViewId).click();
      await expect(views.exportModal()).toBeVisible();
      await views.exportFormat('CSV').check();
      await expect(views.exportFormat('CSV')).toBeChecked();

      // The view is removed while its export modal is still open
      await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', exportTcName, false);

      const csv = await downloadText(page, () => views.exportDownloadButton().click());
      const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== '');

      // One header line and exactly one data row for the pod
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain(podName);
    } finally {
      await rancherApi.deleteRancherResource('v1', 'ui.cattle.io.tableconfigurations', exportTcName, false);
    }
  });
});
