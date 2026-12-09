/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const styles = readFileSync(resolve('src/styles.css'), 'utf8');

describe('shared compact table styles', () => {
  it('styles Ignite grids, Material tables, and Bootstrap data tables without targeting navigation tables', () => {
    const style = document.createElement('style');
    const container = document.createElement('div');
    style.textContent = styles;
    container.innerHTML = '<igx-grid></igx-grid><mat-table><mat-header-row><mat-header-cell>Header</mat-header-cell></mat-header-row><mat-row><mat-cell>Value</mat-cell></mat-row></mat-table><table class="table"><thead><tr><th>Header</th></tr></thead><tbody><tr><td>Value</td></tr></tbody></table><table class="table"><tbody><tr><td>Navigation</td></tr></tbody></table>';
    document.head.appendChild(style);
    document.body.appendChild(container);
    try {
      const rules = Array.from(style.sheet!.cssRules).filter((rule): rule is CSSStyleRule => 'selectorText' in rule && 'style' in rule);
      const grid = container.querySelector('igx-grid')!;
      expect(rules.some((rule) => grid.matches(rule.selectorText) && rule.style.getPropertyValue('--igx-grid-header-size') === '40px' && rule.style.getPropertyValue('--igx-grid-row-border-color') === '#cbd3dd')).toBe(true);
      const materialCell = container.querySelector('mat-cell')!;
      expect(rules.some((rule) => materialCell.matches(rule.selectorText) && rule.style.borderBottom.includes('1px') && rule.style.alignSelf === 'stretch' && rule.style.padding === '1px 8px')).toBe(true);
      const tables = container.querySelectorAll('table');
      const dataTableRule = rules.find((rule) => rule.selectorText === 'body table.table:has(thead)');
      expect(dataTableRule).toBeDefined();
      expect(tables[0].matches(dataTableRule!.selectorText)).toBe(true);
      expect(tables[1].matches(dataTableRule!.selectorText)).toBe(false);
    } finally {
      container.remove();
      style.remove();
    }
  });
});
