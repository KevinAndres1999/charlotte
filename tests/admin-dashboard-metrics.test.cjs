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

test('mide entregas pendientes y participación solo de estudiantes activos', () => {
    const result = context.buildDashboardSubmissionMetrics(
        [
            { estudianteId: 'Uno@example.test', fechaEntrega: '2026-11-10T15:00:00', calificacion: { nota: 90 } },
            { estudianteId: 'uno@example.test', fechaEntrega: '2026-11-12T15:00:00' },
            { estudianteId: 'retirado@example.test', fechaEntrega: 'sin fecha' }
        ],
        [{ estudianteId: 'dos@example.test', fecha: '2026-11-15T15:00:00', puntaje: 80 }],
        ['uno@example.test', 'dos@example.test', 'tres@example.test', 'cuatro@example.test']
    );

    assert.equal(result.total, 4);
    assert.equal(result.pendientes, 2);
    assert.equal(result.reviewRate, 50);
    assert.equal(result.participants, 2);
    assert.equal(result.participationRate, 50);
    assert.equal(result.dates.length, 3);
    assert.equal(context.buildDashboardSubmissionMetrics([], [], []).participationRate, 0);
});

test('agrupa la actividad por meses y por semanas que empiezan en lunes', () => {
    const now = new Date(2026, 11, 2, 12).getTime();
    const series = {
        entregas: [new Date(2026, 6, 1).getTime(), new Date(2026, 10, 30, 23, 59).getTime(), new Date(2026, 11, 1).getTime(), new Date(2026, 5, 30).getTime()],
        estudiantes: [new Date(2026, 10, 23).getTime(), new Date(2026, 10, 29, 23).getTime(), new Date(2026, 9, 11).getTime()]
    };

    const monthly = context.buildDashboardTimeSeries(series, 'month', now);
    assert.equal(JSON.stringify(monthly.labels), '["jul","ago","sep","oct","nov","dic"]');
    assert.equal(JSON.stringify(monthly.entregas), '[1,0,0,0,1,1]');
    assert.equal(JSON.stringify(monthly.estudiantes), '[0,0,0,1,2,0]');

    const weekly = context.buildDashboardTimeSeries(series, 'week', now);
    assert.equal(weekly.labels.length, 8);
    assert.equal(weekly.labels[7], '30 nov');
    assert.equal(weekly.labels[0], '12 oct');
    assert.equal(JSON.stringify(weekly.entregas), '[0,0,0,0,0,0,0,2]');
    assert.equal(JSON.stringify(weekly.estudiantes), '[0,0,0,0,0,0,2,0]');
});

test('resume evaluaciones por respuesta más reciente sin inventar promedios', () => {
    const rows = context.buildDashboardEvaluationRows(
        { a: { titulo: 'Módulo 1' }, b: { titulo: 'Módulo 2' }, c: {} },
        {
            a: { uno: { calificacion: 80, fechaRespuesta: '2026-11-01T10:00:00' }, dos: { calificacion: 0, fechaRespuesta: '2026-11-03T10:00:00' } },
            b: { uno: { fechaRespuesta: '2026-11-20T10:00:00' } }
        },
        new Set(['a']),
        2
    );

    assert.equal(JSON.stringify(rows.map(row => [row.titulo, row.respuestas, row.promedio, row.activa])),
        '[["Módulo 2",1,null,false],["Módulo 1",2,40,true]]');
});
