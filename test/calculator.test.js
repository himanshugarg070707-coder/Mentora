import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkshopError, evaluateExpression, readRules } from '../demo/calculator/engine.js';

const starter = '+ = 10\n- = 10\n* = 10\n/ = 10';
const fixed = readRules('+ = 10\n- = 10\n* = 20\n/ = 20');

test('reading operator edits changes both the calculator result and its grouping', () => {
  const before = evaluateExpression('2 + 3 * 4', readRules(starter)).tree;
  assert.equal(before.value, 20);
  assert.equal(before.label, '*');
  assert.equal(before.children[0].value, 5);

  const after = evaluateExpression('2 + 3 * 4', fixed).tree;
  assert.equal(after.value, 14);
  assert.equal(after.label, '+');
  assert.equal(after.children[1].value, 12);
  assert.equal(evaluateExpression('(2 + 3) * 4', fixed).tree.value, 20);
  assert.equal(evaluateExpression('18 / (2 + 1) * 2', fixed).tree.value, 12);
  assert.equal(evaluateExpression('10 - 3 - 2', fixed).tree.value, 5);
});

test('malformed arithmetic and rule files report the field and offending span', () => {
  const source = '18 / (2 + ) * 2';
  assert.throws(() => evaluateExpression(source, fixed), error =>
    error instanceof WorkshopError && error.field === 'expression' && source.slice(error.start, error.end) === ')');
  assert.throws(() => evaluateExpression('8 / (2 - 2)', fixed), /Division by zero/);
  assert.throws(() => evaluateExpression('9 4', fixed), /Expected an operator/);
  assert.throws(() => evaluateExpression('(9 * 4', fixed), /Close the open parenthesis/);
  const rules = starter + '\n* = 30';
  assert.throws(() => readRules(rules), error => error instanceof WorkshopError &&
    error.field === 'rules' && rules.slice(error.start, error.end) === '* = 30');
  assert.throws(() => readRules('+ = 10'), /Add a rank/);
});
