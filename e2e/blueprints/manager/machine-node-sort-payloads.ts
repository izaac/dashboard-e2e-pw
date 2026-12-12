export const FLEET_DEFAULT = 'fleet-default';

export const CAPI_PROXY_PREFIX = `k8s/clusters/local/apis/cluster.x-k8s.io/v1beta2/namespaces/${FLEET_DEFAULT}`;

export const LOCAL_STEVE_PREFIX = 'k8s/clusters/local/v1';

export function customClusterPayload(name: string) {
  return {
    type: 'provisioning.cattle.io.cluster',
    metadata: { name, namespace: FLEET_DEFAULT },
    spec: { kubernetesVersion: 'v1.33.13+rke2r1', rkeConfig: {} },
  };
}

export function customMachinePayload(name: string) {
  return {
    type: 'rke.cattle.io.custommachine',
    metadata: { name, namespace: FLEET_DEFAULT },
  };
}

export function capiMachinePayload(name: string, clusterName: string) {
  return {
    type: 'cluster.x-k8s.io.machine',
    metadata: {
      name,
      namespace: FLEET_DEFAULT,
      labels: { 'cluster.x-k8s.io/cluster-name': clusterName, 'rke.cattle.io/worker-role': 'true' },
    },
    spec: {
      clusterName,
      bootstrap: { dataSecretName: 'none' },
      infrastructureRef: { apiGroup: 'rke.cattle.io', kind: 'CustomMachine', name },
    },
  };
}

/** Machines reach the Node column through `status.nodeRef.name`, which only the status subresource can set. */
export function nodeRefStatusPatch(nodeName: string) {
  return { status: { nodeRef: { name: nodeName } } };
}

export function removeFinalizersPatch() {
  return { metadata: { finalizers: null } };
}

export function kubeNodePayload(name: string) {
  return {
    type: 'node',
    apiVersion: 'v1',
    kind: 'Node',
    metadata: { name },
  };
}
