const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'app.js'), 'utf8');
const start = source.indexOf('async function calificarActividadInteractiva(');
const end = source.indexOf('async function evaluarEscrituraLibreConIA(', start);
assert.ok(start !== -1 && end !== -1, 'No se encontró el calificador de actividades');
const grade = source.slice(start, end);

function createHarness(preguntas, respuestas = {}, options = {}) {
    let saved;
    let displayed;
    const alerts = [];
    const context = {
        actividadInteractivaActual: { preguntas, puntuacionMinima: 70 },
        respuestasInteractivas: respuestas,
        crucigramasInteractivas: Object.fromEntries(preguntas.map((p, i) => [i, p.tipo === 'crucigrama' ? {} : null])),
        sessionStorage: { getItem: () => JSON.stringify({ email: 'estudiante@example.test' }) },
        document: { getElementById: () => null },
        window: options.window || {},
        db: {},
        doc: (...args) => args,
        setDoc: async (_ref, value) => {
            if (options.failSave) throw new Error('Error de prueba');
            saved = value;
        },
        mostrarResultadoInteractivo: (_actividad, value) => { displayed = value; },
        allActividades: [],
        updateActividadesStats: () => {},
        updateDashboard: () => {},
        evaluarEscrituraLibreConIA: async (_pregunta, respuesta) => respuesta ? 0.8 : 0,
        alert: message => alerts.push(message),
        console: { error() {} }
    };
    vm.runInNewContext(grade, context);
    return {
        run: () => context.calificarActividadInteractiva('actividad'),
        result: () => ({ saved, displayed, alerts })
    };
}

const preguntas = [
    { tipo: 'quiz', opciones: ['Azúcar', 'Harina'], respuestaCorrecta: 1 },
    { tipo: 'verdadero_falso', respuestaCorrecta: false },
    { tipo: 'relacionar', pares: [{}, {}] },
    { tipo: 'completar', respuestas: ['endulza', 'textura', 'color'] },
    { tipo: 'crucigrama' }
];
const crucigrama = { '0-0': { valor: 'A', correcta: 'A' }, '0-1': { valor: 'B', correcta: 'B' } };

test('sin respuestas ninguna pregunta suma puntos', async () => {
    const harness = createHarness(preguntas);
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.puntaje, 0);
    assert.deepEqual(Array.from(saved.detalles, d => d.puntos), [0, 0, 0, 0, 0]);
    assert.ok(saved.detalles.every(d => d.feedback === 'Sin respuesta'));
});

test('resolver solamente el crucigrama otorga uno de cinco puntos', async () => {
    const harness = createHarness(preguntas, { 4: crucigrama });
    await harness.run();
    const { saved, displayed } = harness.result();
    assert.equal(saved.puntaje, 20);
    assert.equal(displayed.puntaje, 20);
    assert.deepEqual(Array.from(saved.detalles, d => d.puntos), [0, 0, 0, 0, 1]);
});

test('se califican todas las respuestas correctas, incluido falso', async () => {
    const harness = createHarness(preguntas, {
        0: 1, 1: false, 2: { 0: 0, 1: 1 },
        3: ['Endulza', 'textura', 'color'], 4: crucigrama
    });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.puntaje, 100);
    assert.ok(saved.detalles.every(d => d.correcto && d.puntos === 1));
    assert.ok(saved.detalles.every(d => d.explicacion === ''));
});

test('las respuestas incorrectas y parciales se reflejan en la nota', async () => {
    const harness = createHarness(preguntas, {
        0: 0, 1: true, 2: { 0: 0 }, 3: ['endulza', '', 'color'],
        4: { '0-0': { valor: 'A', correcta: 'A' }, '0-1': { valor: 'X', correcta: 'B' } }
    });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.puntaje, 33);
    assert.deepEqual(Array.from(saved.detalles, d => d.puntos), [0, 0, 0.5, 2 / 3, 0.5]);
});

test('otros tipos sin respuesta tampoco reciben puntos', async () => {
    const others = [
        { tipo: 'ordenar', items: ['a', 'b'] },
        { tipo: 'clasificar', elementos: [{ texto: 'a', categoria: 'b' }] },
        { tipo: 'sopa_letras' },
        { tipo: 'escritura_libre' },
        { tipo: 'open' }
    ];
    const harness = createHarness(others, {}, { window: { _sopaState_2: { palabras: ['PAN'], encontradas: new Set() } } });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.puntaje, 0);
    assert.deepEqual(Array.from(saved.detalles, d => d.puntos), [0, 0, 0, 0, 0]);
});

test('tipos desconocidos y errores al guardar no producen resultados exitosos', async () => {
    const unknown = createHarness([{ tipo: 'desconocido' }]);
    await unknown.run();
    assert.equal(unknown.result().saved, undefined);
    assert.equal(unknown.result().displayed, undefined);
    assert.equal(unknown.result().alerts.length, 1);

    const failed = createHarness(preguntas, {}, { failSave: true });
    await failed.run();
    assert.equal(failed.result().saved, undefined);
    assert.equal(failed.result().displayed, undefined);
    assert.equal(failed.result().alerts.length, 1);
});
