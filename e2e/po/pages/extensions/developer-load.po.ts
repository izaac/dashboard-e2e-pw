import type { Locator, Page } from '@playwright/test';
import ComponentPo from '@/e2e/po/components/component.po';

/** Developer Load dialog on the Extensions page */
export default class DeveloperLoadDialogPo extends ComponentPo {
  constructor(page: Page) {
    super(page, '.plugin-install-dialog');
  }

  urlInput(): Locator {
    return this.self().locator('.labeled-input').first().locator('input');
  }

  nameInput(): Locator {
    return this.self().locator('.labeled-input').nth(1).locator('input');
  }

  persistCheckbox(): Locator {
    return this.self().locator('[data-checkbox-ctrl]');
  }

  loadButton(): Locator {
    return this.testId('dev-install-ext-modal-install-btn');
  }

  cancelButton(): Locator {
    return this.testId('dev-install-ext-modal-cancel-btn');
  }

  async fillAndLoad(url: string, moduleName: string, persist = true): Promise<void> {
    await this.urlInput().fill(url);
    await this.nameInput().fill(moduleName);

    if (persist) {
      await this.persistCheckbox().click();
    }

    await this.loadButton().click();
  }
}
