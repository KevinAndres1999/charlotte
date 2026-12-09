const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
require('../js/calificaciones-compartidas.js');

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
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones,
        db: {},
        doc: (...args) => args,
        runTransaction: async (_db, callback) => {
            if (options.failSave) throw new Error('Error de prueba');
            return callback({
                get: async () => ({ exists: () => !!options.previous, data: () => options.previous }),
                set: (_ref, value) => { saved = value; }
            });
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

test('la sopa usa el generador compartido y acredita cada palabra encontrada', async () => {
    assert.match(source, /import \{ generarSopa, lineaSopa, palabraSeleccionada, normalizarPalabraSopa \} from '\.\/modules\/sopa-letras\.js';/);
    assert.doesNotMatch(source, /function generarSopaLetras\(/);

    const harness = createHarness(
        [{ tipo: 'sopa_letras', palabras: ['PAN', 'SAL'] }],
        {},
        { window: { _sopaState_0: { palabras: ['PAN', 'SAL'], encontradas: new Set(['PAN']) } } }
    );
    await harness.run();
    assert.equal(harness.result().saved.puntaje, 50);
    assert.equal(harness.result().saved.detalles[0].puntos, 0.5);
});

test('clasificar permite elegir la categoría con teclado o clic', () => {
    assert.match(source, /onclick="clickClasificarCategoria\(\$\{i\}/);
    assert.match(source, /function clickClasificarCategoria\(/);
    assert.match(source, /window\.clickClasificarCategoria = clickClasificarCategoria;/);
});

test('tipos desconocidos y errores al guardar no producen resultados exitosos', async () => {
    const empty = createHarness([]);
    await empty.run();
    assert.equal(empty.result().saved, undefined);
    assert.equal(empty.result().alerts.length, 1);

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

test('conserva la mejor nota y registra un nuevo intento', async () => {
    const harness = createHarness([{ tipo: 'quiz', opciones: ['A', 'B'], respuestaCorrecta: 1 }], { 0: 0 }, {
        previous: { puntaje: 100, aprobado: true, detalles: [], intentosRealizados: 1, fecha: '2025-01-01' }
    });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.puntaje, 100);
    assert.equal(saved.intentosRealizados, 2);
    assert.equal(saved.historialIntentos[0].puntaje, 100);
    assert.equal(saved.historialIntentos[1].puntaje, 0);
});

test('no inventa notas para respuestas abiertas sin criterios y respeta el límite de intentos', async () => {
    const harness = createHarness([{ tipo: 'escritura_libre', pregunta: 'Explica' }], { 0: 'Mi respuesta' });
    await harness.run();
    assert.equal(harness.result().saved.puntaje, null);
    assert.equal(harness.result().saved.requiereRevision, true);

    const limited = createHarness(preguntas, {}, { previous: { puntaje: 80, intentosRealizados: 3 } });
    await limited.run();
    assert.equal(limited.result().saved, undefined);
    assert.equal(limited.result().alerts.length, 1);
});

function createManualHarness({ criterios = ['higiene', 'herramientas'], texto = 'Higiene', imagen = false, previous = null,
    file = null, saveError = false, confirmError = false, draftError = false } = {}) {
    const start = source.indexOf('async function submitEntrega(');
    const end = source.indexOf('async function submitCuestionario(', start);
    let saved;
    const alerts = [];
    const uploads = [];
    const context = {
        entregaEditor: { getData: () => texto },
        sessionStorage: { getItem: () => JSON.stringify({ email: 'estudiante@example.test', programa: 'Belleza Integral' }) },
        localStorage: { removeItem() {} },
        document: {
            getElementById: id => id === 'entregaArchivo' ? { files: file ? [file] : [] } : null,
            createElement: () => ({ innerHTML: '', textContent: texto, querySelector: () => imagen ? {} : null })
        },
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones,
        db: {}, doc: (...args) => args,
        getDoc: async ref => ref[1] === 'activities'
            ? ({ exists: () => true, data: () => ({ titulo: 'Actividad', rubricaAutomatica: criterios }) })
            : ({ exists: () => !!previous, data: () => previous }),
        runTransaction: async (_db, callback) => {
            if (saveError) throw new Error('transaction failed');
            return callback({
                get: async () => ({ exists: () => !!previous, data: () => previous }),
                set: (_ref, value) => { saved = value; }
            });
        },
        detenerAutoguardado() {}, limpiarBorrador: async () => { if (draftError) throw new Error('draft cleanup failed'); }, closeModal() {},
        window: { loadActividades() {}, auth: { currentUser: { uid: 'student' } }, CharlotteTareas: {
            upload: async () => { uploads.push('upload'); return { id: 'attachment', nombreArchivo: 'respuesta.pdf', bytes: file.size }; },
            confirm: async () => { uploads.push('confirm'); if (confirmError) throw new Error('confirm failed'); },
            discard: async () => { uploads.push('discard'); }
        } },
        alert: message => alerts.push(message),
        console: { error() {} }
    };
    vm.runInNewContext(source.slice(start, end), context);
    return { run: () => context.submitEntrega('a'), result: () => ({ saved, alerts, uploads }) };
}

test('entrega manual guarda nota provisional de rúbrica y deja imágenes pendientes', async () => {
    const texto = createManualHarness();
    await texto.run();
    assert.equal(texto.result().saved.nota, 50);
    assert.equal(texto.result().saved.calificada, true);
    assert.equal(texto.result().saved.requiereRevision, true);

    const imagen = createManualHarness({ imagen: true });
    await imagen.run();
    assert.equal(imagen.result().saved.nota, null);
    assert.equal(imagen.result().saved.calificada, false);
});

test('reintento manual sustituye la revisión docente y conserva la entrega anterior', async () => {
    const previous = { entrega: 'Anterior', fechaEntrega: '2025-01-01', nota: 30, calificacionAutomatica: 80, calificada: true, revisadaPorDocente: true, reintentoPermitido: true };
    const harness = createManualHarness({ texto: 'higiene', previous });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.nota, 50);
    assert.equal(saved.calificacionAutomatica, 50);
    assert.equal(saved.revisadaPorDocente, false);
    assert.equal(saved.historialIntentos[0].entrega, 'Anterior');
    assert.equal(saved.historialIntentos[0].nota, 30);
    assert.equal(saved.reintentoPermitido, false);
});

test('una nueva entrega sin evaluación automática conserva la nota histórica revisada', async () => {
    const previous = { entrega: 'Anterior', nota: 30, calificada: true, revisadaPorDocente: true, reintentoPermitido: true };
    const harness = createManualHarness({ imagen: true, previous });
    await harness.run();
    assert.equal(harness.result().saved.nota, 30);
    assert.equal(harness.result().saved.revisadaPorDocente, true);
    assert.equal(harness.result().saved.requiereRevision, true);
});

test('permite entregar solo un archivo de 25 MB y exige revisión aunque haya rúbrica automática', async () => {
    const harness = createManualHarness({ texto: '', file: { size: 25 * 1024 * 1024 } });
    await harness.run();
    const { saved, uploads } = harness.result();
    assert.equal(saved.adjuntoDrive.id, 'attachment');
    assert.equal(saved.estudianteUid, 'student');
    assert.equal(saved.nota, null);
    assert.equal(saved.requiereRevision, true);
    assert.deepEqual(uploads, ['upload', 'confirm']);
});

test('rechaza archivos mayores de 25 MB antes de subir y conserva el archivo del intento anterior', async () => {
    const large = createManualHarness({ file: { size: 25 * 1024 * 1024 + 1 } });
    await large.run();
    assert.equal(large.result().saved, undefined);
    assert.deepEqual(large.result().uploads, []);
    assert.match(large.result().alerts[0], /25 MB/);
    const previous = { adjuntoDrive: { id: 'old-file' }, entrega: '', nota: 60, calificada: true,
        revisadaPorDocente: true, reintentoPermitido: true };
    const retry = createManualHarness({ previous, file: { size: 42 } });
    await retry.run();
    assert.equal(retry.result().saved.historialIntentos[0].adjuntoDrive.id, 'old-file');
    assert.equal(retry.result().saved.nota, 60);
});

test('retira un archivo si no se guardó la entrega, pero nunca borra una entrega ya guardada por un fallo de confirmación', async () => {
    const failed = createManualHarness({ file: { size: 42 }, saveError: true });
    await failed.run();
    assert.deepEqual(failed.result().uploads, ['upload', 'discard']);
    const confirmed = createManualHarness({ file: { size: 42 }, confirmError: true });
    await confirmed.run();
    assert.deepEqual(confirmed.result().uploads, ['upload', 'confirm']);
    assert.equal(confirmed.result().saved.adjuntoDrive.id, 'attachment');
    assert.match(confirmed.result().alerts[0], /falta confirmar/);
});

test('un fallo limpiando el borrador no presenta una entrega guardada como fallida ni borra su archivo', async () => {
    const harness = createManualHarness({ file: { size: 42 }, draftError: true });
    await harness.run();
    assert.deepEqual(harness.result().uploads, ['upload', 'confirm']);
    assert.ok(harness.result().saved.adjuntoDrive);
    assert.match(harness.result().alerts[0], /Entrega enviada/);
    assert.match(harness.result().alerts[0], /no se pudo limpiar el borrador/);
});

test('reintento interactivo reemplaza nota revisada con la nueva nota y guarda la revisión anterior', async () => {
    const harness = createHarness([{ tipo: 'quiz', opciones: ['A', 'B'], respuestaCorrecta: 1 }], { 0: 0 }, {
        previous: { puntaje: 100, nota: 80, revisadaPorDocente: true, comentario: 'Revisión', intentosRealizados: 1 }
    });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.puntaje, 0);
    assert.equal(saved.nota, null);
    assert.equal(saved.revisadaPorDocente, false);
    assert.equal(saved.historialIntentos[1].revisionAnterior.nota, 80);
    assert.equal(saved.historialIntentos[1].revisionAnterior.comentario, 'Revisión');
});

test('reintento interactivo pendiente mantiene la nota revisada anterior', async () => {
    const harness = createHarness([{ tipo: 'escritura_libre', pregunta: 'Explica' }], { 0: 'Mi respuesta' }, {
        previous: { puntaje: 100, nota: 45, revisadaPorDocente: true, intentosRealizados: 1 }
    });
    await harness.run();
    const { saved } = harness.result();
    assert.equal(saved.nota, 45);
    assert.equal(saved.revisadaPorDocente, true);
    assert.equal(saved.requiereRevision, true);
});

test('el listener de entregas manuales no borra el resultado interactivo', async () => {
    const start = source.indexOf('async function loadActividadesContent(');
    const end = source.indexOf('async function loadMateriales()', start);
    const callbacks = {};
    const element = { style: {}, innerHTML: '' };
    const context = {
        versionCargaActividades: 0, listenersActividades: [], allActividades: [], filteredActividades: [], currentActividadesPage: 1,
        console: { log() {}, error() {}, warn() {} },
        document: { getElementById: () => element, querySelector: () => element },
        sessionStorage: { getItem: () => JSON.stringify({ email: 'a@example.test', programa: 'Belleza Integral' }) },
        localStorage: { getItem: () => null }, window: { history: { pushState() {} } },
        db: {}, collection: (_db, name) => name, query: ref => ref, where: () => ({}),
        getDocs: async ref => ref === 'activities' ? { docs: [] } : {
            forEach: fn => fn({ id: 'ai', data: () => ({ programa: 'Belleza Integral', modulo: 'modulo1' }) })
        },
        getReintentosDisponibles: async () => [], onSnapshot: (ref, cb) => { callbacks[ref] = cb; return () => {}; },
        filterByUserAccess: items => items, sortActividades() {}, updateActividadesStats() {}, renderActividades() {},
        getModuloName: () => 'Módulo', actividadStorageKey: (id, suffix) => `${id}-${suffix}`,
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones
    };
    vm.runInNewContext(source.slice(start, end), context);
    await context.loadActividadesContent('modulo1');
    const vacio = { forEach() {} };
    callbacks.entregas_interactivas({ forEach: fn => {
        fn({ data: () => ({ actividadId: 'ai', puntaje: 30, aprobado: false, fecha: '2025-02-01' }) });
        fn({ data: () => ({ actividadId: 'ai', puntaje: 90, aprobado: true, fecha: '2025-01-01' }) });
    } });
    assert.equal(context.allActividades[0].isSubmitted, true);
    assert.equal(context.allActividades[0].isCompleted, false);
    callbacks.entregas(vacio);
    assert.equal(context.allActividades[0].entrega.puntaje, 30);
});

test('el progreso local de una actividad manual no completa una interactiva con el mismo ID', async () => {
    const start = source.indexOf('async function loadActividadesContent(');
    const end = source.indexOf('async function loadMateriales()', start);
    const callbacks = {};
    const element = { style: {}, innerHTML: '' };
    const context = {
        versionCargaActividades: 0, listenersActividades: [], allActividades: [], filteredActividades: [], currentActividadesPage: 1,
        console: { log() {}, error() {}, warn() {} },
        document: { getElementById: () => element, querySelector: () => element },
        sessionStorage: { getItem: () => JSON.stringify({ email: 'a@example.test', programa: 'Belleza Integral' }) },
        localStorage: { getItem: key => key === 'igual-completed' ? 'true' : null },
        window: { history: { pushState() {} } },
        db: {}, collection: (_db, name) => name, query: ref => ref, where: () => ({}),
        getDocs: async ref => ref === 'activities'
            ? { docs: [{ id: 'igual', data: () => ({ programa: 'Belleza Integral', modulo: 'modulo1' }) }] }
            : { forEach: fn => fn({ id: 'igual', data: () => ({ programa: 'Belleza Integral', modulo: 'modulo1' }) }) },
        getReintentosDisponibles: async () => [], onSnapshot: (ref, cb) => { callbacks[ref] = cb; return () => {}; },
        filterByUserAccess: items => items, sortActividades() {}, updateActividadesStats() {}, renderActividades() {},
        getModuloName: () => 'Módulo', actividadStorageKey: (id, suffix) => `${id}-${suffix}`,
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones
    };
    vm.runInNewContext(source.slice(start, end), context);
    await context.loadActividadesContent('modulo1');
    callbacks.entregas({ forEach() {} });
    callbacks.entregas_interactivas({ forEach() {} });
    assert.equal(context.allActividades.find(item => !item.esInteractiva).isCompleted, true);
    assert.equal(context.allActividades.find(item => item.esInteractiva).isCompleted, false);
});

test('el detalle manual muestra nota cero y su estado provisional', async () => {
    const start = source.indexOf('async function loadActividadDetail(');
    const end = source.indexOf('async function loadCuestionarioDetail(', start);
    const elements = { modalTitle: {}, modalBody: {} };
    const context = {
        db: {}, doc: () => ({}), getDoc: async () => ({ exists: () => true, data: () => ({ titulo: 'Actividad' }) }),
        allActividades: [{ id: 'a', entrega: { fechaEntrega: '2025-01-01', entrega: 'Texto', calificada: true, nota: 0, requiereRevision: true } }],
        document: { getElementById: id => elements[id] }, setTimeout() {},
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones, console
    };
    vm.runInNewContext(source.slice(start, end), context);
    await context.loadActividadDetail('a');
    assert.match(elements.modalBody.innerHTML, /nota-value">0 \(provisional\)/);
    assert.match(elements.modalBody.innerHTML, /Pendiente de revisión/);
});

test('borradores usan el UID autenticado y recuperan un respaldo local aislado por cuenta', async () => {
    const start = source.indexOf('let autoguardadoInterval = null;');
    const end = source.indexOf('// BLOQUE 3: SISTEMA DE NOTIFICACIONES', start);
    const local = new Map([['borrador-a', 'borrador antiguo sin dueño']]);
    const calls = [];
    let remoteError = false;
    let user = { id: 'id-legado', email: 'a@example.test' };
    const context = {
        entregaEditor: { getData: () => 'Texto de A' },
        sessionStorage: { getItem: () => JSON.stringify(user) },
        localStorage: {
            getItem: key => local.get(key) || null,
            setItem: (key, value) => local.set(key, value),
            removeItem: key => local.delete(key)
        },
        actividadStorageKey: (id, suffix) => `${id}-${user.email}-${suffix}`,
        auth: { currentUser: { uid: 'uid-real', email: 'a@example.test' } },
        document: { getElementById: () => null }, window: {}, db: {},
        doc: (_db, ...args) => args,
        setDoc: async ref => { calls.push(ref); if (remoteError) throw new Error('red'); },
        getDoc: async () => { if (remoteError) throw new Error('red'); return { exists: () => false }; },
        deleteDoc: async ref => calls.push(ref),
        alert() {}, console: { error() {}, warn() {}, log() {} }, setTimeout() {}
    };
    vm.runInNewContext(source.slice(start, end), context);
    await context.guardarBorrador('a');
    assert.equal(calls[0][1], 'uid-real');
    assert.equal(await context.recuperarBorrador('a'), 'Texto de A');
    remoteError = true;
    context.entregaEditor.getData = () => 'Texto sin conexión';
    await context.guardarBorrador('a', true);
    assert.equal(await context.recuperarBorrador('a'), 'Texto sin conexión');
    user = { email: 'b@example.test' };
    context.auth.currentUser = { uid: 'uid-b', email: user.email };
    assert.equal(await context.recuperarBorrador('a'), null);
    assert.equal(local.get('borrador-a'), 'borrador antiguo sin dueño');
});

test('al limpiar un borrador espera que termine el autoguardado anterior', async () => {
    const start = source.indexOf('let autoguardadoInterval = null;');
    const end = source.indexOf('// BLOQUE 3: SISTEMA DE NOTIFICACIONES', start);
    let finish;
    const events = [];
    const context = {
        entregaEditor: { getData: () => 'Texto' },
        sessionStorage: { getItem: () => JSON.stringify({ email: 'a@example.test' }) },
        localStorage: { setItem() {}, removeItem() {} }, actividadStorageKey: () => 'key',
        auth: { currentUser: { uid: 'uid', email: 'a@example.test' } },
        document: { getElementById: () => null }, window: {}, db: {}, doc: () => ({}),
        setDoc: async () => { events.push('inicio'); await new Promise(resolve => { finish = resolve; }); events.push('guardado'); },
        deleteDoc: async () => events.push('eliminado'),
        alert() {}, console: { error() {}, warn() {}, log() {} }, setTimeout() {}
    };
    vm.runInNewContext(source.slice(start, end), context);
    const save = context.guardarBorrador('a', true);
    await new Promise(resolve => setImmediate(resolve));
    const clean = context.limpiarBorrador('a');
    assert.deepEqual(events, ['inicio']);
    finish();
    await Promise.all([save, clean]);
    assert.deepEqual(events, ['inicio', 'guardado', 'eliminado']);
});

test('app.js arranca el estudio de proyecto y la videoconferencia vigentes', () => {
    assert.match(source, /import \{ init as initProyecto \} from '\.\/modules\/estudio-proyecto\.js';/);
    assert.doesNotMatch(source, /modules\/proyecto-module\.js/);
    assert.match(source, /initProyecto\(db, auth, onAuthStateChanged, reload, sendEmailVerification\);/);
    assert.match(source, /import \{ getAuth, onAuthStateChanged, reload, sendEmailVerification \}/);
    assert.match(source, /initVideoconferencia\(db, auth\);/);
});
