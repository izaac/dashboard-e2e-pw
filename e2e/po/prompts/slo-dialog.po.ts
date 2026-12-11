import type { Page, Locator } from '@playwright/test';
import ComponentPo from '@/e2e/po/components/component.po';

/** The "Log out" prompt that asks whether to also log out of the identity provider (Single Logout). */
export default class SloDialogPo extends ComponentPo {
  constructor(page: Page) {
    super(page, '.modal-container');
  }

  onlyRancherButton(): Locator {
    return this.self().getByRole('button', { name: 'Only log out of Rancher' });
  }
}
