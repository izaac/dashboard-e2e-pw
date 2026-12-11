export const AUTH_CONFIG_PROXY_PREFIX = 'k8s/clusters/local/apis/management.cattle.io/v3';

export const FAKE_IDP_HOST = 'idp.example.test';

const FAKE_PEM_BODY = 'ZmFrZS1lMmUtZml4dHVyZQ==';

function fakePem(label: string): string {
  return `-----BEGIN ${label}-----\n${FAKE_PEM_BODY}\n-----END ${label}-----`;
}

/** Metadata with a SingleLogoutService, so a build that wrongly starts a Single Logout has somewhere to send the browser. */
export function fakeIdpMetadata(): string {
  return [
    '<?xml version="1.0"?>',
    '<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="e2e-fake-idp">',
    '<md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">',
    `<md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://${FAKE_IDP_HOST}/sso"/>`,
    `<md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://${FAKE_IDP_HOST}/slo"/>`,
    '</md:IDPSSODescriptor>',
    '</md:EntityDescriptor>',
  ].join('');
}

/** An enabled Keycloak SAML auth config that reports Single Logout as supported and enabled. */
export function samlSloAuthConfigBody(name: string, rancherApiHost: string, logoutAllForced: boolean) {
  return {
    apiVersion: 'management.cattle.io/v3',
    kind: 'AuthConfig',
    metadata: { name },
    type: 'keyCloakConfig',
    enabled: true,
    accessMode: 'unrestricted',
    displayNameField: 'displayName',
    userNameField: 'email',
    uidField: 'email',
    groupsField: 'groups',
    entityID: name,
    rancherApiHost,
    spCert: fakePem('CERTIFICATE'),
    spKey: fakePem('PRIVATE KEY'),
    idpMetadataContent: fakeIdpMetadata(),
    logoutAllSupported: true,
    logoutAllEnabled: true,
    logoutAllForced,
  };
}
