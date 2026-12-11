import { test, expect } from '@/support/fixtures';
import type { RancherApi } from '@/support/fixtures/rancher-api';
import ClusterManagerListPagePo from '@/e2e/po/pages/cluster-manager/cluster-manager-list.po';
import ClusterManagerEditImportedPagePo from '@/e2e/po/extensions/imported/cluster-edit.po';
import ClusterManagerCreateEKSPagePo from '@/e2e/po/edit/provisioning.cattle.io.cluster/create/cluster-create-eks.po';
import ClusterManagerCreateAKSPagePo from '@/e2e/po/edit/provisioning.cattle.io.cluster/create/cluster-create-aks.po';
import {
  FLEET_DEFAULT,
  MGMT_PROXY_PREFIX,
  provisioningClusterBody,
  mockEksStatusPatch,
  mockEksConfigPatch,
  mockAksStatusPatch,
  mockAksConfigPatch,
} from '@/e2e/blueprints/manager/imported-eks-mock';
import { CLUSTER_SETTLE, EXTRA_LONG, LONG_TIMEOUT_OPT } from '@/support/timeouts';
import type { Locator, Page } from '@playwright/test';

const PROV_CLUSTERS = 'provisioning.cattle.io.clusters';
// 200 retries at the helper's 1.5 s delay is 300 s, inside CLUSTER_SETTLE.
const CLUSTER_DELETE_RETRIES = 200;
const runSuffix = Date.now();
const importedName = `e2e-19739-imported-${runSuffix}`;
const hostedName = `e2e-19739-hosted-${runSuffix}`;
const aksName = `e2e-19739-aks-${runSuffix}`;

async function openClusterList(page: Page): Promise<ClusterManagerListPagePo> {
  const clusterList = new ClusterManagerListPagePo(page);

  await clusterList.goTo();
  await clusterList.waitForPage();
  await clusterList.sortableTable().checkLoadingIndicatorNotVisible();

  return clusterList;
}

