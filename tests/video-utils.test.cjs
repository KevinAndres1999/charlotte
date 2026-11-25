'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const U = require(path.join(__dirname, '..', 'js', 'video', 'video-utils.js'));
const ahora = new Date(2026, 10, 25, 10, 0).getTime();

test('la visibilidad de una sala sigue la misma regla que las reglas de Firestore', () => {
    const alumno = { programa: 'Panadería y Pastelería', sede: 'Carapungo', horario: 'Sábado Matutina' };
    const sala = { active: true, programa: 'Panadería y Pastelería', sedes: ['Carapungo'], horarios: [] };
    assert.equal(U.puedeVerSala(sala, alumno, false), true);
    assert.equal(U.puedeVerSala({ ...sala, programa: 'Belleza Integral' }, alumno, false), false);
    assert.equal(U.puedeVerSala({ ...sala, sedes: ['Sangolquí'] }, alumno, false), false);
    assert.equal(U.puedeVerSala({ ...sala, horarios: ['Domingo Matutina'] }, alumno, false), false);
    assert.equal(U.puedeVerSala({ active: true }, alumno, false), true, 'sin restricciones = para todos');
    assert.equal(U.puedeVerSala(sala, null, false), false);
    assert.equal(U.puedeVerSala({ ...sala, programa: 'Belleza Integral' }, null, true), true, 'el personal ve todas');
    assert.equal(U.puedeVerSala({ ...sala, status: 'ended' }, alumno, true), false);
    assert.equal(U.puedeVerSala({ ...sala, active: false }, alumno, true), false);
    assert.equal(U.esExpulsado({ kicked: ['a'] }, 'a'), true);
    assert.equal(U.esExpulsado({}, 'a'), false);
    assert.equal(U.esPersonal('Docente'), true);
    assert.equal(U.esPersonal('student'), false);
});

test('el estado distingue en vivo, hoy, próxima y sala abierta', () => {
    const hoy = new Date(2026, 10, 25, 15, 30).getTime();
    const luego = new Date(2026, 10, 28, 9, 0).getTime();
    assert.equal(U.estadoSala({}, 3, ahora).codigo, 'vivo');
    assert.equal(U.estadoSala({ scheduledAt: hoy }, 0, ahora).codigo, 'hoy');
    assert.match(U.estadoSala({ scheduledAt: hoy }, 0, ahora).etiqueta, /^Hoy · /);
    assert.equal(U.estadoSala({ scheduledAt: luego }, 0, ahora).codigo, 'proxima');
    assert.match(U.estadoSala({ scheduledAt: luego }, 0, ahora).etiqueta, /sáb 28 nov · 09:00/);
    assert.equal(U.estadoSala({ scheduledAt: ahora - 1000 }, 0, ahora).codigo, 'disponible');
    assert.equal(U.estadoSala({ status: 'ended' }, 5, ahora).codigo, 'finalizada');
    assert.equal(U.estadoSala({ scheduledAt: { toMillis: () => luego } }, 0, ahora).codigo, 'proxima');
});

test('ordena en vivo primero, luego lo más próximo', () => {
    const salas = [
        { id: 'a', scheduledAt: new Date(2026, 10, 30).getTime() },
        { id: 'b' },
        { id: 'c', scheduledAt: new Date(2026, 10, 26).getTime() },
        { id: 'd' }
    ];
    const orden = U.ordenarSalas(salas, { d: 2 }, ahora).map(s => s.id);
    assert.deepEqual(orden, ['d', 'c', 'a', 'b']);
});

test('el CSV de asistencia escapa comillas y evita fórmulas de Excel', () => {
    const csv = U.asistenciaCsv([{ name: '=cmd|calc', email: 'a"b@x.com', joins: 2, totalSeconds: 3700, firstJoinAt: ahora, lastLeaveAt: ahora + 60000 }]);
    assert.match(csv, /^\ufeff"Nombre"/);
    assert.match(csv, /"'=cmd\|calc"/);
    assert.match(csv, /"a""b@x\.com"/);
    assert.match(csv, /,"2","62"$/);
    assert.equal(U.formatoDuracion(3700), '1 h 01 min');
    assert.equal(U.formatoDuracion(125), '2 min');
    assert.equal(U.escapeHtml('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
});
