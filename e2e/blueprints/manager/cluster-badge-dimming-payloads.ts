export function clusterBadgeDimmingImportedPayload(name: string, namespace: string): object {
  return {
    type: 'provisioning.cattle.io.cluster',
    metadata: { name, namespace },
    spec: {},
  };
}
