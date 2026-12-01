import { WorkshopError, evaluateExpression, readRules } from './engine.js';

const fields = { expression: document.querySelector('#expression'), rules: document.querySelector('#rules') };
const output = document.querySelector('[data-output]');
const diagnostic = document.querySelector('[data-diagnostic]');
const errorContext = diagnostic.querySelector('[data-error-context]');
const tokenLine = document.querySelector('[data-tokens]');
const tree = document.querySelector('[data-tree]');
const tally = document.querySelector('[data-test-tally]');
const testRows = [...document.querySelector('[data-cases]').rows];
let currentError;

function describeTree(node) {
  const branch = document.createElement('li');
  const label = document.createElement('code');
  label.textContent = node.label;
  branch.append(label);
  if (node.children) {
    branch.append(' gives ' + node.value);
    const children = document.createElement('ul');
    children.append(...node.children.map(describeTree));
    branch.append(children);
  }
  return branch;
}

function clearDiagnostic() {
  currentError = undefined;
  diagnostic.hidden = true;
  for (const field of Object.values(fields)) field.removeAttribute('aria-invalid');
}

function showDiagnostic(error) {
  currentError = error;
  const field = fields[error.field];
  field.setAttribute('aria-invalid', 'true');
  const source = field.value;
  const startOfLine = source.slice(0, error.start).lastIndexOf('\n') + 1;
  const newline = source.indexOf('\n', error.start);
  const endOfLine = newline < 0 ? source.length : newline;
  const marker = document.createElement('mark');
  marker.textContent = source.slice(error.start, error.end) || '⌃';
  errorContext.replaceChildren(source.slice(startOfLine, error.start), marker, source.slice(error.end, endOfLine));
  output.textContent = error.message;
  output.dataset.state = 'error';
  diagnostic.hidden = false;
}

function run() {
  clearDiagnostic();
  tokenLine.replaceChildren();
  tree.replaceChildren();
  let rules;
  try {
    rules = readRules(fields.rules.value);
    const parsed = evaluateExpression(fields.expression.value, rules);
    output.textContent = String(parsed.tree.value);
    output.dataset.state = 'value';
    const tokens = parsed.tokens.map(({ text }) => {
      const token = document.createElement('code');
      token.dataset.token = /^\d/.test(text) ? 'number' : 'symbol';
      token.textContent = text;
      return token;
    });
    tokenLine.replaceChildren(...tokens);
    const branches = document.createElement('ul');
    branches.append(describeTree(parsed.tree));
    tree.append(branches);
  } catch (error) {
    if (!(error instanceof WorkshopError)) throw error;
    showDiagnostic(error);
  }

  let passed = 0;
  for (const row of testRows) {
    const [input, expected, actual, result] = row.cells;
    if (!rules) {
      actual.textContent = '—';
      result.textContent = 'Not run';
      delete result.dataset.result;
      continue;
    }
    try {
      actual.textContent = String(evaluateExpression(input.textContent, rules).tree.value);
    } catch (error) {
      if (!(error instanceof WorkshopError)) throw error;
      actual.textContent = 'Error';
    }
    const pass = actual.textContent === expected.textContent;
    result.textContent = pass ? 'Pass' : 'Fail';
    result.dataset.result = pass ? 'pass' : 'fail';
    if (pass) passed++;
  }
  tally.textContent = rules ? passed + ' of ' + testRows.length + ' pass' : 'Fix the rules to run the tests';
}

document.querySelector('[data-jump-error]').addEventListener('click', () => {
  if (!currentError) return;
  const field = fields[currentError.field];
  field.focus();
  field.setSelectionRange(currentError.start, currentError.end);
});
document.querySelector('[data-run]').addEventListener('click', run);
document.querySelector('[data-reset]').addEventListener('click', () => {
  for (const field of Object.values(fields)) field.value = field.defaultValue;
  run();
});
for (const field of Object.values(fields)) {
  field.addEventListener('input', () => {
    clearDiagnostic();
    tally.textContent = 'Edits pending';
  });
  field.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      run();
    }
  });
}
for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', () => {
    fields.expression.value = button.dataset.example;
    run();
    output.focus({ preventScroll: true });
    output.scrollIntoView({ block: 'center' });
  });
}
run();
document.querySelector('[data-workbench-actions]').hidden = false;
document.querySelector('[data-transfer-actions]').hidden = false;
