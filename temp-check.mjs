import fs from 'fs';
import acorn from 'acorn';

// Strict mode
try {
  acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', strict: true });
  console.log('Strict mode: OK');
} catch (e) {
  console.log('Strict mode error:', e.message, 'at', e.loc);
}

// Try with all ecmaVersions
for (const v of [3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 2020, 2021, 2022, 'latest']) {
  try {
    acorn.parse(code, { ecmaVersion: v, sourceType: 'module' });
  } catch (e) {
    console.log(`ECMA ${v} error:`, e.message, 'at', e.loc);
    break;
  }
}

// Try parsing just the function body
const firstBrace = code.indexOf('{');
const lastBrace = code.lastIndexOf('}');
const body = code.substring(firstBrace + 1, lastBrace);
try {
  acorn.parse(`function f() ${body}`, { ecmaVersion: 'latest' });
  console.log('Body wrapped: OK');
} catch (e) {
  console.log('Body wrapped error:', e.message, 'at', e.loc);
}

// Try parsing as script (not module)
try {
  acorn.parse(code, { ecmaVersion: 'latest' });
} catch (e) {
  console.log('Script mode error:', e.message, 'at', e.loc);
}
