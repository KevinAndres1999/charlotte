const fs = require('fs');
const code = fs.readFileSync('js/estudiante/modules/calculadora-module.js', 'utf8');
const lines = code.split('\n');

// Try parsing different chunks
const chunks = [
  { name: 'init function start', start: 3, end: 20 },
  { name: 'around line 382', start: 370, end: 395 },
  { name: 'end of function', start: 900, end: 929 },
];

for (const chunk of chunks) {
  const text = lines.slice(chunk.start, chunk.end).join('\n');
  try {
    new Function('"use strict"; ' + text);
    console.log(`${chunk.name}: OK (parsed as strict function body)`);
  } catch (e) {
    console.log(`${chunk.name}: ERROR - ${e.message}`);
  }
}

// Parse the entire file as wrapped function
try {
  const wrapped = 'function init(containerId) {' + code.substring(code.indexOf('{') + 1, code.lastIndexOf('}')) + '}';
  new Function(wrapped);
  console.log('Full file as function: OK');
} catch (e) {
  console.log('Full file as function: ERROR -', e.message);
}

// Try using vm module
const vm = require('vm');
try {
  const script = new vm.Script(code, { filename: 'test.js' });
  console.log('vm.Script parse: OK');
} catch (e) {
  console.log('vm.Script parse: ERROR -', e.message, 'at', e.lineNumber, e.columnNumber);
}

// Try using vm with module syntax
try {
  vm.runInNewContext(code, { filename: 'test-module.js' });
  console.log('vm.runInNewContext: OK');
} catch (e) {
  console.log('vm.runInNewContext: ERROR -', e.message);
}
