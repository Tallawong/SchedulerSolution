export const inputStyles = `
  :host { display: block; }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: 16px; }
  :host igx-input-group:has(label[igxLabel]) input[igxInput] { height: var(--size); min-height: 0; line-height: normal; padding-block-start: var(--_input-top-spacing); padding-block-end: max(0px, calc(var(--_input-bottom-spacing) - 4px)); }
  .date-field { display: flex; flex-direction: column; gap: 4px; }
  .error { color: #a11b1b; }
`;
let nextId = 0;
export function uniqueId(): string { return `ignite-control-${++nextId}`; }
