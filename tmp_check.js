const fs = require('fs');
const code = fs.readFileSync('C:/deploy-6a17961f7f7de50008015696/js/estudiante/modules/calculadora-module.js', 'utf8');
const lines = code.split('\n');

let inTemplate = false;
let depth = 0;
let issues = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  for (let j = 0; j < line.length; j++) {
    if (line[j] === '`') {
      if (!inTemplate) {
        inTemplate = true;
      } else {
        if (depth === 0) {
          inTemplate = false;
        } else {
          issues.push(`Line ${i+1}: Closing template literal with depth ${depth}`);
        }
      }
    } else if (inTemplate && line[j] === '$' && line[j+1] === '{') {
      depth++;
      j++;
    } else if (inTemplate && line[j] === '}') {
      if (depth > 0) {
        depth--;
      }
    }
  }
}

console.log('Interpolation issues:', issues);
console.log(inTemplate ? 'Unclosed template literal' : 'All templates closed');
console.log('Final depth:', depth);
