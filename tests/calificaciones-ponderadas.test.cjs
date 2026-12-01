'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
require('../js/calificaciones-compartidas.js');
const grades = globalThis.CharlotteCalificaciones;

const config = {
    pesos: { actividades: 4, evaluaciones: 2, practica: 3, feria: 1 },
    pesosOriginales: { actividades: 1, evaluaciones: 2, practica: 6, feria: 1 },
    actividades: { 'manual:a': 3, 'interactiva:b': 1 }
};
const actividades = [
    { id: 'a', tipoCalificacion: 'manual', programa: 'Belleza Integral', modulo: 'modulo1' },
    { id: 'b', tipoCalificacion: 'interactiva', programa: 'Belleza Integral', modulo: 'modulo1' },
    { id: 'c', tipoCalificacion: 'manual', programa: 'Panadería y Pastelería', modulo: 'modulo1' },
    { id: 'd', tipoCalificacion: 'manual', programa: 'Belleza Integral', modulo: 'modulo2' }
];

test('pondera actividades individuales, pendientes como cero y sin mezclar módulos ni programas', () => {
    const resumen = grades.resumenModulo({
        programa: 'Belleza Integral', modulo: 1, config, actividades,
        entregas: [
            { actividadId: 'a', tipoCalificacion: 'manual', calificada: true, nota: 100 },
            { actividadId: 'c', tipoCalificacion: 'manual', calificada: true, nota: 100 },
            { actividadId: 'd', tipoCalificacion: 'manual', calificada: true, nota: 100 }
        ]
    });
    assert.equal(resumen.actividades, 3);
    assert.equal(resumen.total, 3);
});

test('usa la nota manual incluso si es cero y la reescala con su peso de origen', () => {
    const resumen = grades.resumenModulo({
        programa: 'Belleza Integral', modulo: 'modulo1', config, actividades,
        calificacion: { actividades: 0, evaluaciones: 1, practica: 3, feria: 0.5 },
        entregas: [{ actividadId: 'a', tipoCalificacion: 'manual', calificada: true, nota: 100 }]
    });
    assert.equal(resumen.actividades, 0);
    assert.equal(resumen.practica, 1.5);
    assert.equal(resumen.total, 3);
    const nueva = grades.resumenModulo({
        programa: 'Belleza Integral', modulo: 1, config,
        calificacion: { practica: 2, pesosBase: { practica: 4 } }
    });
    assert.equal(nueva.practica, 1.5);
});

test('combina calificaciones parciales duplicadas conservando cada nota y su peso de origen', () => {
    const combinado = grades.combinarCalificaciones([
        { idCalificacion: 'a', actividades: 0.8, practica: 4, pesosBase: { practica: 6 }, fechaActualizacion: '2025-01-01' },
        { idCalificacion: 'b', evaluaciones: 1, practica: 2, pesosBase: { practica: 3 }, fechaActualizacion: '2025-02-01' }
    ]);
    assert.equal(combinado.actividades, 0.8);
    assert.equal(combinado.evaluaciones, 1);
    assert.equal(combinado.practica, 2);
    assert.equal(combinado.pesosBase.practica, 3);
    assert.equal(grades.resumenModulo({ modulo: 1, programa: 'Belleza Integral', config, calificacion: combinado }).practica, 2);
});

test('usa la última entrega calificada y asigna evaluaciones a su módulo de catálogo', () => {
    const evaluaciones = grades.prepararEvaluaciones([
        { evaluacionId: 'e', modulo: 'modulo2', calificacion: 100, fechaEnvio: '2025-01-01' },
        { evaluacionId: 'e', calificacion: 50, fechaEnvio: '2025-02-01' }
    ], [{ id: 'e', modulo: 'modulo1' }]);
    const resumen = grades.resumenModulo({
        programa: 'Belleza Integral', modulo: 1, config, actividades,
        entregas: [
            { actividadId: 'a', tipoCalificacion: 'manual', calificada: true, nota: 100, fecha: '2025-01-01' },
            { actividadId: 'a', tipoCalificacion: 'manual', calificada: true, nota: 0, fecha: '2025-02-01' },
            { actividadId: 'b', tipoCalificacion: 'interactiva', puntaje: 100 }
        ],
        evaluaciones
    });
    assert.equal(resumen.actividades, 1);
    assert.equal(resumen.evaluaciones, 1);
    assert.equal(resumen.total, 2);
});

