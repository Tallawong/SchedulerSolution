/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inputStyles } from './app/core/ignite-controls/control-styles';

const styles = readFileSync(resolve('src/styles.css'), 'utf8');
const workflowStyles = readFileSync(resolve('src/app/core/styles/ignite-workflows.css'), 'utf8');
const editStyles = readFileSync(resolve('src/app/ignite-ui/ignite-edit-account-component/ignite-edit-account.component.css'), 'utf8');

describe('shared input alignment', () => {
  it('does not apply native input sizing to Ignite text, date, and time inputs', () => {
    const style = document.createElement('style');
    const container = document.createElement('div');
    style.textContent = styles;
    container.innerHTML = '<igx-input-group><input type="text"><input type="date"><input type="time"></igx-input-group><input type="text">';
    document.head.appendChild(style);
    document.body.appendChild(container);
    try {
      const rules = Array.from(style.sheet!.cssRules).filter((rule): rule is CSSStyleRule => 'selectorText' in rule && 'style' in rule);
      const sizingRules = rules.filter((rule) => rule.style.getPropertyValue('padding-block') === 'var(--app-control-padding-y)');
      expect(sizingRules.length).toBeGreaterThan(0);
      const inputs = container.querySelectorAll('input');
      for (const input of Array.from(inputs).slice(0, 3)) {
        expect(sizingRules.some((rule) => input.matches(rule.selectorText))).toBe(false);
      }
      expect(sizingRules.some((rule) => inputs[3].matches(rule.selectorText))).toBe(true);
    } finally {
      container.remove();
      style.remove();
    }
  });

  it('does not add local top padding to outlined Ignite inputs', () => {
    expect(workflowStyles).not.toMatch(/padding-block:\s*18px\s+2px/);
    expect(workflowStyles).not.toContain('--_input-top-spacing');
    expect(editStyles).not.toContain('--_input-top-spacing');
    expect(inputStyles).not.toContain('--_input-top-spacing');
  });
});
