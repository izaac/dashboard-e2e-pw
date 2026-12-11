import type { Page } from '@playwright/test';
import { test, expect } from '@/support/fixtures';
import type { RancherApi } from '@/support/fixtures/rancher-api';
import UserMenuPo from '@/e2e/po/side-bars/user-menu.po';
import { LoginPagePo } from '@/e2e/po/pages/login-page.po';
import SloDialogPo from '@/e2e/po/prompts/slo-dialog.po';
import WelcomeDialogPo from '@/e2e/po/prompts/welcome-dialog.po';
import {
  AUTH_CONFIG_PROXY_PREFIX,
  FAKE_IDP_HOST,
  samlSloAuthConfigBody,
} from '@/e2e/blueprints/auth/saml-slo-authconfig';
import { EXTENDED, LONG, POLL_INTERVAL, timeoutOpt } from '@/support/timeouts';

/**
 * rancher/dashboard#19964: Single Logout (SLO) is offered only for the provider the session signed in through.
 *
 * Covered: users of the local provider logging out while an enabled SAML provider has SLO set to "Allow
 * the user to choose" or forced. They must get a plain Rancher logout, with no prompt, no `all`
 * parameter on the logout request and no visit to the identity provider.
 *
 * Not covered: the SAML user who does get the prompt, the forced redirect to the identity provider and
 * the OpenLDAP user. They need a real sign-in through an identity provider or a directory, so they stay
 * manual, see plans/qa-19964-slo-own-provider-only.md in ui-qa-plans (Scenarios 2 to 5).
 */
const FEATURE_MULTIPLE_AUTH_PROVIDERS = 'multiple-auth-providers';
const AUTH_CONFIGS = 'authconfigs';
const USERS = 'management.cattle.io.users';
const LOGGED_OUT_QUERY = 'logged-out';
const LOGOUT_ENDPOINT = /\/v1\/logout/;
const USER_PASSWORD = 'Slo-e2e-Passw0rd!';
const POLL_RETRIES = LONG / POLL_INTERVAL;

const runSuffix = Date.now();
const samlName = `e2e-19964-saml-${runSuffix}`;
const adminUsername = `e2e-19964-admin-${runSuffix}`;
const standardUsername = `e2e-19964-user-${runSuffix}`;

interface Credentials {
  username: string;
  password: string;
}

interface LogoutTrace {
  logoutRequests: string[];
  idpRequests: string[];
}

async function isFeatureEnabled(rancherApi: RancherApi, feature: string): Promise<boolean> {
  const resp = await rancherApi.getRancherResource('v1', 'management.cattle.io.features', feature, 0);

  return resp.body.spec?.value ?? resp.body.status?.default ?? false;
}

async function setLogoutAllForced(rancherApi: RancherApi, forced: boolean): Promise<void> {
  await rancherApi.patchRancherResource(AUTH_CONFIG_PROXY_PREFIX, AUTH_CONFIGS, samlName, { logoutAllForced: forced });

  const settled = await rancherApi.waitForRancherResource(
    'v1-public',
    'authproviders',
    '',
    (resp) =>
      (resp.body?.data ?? []).some(
        (provider: any) =>
          provider.id === samlName &&
          provider.logoutAllSupported === true &&
          provider.logoutAllEnabled === true &&
          provider.logoutAllForced === forced,
      ),
    POLL_RETRIES,
    POLL_INTERVAL,
  );

  expect(settled, `${samlName} reports SLO supported, enabled and forced=${forced}`).toBe(true);
}

function traceLogout(page: Page): LogoutTrace {
  const trace: LogoutTrace = { logoutRequests: [], idpRequests: [] };

  page.on('request', (request) => {
    if (request.method() === 'POST' && LOGOUT_ENDPOINT.test(request.url())) {
      trace.logoutRequests.push(request.url());
    }

    if (new URL(request.url()).host === FAKE_IDP_HOST) {
      trace.idpRequests.push(request.url());
    }
  });

  return trace;
}

async function loginAsLocalUser(page: Page, user: Credentials): Promise<void> {
  const loginPage = new LoginPagePo(page);

  await page.context().clearCookies();
  await loginPage.goTo('local');
  await expect(loginPage.username().self()).toBeVisible(timeoutOpt(EXTENDED));
  await loginPage.username().set(user.username);
  await loginPage.password().set(user.password);
  await loginPage.submit();
  await expect(page).not.toHaveURL(/\/auth\/login/, timeoutOpt(LONG));
}

