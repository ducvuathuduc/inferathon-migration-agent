const { join } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const escape = require('escape-html');

const cases = [
  ['package-identity', { name: 'escape-html', version: '1.0.3' }, () => {
    const { name, version } = require('escape-html/package.json');
    return { name, version };
  }],
  ['local-installed-entry', true, () => require.resolve('escape-html') === join(__dirname, 'node_modules/escape-html/index.js')],
  ['commonjs-callable-export', 'function', () => typeof escape],
  ['empty', '', () => escape('')],
  ['plain-unicode', 'Sài Gòn 😃', () => escape('Sài Gòn 😃')],
  ['html-fragment', '&lt;span class=&quot;quote&quot;&gt;Tom &amp; O’Neil&#39;s café&lt;/span&gt;', () => escape('<span class="quote">Tom & O’Neil\'s café</span>')],
  ['entities-as-input', '&amp;amp; &amp;lt;', () => escape('&amp; &lt;')],
  ['callback', ['&lt;one&gt;', 'x &amp; y', 'plain'], () => ['<one>', 'x & y', 'plain'].map(escape)],
  ['number-coercion', '42', () => escape(42)],
  ['null-coercion', 'null', () => escape(null)],
  ['object-coercion', { value: '&lt;coerced&gt;', calls: 1 }, () => {
    let calls = 0;
    const value = escape({ toString() { calls += 1; return '<coerced>'; } });
    return { value, calls };
  }],
  ['symbol-error', { throws: 'TypeError', message: 'Cannot convert a Symbol value to a string' }, () => escape(Symbol('value'))],
];

const results = cases.map(([id, expected, call]) => {
  let actual;
  try {
    actual = call();
  } catch (error) {
    actual = { throws: error.name, message: error.message };
  }
  return { id, expected, actual, matched: isDeepStrictEqual(actual, expected) };
});

console.log(JSON.stringify(results));
process.exitCode = results.every(({ matched }) => matched) ? 0 : 1;
