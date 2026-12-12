import { test, expect } from '@/support/fixtures';
import type { RancherApi } from '@/support/fixtures/rancher-api';
import ClusterManagerDetailRke2CustomPagePo from '@/e2e/po/detail/provisioning.cattle.io.cluster/cluster-detail-rke2-custom.po';
import ClusterManagerDetailImportedGenericPagePo from '@/e2e/po/detail/provisioning.cattle.io.cluster/cluster-detail-import-generic.po';
import {
  FLEET_DEFAULT,
  CAPI_PROXY_PREFIX,
  LOCAL_STEVE_PREFIX,
  customClusterPayload,
  customMachinePayload,
  capiMachinePayload,
  nodeRefStatusPatch,
  removeFinalizersPatch,
  kubeNodePayload,
} from '@/e2e/blueprints/manager/machine-node-sort-payloads';
import { CLUSTER_SETTLE, EXTRA_LONG } from '@/support/timeouts';

const PROV_CLUSTERS = 'provisioning.cattle.io.clusters';
const runSuffix = Date.now();

const nodeName = (label: string) => `e2e-6297-${runSuffix}-${label}`;

// Name order (a, b, c, d) differs from Node order (c, a, d, b), and a plain string sort would put 10 before 2.
const machineNodes = [
  { suffix: 'a', node: nodeName('bm-node-2') },
  { suffix: 'b', node: nodeName('bm-node-10') },
  { suffix: 'c', node: nodeName('bm-node-1') },
  { suffix: 'd', node: nodeName('bm-node-3') },
];
const machineNodesNaturalOrder = ['bm-node-1', 'bm-node-2', 'bm-node-3', 'bm-node-10'].map(nodeName);
const machineNamesNodeOrder = ['c', 'a', 'd', 'b'].map((suffix) => `custom-${runSuffix}-${suffix}`);

const workerNodes = ['worker-2', 'worker-10', 'worker-1', 'worker-3'].map(nodeName);
const workerNodesNaturalOrder = ['worker-1', 'worker-2', 'worker-3', 'worker-10'].map(nodeName);

async function removeCustomCluster(rancherApi: RancherApi, clusterName: string, machineNames: string[]) {
  for (const name of machineNames) {
    await rancherApi.patchRancherResource(CAPI_PROXY_PREFIX, 'machines', name, removeFinalizersPatch(), false);
    await rancherApi.deleteRancherResource('v1', 'cluster.x-k8s.io.machines', `${FLEET_DEFAULT}/${name}`, false);
    await rancherApi.deleteRancherResource('v1', 'rke.cattle.io.custommachines', `${FLEET_DEFAULT}/${name}`, false);
  }

  await rancherApi.deleteRancherResource('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${clusterName}`, false);
  await rancherApi.expectResourceGone('v1', PROV_CLUSTERS, `${FLEET_DEFAULT}/${clusterName}`, 200);
}

test.describe('Cluster machine tables sort by Node (#6297)', { tag: ['@manager', '@adminUser'] }, () => {
  test.describe('CAPI machine table', () => {
    const clusterName = `e2e-6297-custom-${runSuffix}`;
    const machineNames = machineNodes.map(({ suffix }) => `custom-${runSuffix}-${suffix}`);

    test.beforeAll(async ({ rancherApi }) => {
      test.setTimeout(EXTRA_LONG);

      await rancherApi.createRancherResource('v1', PROV_CLUSTERS, customClusterPayload(clusterName));

      for (const [index, { node }] of machineNodes.entries()) {
        const name = machineNames[index];

        await rancherApi.createRancherResource('v1', 'rke.cattle.io.custommachines', customMachinePayload(name));
        await rancherApi.createRancherResource(
          'v1',
          'cluster.x-k8s.io.machines',
          capiMachinePayload(name, clusterName),
        );
        await rancherApi.patchRancherResource(
          CAPI_PROXY_PREFIX,
          'machines',
          `${name}/status`,
          nodeRefStatusPatch(node),
        );
      }

      const ready = await rancherApi.waitForRancherResource(
        'v1',
        PROV_CLUSTERS,
        `${FLEET_DEFAULT}/${clusterName}`,
        (resp) => !!resp.body.status?.clusterName,
      );

      expect(ready, `management cluster id for ${clusterName}`).toBe(true);
    });

    test.afterAll(async ({ rancherApi }) => {
      test.setTimeout(CLUSTER_SETTLE);

      await removeCustomCluster(rancherApi, clusterName, machineNames);
    });

    test('lists machines by Node in natural order, not by Name', async ({ page, login }) => {
      await login();

      const detail = new ClusterManagerDetailRke2CustomPagePo(page, '_', clusterName);
      const machines = detail.poolsList('machine');
      const table = machines.resourceTable().sortableTable();

      await detail.goTo();
      await detail.waitForPage();

      await expect(machines.nodeNameCells()).toHaveText(machineNodesNaturalOrder);
      await expect(machines.nameCells()).toHaveText(machineNamesNodeOrder);
      await expect(table.sortIconByName('Node', 'down')).toBeVisible();
      await expect(table.sortIconByName('Name', 'down')).toBeHidden();
    });
  });

  test.describe('management node table', () => {
    test.beforeAll(async ({ rancherApi }) => {
      for (const name of workerNodes) {
        await rancherApi.createRancherResource(LOCAL_STEVE_PREFIX, 'nodes', kubeNodePayload(name));
      }
    });

    test.afterAll(async ({ rancherApi }) => {
      for (const name of workerNodes) {
        await rancherApi.deleteRancherResource(LOCAL_STEVE_PREFIX, 'nodes', name, false);
      }
    });

    test('lists nodes by Node in natural order, not by Name', async ({ page, login }) => {
      await login();

      const detail = new ClusterManagerDetailImportedGenericPagePo(page, '_', 'local');
      const nodes = detail.poolsList('node');
      const table = nodes.resourceTable().sortableTable();

      await detail.goTo();
      await detail.waitForPage();

      await expect(nodes.nodeNameCells().filter({ hasText: `e2e-6297-${runSuffix}` })).toHaveText(
        workerNodesNaturalOrder,
      );
      await expect(table.sortIconByName('Node', 'down')).toBeVisible();
      await expect(table.sortIconByName('Name', 'down')).toBeHidden();
    });
  });
});