test('rúbrica automática cuenta frases completas sin distinguir tildes y no inventa criterios', () => {
    assert.equal(grades.calificarRubrica('Me lavo las manos y limpio el área.', ['lavó las manos', 'desinfección']).nota, 50);
    assert.equal(grades.calificarRubrica('salud', ['sal']).nota, 0);
    assert.equal(grades.calificarRubrica('Respuesta', []), null);
});

test('mantiene la última nota histórica registrada sin recalcular entregas antiguas', () => {
    const opciones = { programa: 'Belleza Integral', modulo: 1, config, actividades };
    const intentos = [
        { actividadId: 'b', tipoCalificacion: 'interactiva', puntaje: 90, fecha: '2025-01-01' },
        { actividadId: 'b', tipoCalificacion: 'interactiva', puntaje: 50, fecha: '2025-02-01' }
    ];
    assert.equal(grades.resumenModulo({ ...opciones, entregas: intentos }).detalle.actividades.find(a => a.clave === 'interactiva:b').nota, 50);
    intentos.push({ actividadId: 'b', tipoCalificacion: 'interactiva', puntaje: 90, nota: 0, revisadaPorDocente: true, fecha: '2025-03-01' });
    assert.equal(grades.resumenModulo({ ...opciones, entregas: intentos }).detalle.actividades.find(a => a.clave === 'interactiva:b').nota, 0);
});

test('una nueva entrega explícita sustituye la revisión histórica sin recalificar otras entregas', () => {
    const opciones = { programa: 'Belleza Integral', modulo: 1, config, actividades };
    const entregas = [
        { actividadId: 'b', tipoCalificacion: 'interactiva', puntaje: 20, reemplazaRevisionAnterior: true, fecha: '2025-03-01' },
        { actividadId: 'b', tipoCalificacion: 'interactiva', nota: 90, revisadaPorDocente: true, fecha: '2025-02-01' },
        { actividadId: 'b', tipoCalificacion: 'interactiva', puntaje: 100, fecha: '2025-01-01' }
    ];
    assert.equal(grades.resumenModulo({ ...opciones, entregas }).detalle.actividades.find(a => a.clave === 'interactiva:b').nota, 20);
    entregas.push({ actividadId: 'b', tipoCalificacion: 'interactiva', nota: 10, revisadaPorDocente: true, fecha: '2025-04-01' });
    assert.equal(grades.resumenModulo({ ...opciones, entregas }).detalle.actividades.find(a => a.clave === 'interactiva:b').nota, 10);
});

test('asignar el módulo de una evaluación conserva el valor anterior si falla', async () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
        const start = source.indexOf('async function guardarModuloEvaluacion(');
        const end = source.indexOf('// Función para actualizar estadísticas de evaluaciones', start);
        assert.ok(start >= 0 && end > start);
        const select = { value: 'modulo2', dataset: { moduloAnterior: '' }, disabled: false };
        const evaluacion = { id: 'e' };
        const alerts = [];
        let falla = false;
        let saved;
        const context = {
            CharlotteCalificaciones: grades, evaluacionesManagerData: [evaluacion], db: {},
            confirm: () => true,
            doc: (_db, collection, id) => ({ collection, id }),
            updateDoc: async (ref, data) => {
                if (falla) throw new Error('sin permiso');
                saved = { ref, data };
            },
            alert: text => alerts.push(text),
            console: { error() {} }
        };
        vm.runInNewContext(source.slice(start, end), context);
        await context.guardarModuloEvaluacion('e', select);
        assert.equal(saved.data.modulo, 'modulo2');
        assert.equal(evaluacion.modulo, 'modulo2');
        select.value = 'modulo3';
        falla = true;
        await context.guardarModuloEvaluacion('e', select);
        assert.equal(select.value, 'modulo2');
        assert.equal(select.disabled, false);
        assert.match(alerts[0], /sin permiso/);
});