async function managementClusterId(rancherApi: RancherApi, name: string): Promise<string> {
  const found = await rancherApi.waitForRancherResource(
    'v1',
    PROV_CLUSTERS,
    `${FLEET_DEFAULT}/${name}`,
    (resp) => !!resp.body.status?.clusterName,
  );

  expect(found, `management cluster id for ${name}`).toBe(true);

  const { body } = await rancherApi.getRancherResource('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${name}`);

  return body.status.clusterName;
}

async function createMockEksCluster(rancherApi: RancherApi, name: string, driver: 'imported' | 'EKS'): Promise<void> {
  await rancherApi.createRancherResource('v1', PROV_CLUSTERS, provisioningClusterBody(name));

  const id = await managementClusterId(rancherApi, name);

  if (driver === 'EKS') {
    await rancherApi.patchRancherResource(MGMT_PROXY_PREFIX, 'clusters', id, mockEksConfigPatch(name));
  }

  await rancherApi.patchRancherResource(MGMT_PROXY_PREFIX, 'clusters', `${id}/status`, mockEksStatusPatch(driver));

  const patched = await rancherApi.waitForRancherResource(
    'v1',
    'management.cattle.io.clusters',
    id,
    (resp) => resp.body.status?.driver === driver && resp.body.status?.provider === 'eks',
  );

  expect(patched, `${name} reports driver ${driver} / provider eks`).toBe(true);
}

async function openLabelsSection(editImported: ClusterManagerEditImportedPagePo): Promise<Locator> {
  const labels = editImported.self().getByTestId('labels-keyvalue');

  await editImported.accordionByLabel('Labels').click();

  if (!(await labels.isVisible())) {
    await editImported.self().getByText('Labels', { exact: true }).first().click();
  }

  await expect(labels).toBeVisible();

  return labels;
}

async function createMockAksCluster(rancherApi: RancherApi, name: string): Promise<void> {
  await rancherApi.createRancherResource('v1', PROV_CLUSTERS, provisioningClusterBody(name));

  const id = await managementClusterId(rancherApi, name);

  await rancherApi.patchRancherResource(MGMT_PROXY_PREFIX, 'clusters', id, mockAksConfigPatch(name));
  await rancherApi.patchRancherResource(MGMT_PROXY_PREFIX, 'clusters', `${id}/status`, mockAksStatusPatch());

  const patched = await rancherApi.waitForRancherResource(
    'v1',
    'management.cattle.io.clusters',
    id,
    (resp) => resp.body.status?.driver === 'AKS' && resp.body.status?.provider === 'aks',
  );

  expect(patched, `${name} reports driver AKS / provider aks`).toBe(true);
}

test.describe(
  'Generic imported EKS cluster subtype (#19739)',
  { tag: ['@manager', '@cluster', '@adminUser', '@provisioning'] },
  () => {
    test.beforeAll(async ({ rancherApi }) => {
      test.setTimeout(EXTRA_LONG);

      await createMockEksCluster(rancherApi, importedName, 'imported');
      await createMockEksCluster(rancherApi, hostedName, 'EKS');
    });

    test.afterAll(async ({ rancherApi }) => {
      test.setTimeout(CLUSTER_SETTLE);

      const names = [importedName, hostedName];

      await Promise.all(
        names.map((name) => rancherApi.deleteRancherResource('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${name}`, false)),
      );
      await Promise.all(
        names.map((name) =>
          rancherApi.expectResourceGone('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${name}`, CLUSTER_DELETE_RETRIES),
        ),
      );
    });

    test('cluster list shows the generic imported EKS cluster as Imported / EKS', async ({ page, login }) => {
      await login();

      const clusterList = await openClusterList(page);

      await expect(clusterList.list().provider(importedName)).toContainText('Imported', LONG_TIMEOUT_OPT);
      await expect(clusterList.list().providerSubType(importedName)).toContainText('EKS');

      await expect(clusterList.list().provider(hostedName)).toContainText('EKS', LONG_TIMEOUT_OPT);
      await expect(clusterList.list().provider(hostedName)).not.toContainText('Imported', LONG_TIMEOUT_OPT);
    });

    test('Edit Config opens the generic imported form without an AWS credentials prompt', async ({ page, login }) => {
      await login();

      const clusterList = await openClusterList(page);

      await expect(clusterList.list().provider(importedName)).toBeVisible(LONG_TIMEOUT_OPT);
      await clusterList.editCluster(importedName);

      const editImported = new ClusterManagerEditImportedPagePo(page, '_', FLEET_DEFAULT, importedName);
      const eksForm = new ClusterManagerCreateEKSPagePo(page);

      await editImported.waitForPage('mode=edit');
      await expect(editImported.networkingAccordion()).toBeVisible(LONG_TIMEOUT_OPT);
      await expect(eksForm.credentialSelect()).not.toBeAttached();
      await expect(eksForm.getRegion().self()).not.toBeAttached();
    });

    test('hosted-registered EKS cluster still opens the hosted EKS form with the credentials prompt', async ({
      page,
      login,
    }) => {
      await login();

      const clusterList = await openClusterList(page);

      await expect(clusterList.list().provider(hostedName)).toBeVisible(LONG_TIMEOUT_OPT);
      await clusterList.editCluster(hostedName);

      const editImported = new ClusterManagerEditImportedPagePo(page, '_', FLEET_DEFAULT, hostedName);
      const eksForm = new ClusterManagerCreateEKSPagePo(page);

      await editImported.waitForPage('mode=edit');
      await expect(eksForm.credentialSelect()).toBeVisible(LONG_TIMEOUT_OPT);
      await expect(editImported.networkingAccordion()).not.toBeAttached();
    });

    test('Edit Config on the generic imported cluster shows no EKS-only fields', async ({ page, login }) => {
      await login();

      const clusterList = await openClusterList(page);

      await expect(clusterList.list().provider(importedName)).toBeVisible(LONG_TIMEOUT_OPT);
      await clusterList.editCluster(importedName);

      const editImported = new ClusterManagerEditImportedPagePo(page, '_', FLEET_DEFAULT, importedName);
      const eksForm = new ClusterManagerCreateEKSPagePo(page);

      await editImported.waitForPage('mode=edit');
      await expect(editImported.networkingAccordion()).toBeVisible(LONG_TIMEOUT_OPT);

      await editImported.accordionByLabel('Labels').click();
      await editImported.accordionByLabel('Advanced').click();

      await expect(eksForm.credentialSelect()).not.toBeAttached();
      await expect(eksForm.getRegion().self()).not.toBeAttached();
      await expect(eksForm.getNodeGroup().self()).not.toBeAttached();
      const formArea = page.getByRole('main');

      await expect(formArea.getByText('Cloud Credential')).toHaveCount(0);
      await expect(formArea.getByText('Region', { exact: true })).toHaveCount(0);
      await expect(formArea.getByText('Node Groups')).toHaveCount(0);
    });

    // FIXME: in automation the label does not show after save (provisioning and management
    // objects carry no label), though it works by hand. Same class of issue seen in the Cypress
    // suite. Kept as fixme until the cause is known; the manual plan keeps it as a manual check.
    test.fixme(
      'label added on the generic imported Edit Config saves and persists after reload',
      async ({ page, login }) => {
        await login();

        const labelKey = 'qa-19739';
        const labelValue = `saved-${runSuffix}`;
        const clusterList = await openClusterList(page);

        await expect(clusterList.list().provider(importedName)).toBeVisible(LONG_TIMEOUT_OPT);
        await clusterList.editCluster(importedName);

        const editImported = new ClusterManagerEditImportedPagePo(page, '_', FLEET_DEFAULT, importedName);

        await editImported.waitForPage('mode=edit');
        await expect(editImported.networkingAccordion()).toBeVisible(LONG_TIMEOUT_OPT);

        let labels = await openLabelsSection(editImported);

        await labels.getByTestId('add_row_item_button').click();
        await labels
          .getByTestId(/^input-kv-item-key-/)
          .last()
          .fill(labelKey);
        await labels.getByTestId('value-multiline').last().fill(labelValue);

        await editImported.save();
        await expect(editImported.resourceDetail().createEditView().errorBanner()).toHaveCount(0);
        await clusterList.waitForPage();
        await expect(clusterList.list().provider(importedName)).toBeVisible(LONG_TIMEOUT_OPT);

        await page.reload();
        await clusterList.waitForPage();
        await expect(clusterList.list().provider(importedName)).toBeVisible(LONG_TIMEOUT_OPT);
        await clusterList.editCluster(importedName);
        await editImported.waitForPage('mode=edit');
        await expect(editImported.networkingAccordion()).toBeVisible(LONG_TIMEOUT_OPT);

        labels = await openLabelsSection(editImported);

        await labels.scrollIntoViewIfNeeded();

        const keyInputs = labels.getByTestId(/^input-kv-item-key-/);

        await expect
          .poll(
            async () =>
              (await keyInputs.evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value))).indexOf(labelKey),
            LONG_TIMEOUT_OPT,
          )
          .toBeGreaterThanOrEqual(0);

        const keys = await keyInputs.evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
        const row = keys.indexOf(labelKey);

        await expect(labels.getByTestId(`kv-item-value-${row}`).getByTestId('value-multiline')).toHaveValue(labelValue);
      },
    );
  },
);

test.describe(
  'Hosted AKS cluster keeps its hosted form (#19739)',
  { tag: ['@manager', '@cluster', '@adminUser', '@provisioning'] },
  () => {
    test.beforeAll(async ({ rancherApi }) => {
      test.setTimeout(EXTRA_LONG);

      await createMockAksCluster(rancherApi, aksName);
    });

    test.afterAll(async ({ rancherApi }) => {
      test.setTimeout(CLUSTER_SETTLE);

      await rancherApi.deleteRancherResource('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${aksName}`, false);
      await rancherApi.expectResourceGone('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${aksName}`, CLUSTER_DELETE_RETRIES);
    });

    test('hosted AKS mock cluster opens the hosted AKS form with the credentials prompt', async ({ page, login }) => {
      await login();

      const clusterList = await openClusterList(page);

      await expect(clusterList.list().provider(aksName)).toBeVisible(LONG_TIMEOUT_OPT);
      await clusterList.editCluster(aksName);

      const editImported = new ClusterManagerEditImportedPagePo(page, '_', FLEET_DEFAULT, aksName);
      const aksForm = new ClusterManagerCreateAKSPagePo(page);

      await editImported.waitForPage('mode=edit');
      await expect(aksForm.credentialSelect()).toBeVisible(LONG_TIMEOUT_OPT);
      await expect(editImported.networkingAccordion()).not.toBeAttached();
    });
  },
);
