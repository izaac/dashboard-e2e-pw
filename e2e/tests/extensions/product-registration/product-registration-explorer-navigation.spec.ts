import { randomUUID } from 'node:crypto';
import { test, expect } from '@/support/fixtures';
import ExtensionsPagePo from '@/e2e/po/pages/extensions.po';
import DeveloperLoadDialogPo from '@/e2e/po/pages/extensions/developer-load.po';
import ActionMenuPo from '@/e2e/po/components/action-menu.po';
import { ServicesPagePo } from '@/e2e/po/pages/explorer/services.po';
import { SecretsListPagePo } from '@/e2e/po/pages/explorer/secrets.po';
import { ConfigMapsPagePo } from '@/e2e/po/pages/explorer/configmaps.po';
import { WorkloadsPodsListPagePo } from '@/e2e/po/pages/explorer/workloads-pods.po';
import { WorkloadsDeploymentsListPagePo } from '@/e2e/po/pages/explorer/workloads/workloads-deployments.po';
import ClusterManagerListPagePo from '@/e2e/po/pages/cluster-manager/cluster-manager-list.po';
import { ProjectsNamespacesListPagePo } from '@/e2e/po/pages/explorer/projects-namespaces.po';
import type SortableTablePo from '@/e2e/po/components/sortable-table.po';
import { BRIEF, VERY_LONG } from '@/support/timeouts';

const EXTENSION_SERVER_URL = (process.env.EXTENSION_SERVER_URL || '').replace(/\/+$/, '');
const TARGET_RANCHER_PREFIX = 'v2.15.';
const RUN_SUFFIX_LENGTH = 8;
const stamp = randomUUID().slice(0, RUN_SUFFIX_LENGTH);
const NS = `e2e-19678-${stamp}`;
const svcName = `e2e-19678-svc-${stamp}`;
const podName = `e2e-19678-pod-${stamp}`;
const secretName = `e2e-19678-secret-${stamp}`;
const cmName = `e2e-19678-cm-${stamp}`;
const podImage = process.env.IMAGE || 'registry.k8s.io/pause:3.10';

/** Open a row's action menu after filtering the table down to it */
async function rowMenu(table: SortableTablePo, name: string) {
  await table.filter(name);
  await table.checkLoadingIndicatorNotVisible();
  await expect(table.rowElements()).toHaveCount(1);
  await expect(table.rowWithName(name).self()).toBeVisible();

  return table.rowActionMenuOpen(name);
}