test('rechaza configuraciones inválidas y respeta actividades con peso cero', () => {
    assert.throws(() => grades.pesos({ actividades: 1, evaluaciones: 2, practica: 3, feria: 1 }));
    assert.equal(grades.resumenModulo({
        programa: 'Belleza Integral', modulo: 1, actividades,
        config: { ...config, actividades: { 'manual:a': 0, 'interactiva:b': 0 } }
    }).actividades, 0);
});

test('excluye actividades de otras sedes y horarios, pero conserva las vencidas', () => {
    const resumen = grades.resumenModulo({
        estudiante: { programa: 'Belleza Integral', sede: 'Carapungo', horario: 'Sábado Matutina' },
        modulo: 1,
        actividades: [
            { id: 'a', programa: 'Belleza Integral', modulo: 1, sedes: ['Carapungo'], fechaFin: '2020-01-01' },
            { id: 'b', programa: 'Belleza Integral', modulo: 1, visiblePara: ['Sangolquí-Sábado Matutina'] },
            { id: 'c', programa: 'Belleza Integral', modulo: 1, horarios: ['Domingo Matutina'] },
            { id: 'd', programa: 'Belleza Integral', modulo: 1, fechaInicio: '2999-01-01' }
        ],
        entregas: [{ actividadId: 'a', calificada: true, nota: 100 }]
    });
    assert.equal(resumen.actividades, 1);
});

test('la vista del estudiante combina todas las fuentes automáticas sin escribir en Firestore', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'app.js'), 'utf8');
    const nombresStart = source.indexOf('function obtenerNombresModulosCalificaciones(');
    const nombresEnd = source.indexOf('function verDetalleModuloCalificaciones(', nombresStart);
    const start = source.indexOf('async function loadCalificaciones() {');
    const end = source.indexOf('async function loadIndividualActivities(', start);
    assert.ok(nombresStart >= 0 && nombresEnd > nombresStart && start >= 0 && end > start);
    const user = { id: 'uid-1', email: 'Alumno@ejemplo.test', programa: 'Belleza Integral' };
    const data = {
        calificaciones_modulos: [{ estudianteId: user.email, modulo: 'modulo1', feria: 0.5, pesosBase: { feria: 1 } }],
        activities: [actividades[0]],
        entregas: [{ estudianteId: user.email, actividadId: 'a', calificada: true, nota: 100 }],
        actividades_interactivas: [], entregas_interactivas: [], resultados_evaluaciones: [], respuestasEvaluaciones: [], evaluaciones: [],
        clasesInteractivas: [{ id: 'c', titulo: 'Clase', programa: 'Belleza Integral', modulo: 'modulo1', visible: true }],
        clasesInteractivasProgreso: [{ estudianteId: user.email, claseId: 'c', completada: true, notaFinal: 5 }],
        foros: [{ id: 'f', titulo: 'Foro', status: 'approved', modulo: 'modulo1', autorId: 'otro' }],
        respuestasForos: [{ foroId: 'f', autorId: 'uid-1' }],
        teacher_grades: [{ studentEmail: user.email, modulo: 'modulo1', componente: 'practica', puntaje: 15, escalaMaxima: 20 }],
        asistencias: [{ estudianteEmail: user.email, estado: 'presente' }, { estudianteEmail: user.email, estado: 'ausente' }]
    };
    const snapshot = rows => {
        const docs = rows.map((row, i) => ({ id: row.id || String(i), data: () => row }));
        return { docs, forEach: fn => docs.forEach(fn) };
    };
    const elements = { gradesContainer: { appendChild() {} }, asistenciaResumenCalif: {} };
    for (let i = 1; i <= 4; i++) for (const suffix of ['Actividades', 'Evaluaciones', 'Practica', 'Feria']) {
        elements[`modulo${i}${suffix}`] = {};
        elements[`modulo${i}Fuente${suffix}`] = {};
    }
    const totals = {};
    const writes = [];
    const context = {
        CharlotteCalificaciones: grades,
        sessionStorage: { getItem: () => JSON.stringify(user) },
        document: { getElementById: id => elements[id] || {}, createElement: () => ({ style: {} }) },
        window: {},
        db: {},
        collection: (_db, name) => ({ name }),
        where: (field, _op, value) => ({ field, value }),
        query: (ref, filter) => ({ ...ref, filter }),
        getDocs: async ref => snapshot((data[ref.name] || []).filter(row => !ref.filter || row[ref.filter.field] === ref.filter.value)),
        doc: (_db, name, id) => ({ name, id }),
        getDoc: async () => ({ exists: () => true, data: () => ({ modulos: { modulo1: config } }) }),
        setDoc: async () => writes.push('setDoc'), updateDoc: async () => writes.push('updateDoc'), addDoc: async () => writes.push('addDoc'),
        renderModulosCalificaciones() {},
        actualizarScoreModulo: (i, total) => { totals[i] = total; },
        actualizarTotalFinal() {},
        loadIndividualActivities: async () => {},
        console
    };
    vm.runInNewContext(source.slice(nombresStart, nombresEnd) + source.slice(start, end), context);
    await context.loadCalificaciones();
    // Actividades: entrega (nota 100, peso 3) + clase 5/10 (nota 50, peso 1) + foro con participación (100, peso 1) ⇒ 450/5 = 90% de 4 puntos
    assert.equal(elements.modulo1Actividades.textContent, '3.6');
    assert.match(elements.modulo1FuenteActividades.innerHTML, /Autom/);
    assert.equal(elements.modulo1Practica.textContent, '2.3');
    assert.equal(elements.modulo1Feria.textContent, '0.5');
    assert.match(elements.modulo1FuentePractica.innerHTML, /Docente/);
    assert.match(elements.modulo1FuenteFeria.innerHTML, /Manual/);
    assert.match(elements.asistenciaResumenCalif.textContent, /50%/);
    assert.equal(totals[2], 0);
    assert.deepEqual(writes, []);
});

