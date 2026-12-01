const operators = {
  '+': (left, right) => left + right,
  '-': (left, right) => left - right,
  '*': (left, right) => left * right,
  '/': (left, right) => left / right,
};

export class WorkshopError extends Error {
  constructor(message, field, start, end = start + 1) {
    super(message);
    this.field = field;
    this.start = start;
    this.end = end;
  }
}

export function readRules(source) {
  const rules = new Map();
  let offset = 0;
  for (const [index, line] of source.split('\n').entries()) {
    if (line.trim()) {
      const match = line.match(/^\s*([+*/-])\s*=\s*([1-9]\d?)\s*$/);
      if (!match) {
        throw new WorkshopError('Use an operator, an equals sign, and a rank from 1 to 99 on line ' + (index + 1) + '.', 'rules', offset, offset + line.length);
      }
      const [, operator, rank] = match;
      if (rules.has(operator)) {
        throw new WorkshopError('Give ' + operator + ' just one rank.', 'rules', offset, offset + line.length);
      }
      rules.set(operator, Number(rank));
    }
    offset += line.length + 1;
  }
  const missing = Object.keys(operators).filter(operator => !rules.has(operator));
  if (missing.length) {
    throw new WorkshopError('Add a rank for ' + missing.join(', ') + '.', 'rules', source.length, source.length);
  }
  return rules;
}

export function evaluateExpression(source, rules) {
  if (source.length > 160) throw new WorkshopError('Keep the expression to 160 characters.', 'expression', 160);
  const tokens = [];
  for (const match of source.matchAll(/\d+|\s+|./gs)) {
    const [text] = match;
    if (/^\s+$/.test(text)) continue;
    tokens.push({ text, position: match.index });
  }
  let index = 0;
  const end = { text: '', position: source.length };
  const current = () => tokens[index] ?? end;
  const fail = (message, token) => {
    throw new WorkshopError(message, 'expression', token.position, token.position + token.text.length);
  };

  function operand() {
    const token = current();
    if (/^\d+$/.test(token.text)) {
      index++;
      const value = Number(token.text);
      if (!Number.isSafeInteger(value)) fail('Use a smaller whole number.', token);
      return { label: token.text, value };
    }
    if (token.text === '(') {
      index++;
      const inner = expression(1);
      if (current().text !== ')') fail('Close the open parenthesis with ).', current());
      index++;
      return inner;
    }
    fail('Expected a whole number or an opening parenthesis.', token);
  }

  function expression(minimum) {
    let left = operand();
    for (let rank = rules.get(current().text); rank >= minimum; rank = rules.get(current().text)) {
      const token = current();
      index++;
      const right = expression(rank + 1);
      if (token.text === '/' && right.value === 0) fail('Division by zero has no result here.', token);
      const value = operators[token.text](left.value, right.value);
      if (!Number.isFinite(value)) fail('The result is too large to represent.', token);
      left = { label: token.text, value, children: [left, right] };
    }
    return left;
  }

  const tree = expression(1);
  if (index < tokens.length) fail('Expected an operator before this token.', current());
  return { tree, tokens };
}
