'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const start = html.indexOf('function esEstudiante(user)');
const end = html.indexOf('window.esEstudiante = esEstudiante;', start) + 'window.esEstudiante = esEstudiante;'.length;

assert.ok(start >= 0 && end > start);

const context = { window: {} };
vm.runInNewContext(html.slice(start, end) + '\nthis.esEstudianteExportada = window.esEstudiante;', context);

test('el dashboard identifica estudiantes por rol o estado', () => {
    const matches = [
        { role: 'student' },
        { rol: 'estudiante' },
        { role: 'user' },
        { status: 'cursando' },
        { status: 'active' },
        { status: 'approved' }
    ];

    matches.forEach(user => {
        assert.equal(context.esEstudianteExportada(user), true);
    });
});

test('el dashboard excluye cuentas administrativas', () => {
    assert.equal(context.esEstudianteExportada({ role: 'admin', status: 'active' }), false);
    assert.equal(context.esEstudianteExportada({ role: 'superadmin', status: 'cursando' }), false);
    assert.equal(context.esEstudianteExportada({ role: 'system' }), false);
    assert.equal(context.esEstudianteExportada({ status: 'admin' }), false);
});