test('clases pendientes cuentan cero, foros sin participación cuentan cero y los foros sin aprobar o sin módulo no cuentan', () => {
    const estudiante = { id: 'u1', email: 'a@b.test', programa: 'Belleza Integral', sede: 'Carapungo', horario: 'Sábado Matutina' };
    const catalogo = [
        { id: 'c1', tipoCalificacion: 'clase', modulo: 'modulo1', visible: true, programa: 'Belleza Integral' },
        { id: 'c2', tipoCalificacion: 'clase', modulo: 'modulo1', visible: true, programa: 'Belleza Integral' },
        { id: 'c3', tipoCalificacion: 'clase', modulo: 'modulo1', visible: false, programa: 'Belleza Integral' },
        { id: 'f1', tipoCalificacion: 'foro', modulo: 'modulo1', status: 'approved', approvedPrograms: [], autorId: 'admin' },
        { id: 'f2', tipoCalificacion: 'foro', modulo: 'modulo1', status: 'pending', autorId: 'admin' },
        { id: 'f3', tipoCalificacion: 'foro', status: 'approved', autorId: 'admin' },
        { id: 'f4', tipoCalificacion: 'foro', modulo: 'modulo1', status: 'approved', approvedPrograms: ['Panadería y Pastelería'], autorId: 'admin' }
    ];
    const resumen = grades.resumenModulo({
        estudiante, modulo: 1, config, actividades: catalogo,
        progresoClases: [{ claseId: 'c1', completada: true, notaFinal: 10 }, { claseId: 'c2', completada: false, notaFinal: 9 }],
        respuestasForos: []
    });
    assert.equal(resumen.detalle.actividades.length, 3);
    assert.equal(resumen.actividades, 4 * (100 + 0 + 0) / 3 / 100);
    const conParticipacion = grades.resumenModulo({
        estudiante, modulo: 1, config, actividades: catalogo,
        respuestasForos: [{ foroId: 'f1', autorId: 'U1' }]
    });
    assert.equal(conParticipacion.detalle.actividades.find(item => item.clave === 'foro:f1').nota, 100);
});

