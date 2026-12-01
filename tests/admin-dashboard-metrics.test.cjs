'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const start = html.indexOf('        function esEstudiante(user)');
const end = html.indexOf('// Función de notificación global', start);

assert.ok(start >= 0 && end > start);

const context = { window: {}, Date };
vm.runInNewContext(html.slice(start, end), context);

test('consolida estudiantes activos y excluye graduados y retirados', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    const users = [
        { id: '1', email: 'uno@example.test', role: 'student', status: 'cursando', programa: 'Belleza Integral', sede: 'Norte', approvedAt: '2026-11-20T12:00:00Z' },
        { id: '2', email: 'UNO@example.test', role: 'student', status: 'active', programa: 'Belleza Integral', approvedAt: '2026-11-25T12:00:00Z' },
        { id: '3', email: 'dos@example.test', role: 'student', status: 'graduado', programa: 'Panadería y Pastelería' },
        { id: '4', email: 'tres@example.test', role: 'admin', status: 'active', programa: 'Belleza Integral' }
    ];

    const result = context.buildDashboardUserMetrics(users, now);
    assert.equal(result.totalUsers, 1);
    assert.equal(result.recentUsers, 1);
    assert.equal(JSON.stringify(result.usersByProgram), '{"Belleza Integral":1}');
});

test('calcula completitud sin dividir por cero y limita el porcentaje', () => {
    const snapshot = [
        { data: () => ({ evaluacionId: 'e1', email: 'uno@example.test' }) },
        { data: () => ({ evaluacionId: 'e1', email: 'dos@example.test' }) }
    ];

    assert.equal(context.calculateDashboardEvaluationCompletion(snapshot, 2, 2), 50);
    assert.equal(context.calculateDashboardEvaluationCompletion(snapshot, 0, 2), 0);
    assert.equal(context.calculateDashboardEvaluationCompletion(snapshot, 1, 1), 100);
});
