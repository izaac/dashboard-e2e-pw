import type { Locator } from '@playwright/test';

/**
 * Represents a single row in a sortable table.
 * Wraps a Locator pointing to the <tr> element.
 */
export default class ListRowPo {
  private rowLocator: Locator;

  constructor(rowLocator: Locator) {
    this.rowLocator = rowLocator;
  }

  self(): Locator {
    return this.rowLocator;
  }

  column(index: number): Locator {
    return this.rowLocator.locator(`td`).nth(index);
  }

  actionBtn(): Locator {
    return this.rowLocator.locator('[data-testid*="action-button"]');
  }

  get(selector: string): Locator {
    return this.rowLocator.locator(selector);
  }

  nameLink(): Locator {
    return this.rowLocator.locator('td.col-link-detail a');
  }

  checkbox(): Locator {
    return this.rowLocator.getByRole('checkbox').first();
  }

  badge(): Locator {
    return this.rowLocator.locator('.cluster-badge-icon');
  }

  badgeChip(): Locator {
    return this.badge().locator('.cluster-badge-logo');
  }

  badgeText(): Locator {
    return this.badge().locator('.cluster-badge-logo-text');
  }

  badgeDecoration(): Locator {
    return this.badge().locator('.custom-color-decoration');
  }

  pinBtn(): Locator {
    return this.rowLocator.locator('[data-testid="cluster-row-pin"], .cluster-row-pin');
  }
}