async function logInAndLogOut(page: Page, user: Credentials) {
  await loginAsLocalUser(page, user);
  await new WelcomeDialogPo(page).dismissIfVisible();

  const trace = traceLogout(page);

  await new UserMenuPo(page).logOut();

  return trace;
}

async function expectPlainRancherLogout(page: Page, trace: LogoutTrace): Promise<void> {
  await new LoginPagePo(page).waitForPageWithExactUrl(LOGGED_OUT_QUERY);
  await expect(new SloDialogPo(page).onlyRancherButton()).toHaveCount(0);

  expect(trace.logoutRequests.map((url) => new URL(url).search)).toEqual(['']);
  expect(trace.idpRequests).toEqual([]);
}

test.describe(
  'Logout offers Single Logout only for the provider of the session (#19964)',
  { tag: ['@usersAndAuths', '@userMenu', '@adminUser'] },
  () => {
    const userIds: string[] = [];

    test.describe.configure({ mode: 'serial' });

    test.beforeAll(async ({ rancherApi, envMeta }) => {
      test.setTimeout(LONG);

      test.skip(
        !(await isFeatureEnabled(rancherApi, FEATURE_MULTIPLE_AUTH_PROVIDERS)),
        `Needs the ${FEATURE_MULTIPLE_AUTH_PROVIDERS} feature flag, which this spec does not change`,
      );

      await rancherApi.createRancherResource(
        AUTH_CONFIG_PROXY_PREFIX,
        AUTH_CONFIGS,
        samlSloAuthConfigBody(samlName, envMeta.api, false),
      );

      const admin = await rancherApi.createUser(
        { username: adminUsername, password: USER_PASSWORD, globalRole: { role: 'admin' } },
        { createNameOptions: { onlyContext: true } },
      );

      userIds.push(admin.body.id);

      const standard = await rancherApi.createUser(
        { username: standardUsername, password: USER_PASSWORD, globalRole: { role: 'user' } },
        { createNameOptions: { onlyContext: true } },
      );

      userIds.push(standard.body.id);
    });

    test.afterAll(async ({ rancherApi }) => {
      test.setTimeout(LONG);

      await rancherApi.deleteRancherResource(AUTH_CONFIG_PROXY_PREFIX, AUTH_CONFIGS, samlName, false);

      for (const id of userIds) {
        await rancherApi.deleteRancherResource('v1', USERS, id, false);
      }

      await rancherApi.expectResourceGone(
        AUTH_CONFIG_PROXY_PREFIX,
        AUTH_CONFIGS,
        samlName,
        POLL_RETRIES,
        POLL_INTERVAL,
      );
    });

    // eslint-disable-next-line playwright/expect-expect -- expectPlainRancherLogout holds the assertions
    test('local admin logs out plainly while SLO is set to let the user choose', async ({ page, rancherApi }) => {
      await setLogoutAllForced(rancherApi, false);

      const trace = await logInAndLogOut(page, { username: adminUsername, password: USER_PASSWORD });

      await expectPlainRancherLogout(page, trace);
    });

    // eslint-disable-next-line playwright/expect-expect -- expectPlainRancherLogout holds the assertions
    test('local admin logs out plainly while SLO is forced', async ({ page, rancherApi }) => {
      await setLogoutAllForced(rancherApi, true);

      const trace = await logInAndLogOut(page, { username: adminUsername, password: USER_PASSWORD });

      await expectPlainRancherLogout(page, trace);
    });

    // eslint-disable-next-line playwright/expect-expect -- expectPlainRancherLogout holds the assertions
    test('local standard user logs out plainly while SLO is set to let the user choose', async ({
      page,
      rancherApi,
    }) => {
      await setLogoutAllForced(rancherApi, false);

      const trace = await logInAndLogOut(page, { username: standardUsername, password: USER_PASSWORD });

      await expectPlainRancherLogout(page, trace);
    });

    // eslint-disable-next-line playwright/expect-expect -- expectPlainRancherLogout holds the assertions
    test('local standard user logs out plainly while SLO is forced', async ({ page, rancherApi }) => {
      await setLogoutAllForced(rancherApi, true);

      const trace = await logInAndLogOut(page, { username: standardUsername, password: USER_PASSWORD });

      await expectPlainRancherLogout(page, trace);
    });
  },
);
