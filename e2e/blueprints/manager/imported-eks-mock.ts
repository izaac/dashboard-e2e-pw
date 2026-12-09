export const FLEET_DEFAULT = 'fleet-default';

export const MGMT_PROXY_PREFIX = 'k8s/clusters/local/apis/management.cattle.io/v3';

export function provisioningClusterBody(name: string) {
  return {
    type: 'provisioning.cattle.io.cluster',
    metadata: { name, namespace: FLEET_DEFAULT },
    spec: {},
  };
}

export function mockEksStatusPatch(driver: 'imported' | 'EKS') {
  return { status: { driver, provider: 'eks' } };
}

export function mockAksStatusPatch() {
  return { status: { driver: 'AKS', provider: 'aks' } };
}

export function mockAksConfigPatch(displayName: string) {
  return {
    metadata: { labels: { 'provider.cattle.io': 'aks' } },
    spec: { aksConfig: { imported: false, clusterName: displayName, resourceLocation: 'eastus' } },
  };
}

export function mockEksConfigPatch(displayName: string) {
  return {
    metadata: { labels: { 'provider.cattle.io': 'eks' } },
    spec: { eksConfig: { imported: false, displayName, region: 'us-west-1' } },
  };
}