test('práctica y feria salen de las notas del docente, se promedian y la nota manual del admin tiene prioridad', () => {
    const notasDocente = [
        { modulo: 'Modulo 1', componente: 'Práctica', puntaje: 18, escalaMaxima: 20 },
        { modulo: 'modulo1', componente: 'practica', puntaje: 5, escalaMaxima: 10 },
        { modulo: 'modulo1', componente: 'Feria', puntaje: 100 },
        { modulo: 'modulo2', componente: 'feria', puntaje: 0 },
        { modulo: 'modulo1', componente: 'Evaluacion', puntaje: 50 }
    ];
    const base = { programa: 'Belleza Integral', modulo: 1, config, notasDocente };
    const auto = grades.resumenModulo(base);
    assert.equal(auto.practica, 3 * 0.7);
    assert.equal(auto.feria, 1);
    assert.deepEqual({ ...auto.fuentes }, { actividades: 'sin-datos', evaluaciones: 'sin-datos', practica: 'docente', feria: 'docente' });
    assert.equal(auto.detalle.docente.sinClasificar, 1);

    const manual = grades.resumenModulo({ ...base, calificacion: { practica: 6, pesosBase: { practica: 6 } } });
    assert.equal(manual.practica, 3);
    assert.equal(manual.fuentes.practica, 'manual');
    assert.equal(manual.automatico.practica, 3 * 0.7);

    assert.throws(() => grades.resumenModulo({ ...base, notasDocente: [{ modulo: 'modulo1', componente: 'feria', puntaje: 30, escalaMaxima: 20 }] }));
});

test('el promedio final incluye los cuatro módulos y la asistencia solo se informa', () => {
    const resumenes = { modulo1: { total: 8 }, modulo2: { total: 4 } };
    assert.equal(grades.promedioFinal(resumenes), 3);
    assert.deepEqual({ ...grades.resumenAsistencia([{ estado: 'presente' }, { estado: 'ausente' }, { estado: 'justificada' }, { estado: 'presente' }]) },
        { presentes: 2, ausentes: 1, justificadas: 1, total: 4, porcentaje: 50 });
    assert.equal(grades.resumenAsistencia([]).porcentaje, null);
    const html = grades.detalleHtml(grades.resumenModulo({ programa: 'Belleza Integral', modulo: 1, config, actividades: [{ id: 'x', tipoCalificacion: 'manual', programa: 'Belleza Integral', modulo: 1, titulo: '<b>Inyección</b>' }] }), 'Módulo <1>');
    assert.ok(!html.includes('<b>') && html.includes('&lt;b&gt;Inyección&lt;/b&gt;') && html.includes('Módulo &lt;1&gt;'));
});

test('guardar pesos conserva la base anterior y comunica fallos de Firestore', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const start = source.indexOf('async function saveCalifModuleWeights(');
    const end = source.indexOf('function editCalifModuleWeights(', start);
    assert.ok(start >= 0 && end > start);
    const alerts = [];
    let guardado;
    let recargas = 0;
    let falla = false;
    const button = { disabled: false };
    const inputs = Object.fromEntries(Object.entries(config.pesos).map(([key, value]) => [key, { value: String(value) }]));
    const actividad = { value: '3', dataset: { actividadPeso: 'manual:a' } };
    const modal = {
        dataset: { programa: 'Belleza Integral' }, removed: false,
        querySelector: selector => selector === '[data-save-pesos]' ? button : inputs[selector.match(/"([^"]+)"/)[1]],
        querySelectorAll: () => [actividad],
        remove() { this.removed = true; }
    };
    const context = {
        CharlotteCalificaciones: grades,
        getCalifModuleLabels: () => ({ modulo1: 'Módulo 1' }),
        window: { califProgramConfigs: { 'belleza integral': { modulos: { modulo1: config } } } },
        localStorage: { getItem: () => null },
        db: {},
        doc: (_db, collection, id) => ({ collection, id }),
        setDoc: async (ref, value) => {
            if (falla) throw new Error('sin permiso');
            guardado = { ref, value };
        },
        loadCalificacionesList: async () => { recargas++; },
        alert: message => alerts.push(message),
        console: { error() {} }
    };
    vm.runInNewContext(source.slice(start, end), context);
    assert.equal(await context.saveCalifModuleWeights('modulo1', modal), true);
    assert.equal(guardado.ref.id, 'belleza integral');
    assert.equal(guardado.value.modulos.modulo1.pesosOriginales.practica, 6);
    assert.equal(guardado.value.modulos.modulo1.actividades['manual:a'], 3);
    assert.equal(recargas, 1);
    assert.equal(modal.removed, true);

    falla = true;
    modal.removed = false;
    assert.equal(await context.saveCalifModuleWeights('modulo1', modal), false);
    assert.equal(modal.removed, false);
    assert.equal(button.disabled, false);
    assert.match(alerts[0], /sin permiso/);
});