test.describe(
  'Extension product registration navigation (#19678)',
  { tag: ['@extensionsCompatibility', '@adminUser'] },
  () => {
    test.describe.configure({ mode: 'serial' });
    test.skip(!EXTENSION_SERVER_URL, 'Set EXTENSION_SERVER_URL to the locally served extension catalog');

    const extensionName = process.env.EXTENSION_NAME || '';
    let extensionModuleName = '';
    let developerLoadCardName = '';
    let extensionUrl = '';
    let extensionLoaded = false;
    let originalPluginDeveloper: unknown;
    let originalWhatsNew: unknown;

    test.beforeAll(async ({ rancherApi }) => {
      const prefs = await rancherApi.getRancherResource('v1', 'userpreferences');
      const data = prefs.body.data[0]?.data ?? {};

      originalPluginDeveloper = data['plugin-developer'];
      originalWhatsNew = data['read-whatsnew'];

      await rancherApi.setUserPreference({ 'plugin-developer': true, 'read-whatsnew': '99.99.99' });
      await rancherApi.createNamespace(NS);

      await rancherApi.createPod(NS, podName, podImage);
      await rancherApi.expectResourceState(
        'v1',
        'pods',
        `${NS}/${podName}`,
        (resp) => resp.body?.status?.phase === 'Running',
      );
      await rancherApi.createService(NS, svcName);
      await rancherApi.createSecret(NS, secretName);
      await rancherApi.createConfigMap(NS, cmName);

      // The catalog must be reachable from both the test process and the browser
      const catalogResponse = await fetch(`${EXTENSION_SERVER_URL}/`);

      if (!catalogResponse.ok) {
        throw new Error(`Extension catalog ${EXTENSION_SERVER_URL} answered ${catalogResponse.status}`);
      }

      const catalog = await catalogResponse.json();
      const entries = Array.isArray(catalog) ? catalog : [catalog];
      const ext = extensionName ? entries.find((entry) => entry.name === extensionName) : entries[0];

      if (!ext) {
        throw new Error(`Extension ${extensionName} not found in ${EXTENSION_SERVER_URL}`);
      }

      extensionModuleName = `${ext.name}-${ext.version}`;
      developerLoadCardName = `${ext.name}-developer-load`;
      extensionUrl = `${EXTENSION_SERVER_URL}/${extensionModuleName}/${ext.main}`;
    });

    test.beforeEach(async ({ login, page, rancherApi }) => {
      const version = (await rancherApi.getRancherVersion()).Version;

      test.skip(
        !String(version).startsWith(TARGET_RANCHER_PREFIX),
        `Targets the dashboard release-2.15 branch, got Rancher ${version}`,
      );

      await login();

      if (extensionLoaded) {
        return;
      }

      const extensionsPo = new ExtensionsPagePo(page);

      await extensionsPo.goTo();
      await extensionsPo.waitForTabs();

      // Idempotent: a previous attempt or run may have loaded it already
      const installed = extensionsPo.extensionCard(developerLoadCardName);
      const installedTab = extensionsPo.extensionTabs.tab('installed');
      let alreadyLoaded = false;

      if (await installedTab.count()) {
        await installedTab.click();
        alreadyLoaded = await installed
          .waitFor({ state: 'visible', timeout: BRIEF })
          .then(() => true)
          .catch(() => false);
      }

      if (!alreadyLoaded) {
        await extensionsPo.extensionMenuToggle();
        await new ActionMenuPo(page).getMenuItem('Developer Load').click();

        const devLoad = new DeveloperLoadDialogPo(page);

        await devLoad.fillAndLoad(extensionUrl, extensionModuleName, true);

        const reload = extensionsPo.extensionReloadBanner();

        await expect(reload).toBeVisible({ timeout: VERY_LONG });

        // The dialog stays up on 2.15 after the load; close it before the banner is clickable
        if (
          await devLoad
            .self()
            .isVisible()
            .catch(() => false)
        ) {
          try {
            await devLoad.cancelButton().click({ timeout: BRIEF });
          } catch {
            // It can close by itself between the check and the click
            await expect(devLoad.self()).toBeHidden();
          }
        }

        await extensionsPo.extensionReloadClick();
        await page.waitForLoadState('domcontentloaded');
      } else {
        await page.reload();
      }

      // Prove the extension actually loaded, not just that the stock UI rendered
      await extensionsPo.goTo();
      await extensionsPo.waitForTabs();
      await expect(installedTab).toHaveCount(1);
      await installedTab.click();
      await expect(installed).toBeVisible({ timeout: VERY_LONG });

      extensionLoaded = true;
    });

    test.afterAll(async ({ rancherApi }) => {
      await rancherApi.setUserPreference({
        'plugin-developer': originalPluginDeveloper ?? false,
        'read-whatsnew': originalWhatsNew ?? '',
      });
      await rancherApi.deleteNamespace([NS]);

      if (extensionModuleName) {
        await rancherApi.deleteRancherResource(
          'v1',
          'catalog.cattle.io.uiplugins',
          `cattle-ui-plugin-system/${extensionModuleName}`,
          false,
        );
      }
    });

    test('Services: Name renders as a link and Edit Config navigates', async ({ page }) => {
      const services = new ServicesPagePo(page);

      await services.goTo();

      const table = services.list().resourceTable().sortableTable();

      await table.filter(svcName);
      await expect(table.rowWithName(svcName).self()).toBeVisible();
      await table.rowWithName(svcName).self().getByRole('link', { name: svcName }).click();
      await expect(page).toHaveURL(new RegExp(`/explorer/service/${NS}/${svcName}(?:$|[?#])`));

      await services.goTo();

      const menu = await rowMenu(table, svcName);

      await menu.getMenuItem('Edit Config').click();
      await expect(page).toHaveURL(new RegExp(`/explorer/service/${NS}/${svcName}(?:$|[?#])`));
    });

    test('Pods: Name renders and Edit Config navigates', async ({ page }) => {
      const pods = new WorkloadsPodsListPagePo(page);

      await pods.goTo();

      const menu = await rowMenu(pods.sortableTable(), podName);

      await menu.getMenuItem('Edit Config').click();
      await expect(page).toHaveURL(new RegExp(`/explorer/pod/${NS}/${podName}(?:$|[?#])`));
    });

    test('Secrets: Name renders and Edit Config navigates', async ({ page }) => {
      const secrets = new SecretsListPagePo(page, 'local');

      await secrets.goTo();

      const menu = await rowMenu(secrets.list().resourceTable().sortableTable(), secretName);

      await menu.getMenuItem('Edit Config').click();
      await expect(page).toHaveURL(new RegExp(`/explorer/secret/${NS}/${secretName}(?:$|[?#])`));
    });

    test('ConfigMaps: Name renders and Edit Config navigates', async ({ page }) => {
      const configMaps = new ConfigMapsPagePo(page);

      await configMaps.goTo();

      const menu = await rowMenu(configMaps.list().resourceTable().sortableTable(), cmName);

      await menu.getMenuItem('Edit Config').click();
      await expect(page).toHaveURL(new RegExp(`/explorer/configmap/${NS}/${cmName}(?:$|[?#])`));
    });

    test('Cluster Management: the local cluster Name link navigates', async ({ page }) => {
      const clusters = new ClusterManagerListPagePo(page, 'local');

      await clusters.goTo();
      await expect(clusters.sortableTable().rowWithName('local').self()).toBeVisible();
      await clusters.clusterLink('local').click();
      await expect(page).toHaveURL(/\/manager\/provisioning\.cattle\.io\.cluster\/[^/]+\/local(?:$|[?#])/);
    });

    test('Projects/Namespaces keeps its own route', async ({ page }) => {
      const projects = new ProjectsNamespacesListPagePo(page);

      await projects.goTo();
      await expect(projects.list().self()).toBeVisible();
      await expect(page).toHaveURL(/\/explorer\/projectsnamespaces(?:$|[?#])/);
    });

    test('a core Explorer page survives a direct reload', async ({ page }) => {
      const deployments = new WorkloadsDeploymentsListPagePo(page);

      await deployments.goTo();
      await expect(deployments.sortableTable()).toBeVisible();
      await expect(page).toHaveURL(/\/explorer\/apps\.deployment(?:$|[?#])/);

      await page.reload();
      await expect(deployments.sortableTable()).toBeVisible();
      await expect(page).toHaveURL(/\/explorer\/apps\.deployment(?:$|[?#])/);
    });
  },
);
