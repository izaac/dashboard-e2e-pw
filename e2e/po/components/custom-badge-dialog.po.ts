import type { Page, Locator } from '@playwright/test';
import ComponentPo from '@/e2e/po/components/component.po';

export default class CustomBadgeDialogPo extends ComponentPo {
  constructor(page: Page, selector = '[data-testid="card"].prompt-badge') {
    super(page, selector);
  }

  badgePreview(): Locator {
    return this.self().locator('.badge-preview');
  }

  sideNavPreview(): Locator {
    return this.badgePreview().locator('.badge-preview-sidenav .cluster-badge-logo');
  }
}
