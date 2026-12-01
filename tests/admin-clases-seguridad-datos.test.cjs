'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const student = fs.readFileSync(path.join(root, 'js', 'estudiante', 'app.js'), 'utf8');

function section(source, start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from);
    return source.slice(from, to);
}

function chunkContext() {
    const entries = [];
    let next = 0;
    const ctx = {
        db: {}, entries, Date, console,
        collection: () => ({ doc: () => ({ id: `version-${++next}` }) }),
        addDoc: async (_ref, data) => { entries.push(data); },
        query: ref => ref,
        where: () => ({}),
        getDocs: async () => ({ forEach: cb => entries.forEach(data => cb({ data: () => data })) })
    };
    const adminChunkCode = section(admin, '        async function saveContentInChunks(', '        async function loadClaseDetail(');
    const studentChunkCode = section(student, 'async function loadContentFromChunks(', 'function updateActividadesStats(');
    vm.runInNewContext(adminChunkCode + '\nthis.save = saveContentInChunks; this.readAdmin = loadContentFromChunks;', ctx);
    vm.runInNewContext(studentChunkCode + '\nthis.readStudent = loadContentFromChunks;', ctx);
    return ctx;
}

test('fragmentos versionados conservan Unicode y no mezclan ediciones ni fragmentos anteriores', async () => {
    const ctx = chunkContext();
    ctx.entries.push({ claseId: 'clase', chunkIndex: 0, totalChunks: 1, content: 'anterior' });
    const first = 'a'.repeat(199999) + '😀' + 'é'.repeat(220000);
    const v1 = await ctx.save('clase', first);
    const v2 = await ctx.save('clase', 'nuevo 😀');
    assert.ok(ctx.entries.every(item => Buffer.byteLength(item.content) < 900000));
    for (const read of [ctx.readAdmin, ctx.readStudent]) {
        assert.equal(await read('clase'), 'anterior');
        assert.equal(await read('clase', v1.chunkVersion), first);
        assert.equal(await read('clase', v2.chunkVersion), 'nuevo 😀');
    }
});

test('lectores rechazan fragmentos incompletos y duplicados y propagan errores de lectura', async () => {
    const ctx = chunkContext();
    const saved = await ctx.save('clase', 'a'.repeat(200001));
    ctx.entries.pop();
    for (const read of [ctx.readAdmin, ctx.readStudent]) {
        await assert.rejects(read('clase', saved.chunkVersion), /incompletos o duplicados/);
    }
    ctx.entries.push({ ...ctx.entries[0] });
    await assert.rejects(ctx.readStudent('clase', saved.chunkVersion), /incompletos o duplicados/);
    ctx.getDocs = async () => { throw new Error('red'); };
    await assert.rejects(ctx.readAdmin('clase', saved.chunkVersion), /red/);
    await assert.rejects(ctx.readStudent('clase', saved.chunkVersion), /red/);
});

test('si falla la escritura de un fragmento, no se devuelve una versión publicable', async () => {
    const ctx = chunkContext();
    let writes = 0;
    ctx.addDoc = async () => { if (++writes === 2) throw new Error('fallo de escritura'); };
    await assert.rejects(ctx.save('clase', 'a'.repeat(200001)), /fallo de escritura/);
});

test('al fallar una lectura el visor estudiantil no altera el documento ni marca progreso', async () => {
    const reader = section(student, 'async function loadClaseDetail(id)', '// Funciones auxiliares para la interfaz de clases');
    let writes = 0;
    let progressWrites = 0;
    let toast = '';
    const context = {
        db: {}, console, currentClaseData: null,
        doc: () => ({}),
        getDoc: async () => ({ exists: () => true, data: () => ({ programa: 'belleza', hasChunks: true }) }),
        sessionStorage: { getItem: () => JSON.stringify({ programa: 'belleza' }) },
        localStorage: { setItem: () => progressWrites++, getItem: () => null },
        document: { getElementById: () => ({}) },
        loadContentFromChunks: async () => { throw new Error('red'); },
        updateDoc: async () => writes++,
        showToast: message => { toast = message; }
    };
    vm.runInNewContext(reader + '\nthis.open = loadClaseDetail;', context);
    await context.open('clase');
    assert.equal(writes, 0);
    assert.equal(progressWrites, 0);
    assert.match(toast, /Error al cargar/);
});

test('editar y guardar conserva programación, prerrequisitos, módulo y visibilidad granular', async () => {
    let submit;
    let saved;
    const alerts = [];
    const original = {
        titulo: 'Original', descripcion: 'Descripción', programa: 'Belleza Integral', modulo: 'modulo3',
        duracion: 90, estado: 'publicado', visible: true,
        fechaPublicacion: new Date(2025, 1, 2, 10, 30, 45).getTime(),
        fechaFinalizacion: new Date(2025, 2, 2, 10, 30, 45).getTime(),
        dificultad: 'avanzado', objetivos: ['Uno', 'Dos'], materiales: ['Libro'],
        prerequisitos: ['faltante'], sedes: ['Carapungo', 'Sangolquí'],
        horarios: ['Sábado Matutina', 'Domingo Matutina'],
        visiblePara: ['Carapungo-Sábado Matutina', 'Sangolquí-Domingo Matutina'],
        contenido: '<p>Contenido original</p>'
    };
    const elements = {};
    for (const id of ['claseTitle', 'claseDesc', 'claseFechaPublicacion', 'claseFechaFinalizacion',
        'claseObjetivos', 'claseMateriales', 'claseContent', 'claseVisible', 'cancelEditBtn']) {
        elements[id] = { value: '', style: {}, scrollIntoView() {} };
    }
    for (const id of ['clasePrograma', 'claseModulo', 'claseDuracion', 'claseEstado', 'claseDificultad', 'clasePrerrequisitos']) {
        elements[id] = {
            value: '', options: [], appendChild(option) { this.options.push(option); },
            replaceChildren() { this.options = []; },
            get selectedOptions() { return this.options.filter(option => option.selected); }
        };
    }
    elements.claseForm = { addEventListener: (_event, fn) => { submit = fn; }, scrollIntoView() {}, reset() {} };
    const checkbox = value => ({ value, checked: false });
    const sedes = [checkbox('Carapungo'), checkbox('Sangolquí')];
    const horarios = [checkbox('Sábado Matutina'), checkbox('Domingo Matutina')];
    const button = {};
    const document = {
        getElementById: id => elements[id],
        createElement: () => ({}),
        querySelector: () => button,
        querySelectorAll: selector => {
            const all = selector.includes('claseHorarios') ? horarios : sedes;
            return selector.includes(':checked') ? all.filter(item => item.checked) : all;
        }
    };
    const ctx = {
        document, window: {}, console, Date, Blob,
        db: {}, sessionStorage: { getItem: () => '{}' },
        alert: text => alerts.push(text),
        doc: (_db, _collection, id) => ({ id }),
        collection: (_db, name) => name,
        getDoc: async () => ({ exists: true, data: () => original }),
        getDocs: async name => name === 'classes'
            ? { docs: [{ id: 'otra', data: () => ({ titulo: 'Otra' }) }] }
            : { forEach() {} },
        updateDoc: async (_ref, data) => { saved = data; },
        cleanObjectForFirestore: data => data,
        populateModuloSelect: () => { elements.claseModulo.options = [{ value: 'modulo3' }]; },
        showSection: async () => {}, mostrarModoClase: mode => { ctx.mode = mode; },
        loadClasesList() {}, loadDashboardStats() {}, loadContentFromChunks() { throw new Error('inesperado'); }
    };
    const edit = section(admin, '        let cargaPrerequisitosActual = 0;', '        function cancelClaseEdit()');
    const form = section(admin, '            const claseForm = document.getElementById(\'claseForm\');', '            // Formulario de actividades');
    vm.runInNewContext('let claseEditor; let claseEditorInicializando = false; let contenidoClasePendiente = null;\n' + edit + '\n' + form + '\nthis.edit = editClase;', ctx);
    await ctx.edit('clase');
    assert.equal(ctx.mode, 'manual');
    assert.equal(elements.claseModulo.value, 'modulo3');
    assert.equal(elements.claseEstado.value, 'publicada');
    assert.equal(elements.clasePrerrequisitos.selectedOptions[0].value, 'faltante');
    await submit({ preventDefault() {} });
    assert.ok(saved, alerts.join('; '));
    for (const key of ['modulo', 'fechaPublicacion', 'fechaFinalizacion', 'dificultad', 'contenido']) {
        assert.equal(saved[key], original[key], key);
    }
    for (const key of ['objetivos', 'materiales', 'prerequisitos', 'visiblePara']) {
        assert.deepEqual(Array.from(saved[key]), original[key], key);
    }
    assert.equal(saved.estado, 'publicada');
    assert.equal(saved.visible, true);
});

test('el editor conserva contenido si termina de inicializar durante la edición', async () => {
    let finish;
    let content;
    let calls = 0;
    const ctx = {
        console, window: {},
        document: { querySelector: () => ({ value: 'anterior' }) },
        ClassicEditor: { create: () => { calls++; return new Promise(resolve => { finish = resolve; }); } },
        Base64UploadAdapterPlugin() {}
    };
    const editor = section(admin, '        function initializeClaseEditor()', '        function initializeActividadEditor()');
    vm.runInNewContext('let claseEditor; let claseEditorInicializando = false; let contenidoClasePendiente = null;\n' +
        editor + '\nthis.init = initializeClaseEditor; this.setPending = value => { contenidoClasePendiente = value; };', ctx);
    ctx.init();
    ctx.init();
    ctx.setPending('<p>Contenido editado</p>');
    finish({ setData: value => { content = value; } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1);
    assert.equal(content, '<p>Contenido editado</p>');
});

test('el modal de visibilidad conserva Saquisilí y el historial usa Firebase compat', async () => {
    let modal = '';
    let history;
    const docSnapshot = { exists: true, data: () => ({
        visible: true, visiblePara: ['Saquisilí-Domingo Matutina'],
        historialCambios: [{ usuario: 'Admin', fecha: '2025-01-01', cambios: 'Editada' }]
    }) };
    const ctx = {
        console, db: {}, doc: () => ({}), getDoc: async () => docSnapshot,
        document: {
            body: { insertAdjacentHTML: (_position, value) => { modal = value; }, appendChild: value => { history = value; } },
            getElementById: () => ({ addEventListener() {} }),
            createElement: () => ({ set innerHTML(value) { this.firstElementChild = value; } })
        },
        showToast: text => { throw new Error(text); }
    };
    const visibility = section(admin, '        async function toggleClaseVisibilidad(', '        function seleccionarTodosVisibilidad()');
    const historial = section(admin, '        async function mostrarHistorialClase(', '        // =================== FUNCIONES ACTIVIDADES INTERACTIVAS');
    vm.runInNewContext(visibility + historial + '\nthis.openVisibility = toggleClaseVisibilidad; this.openHistory = mostrarHistorialClase;', ctx);
    await ctx.openVisibility('clase');
    assert.match(modal, /value="Saquisilí-Domingo Matutina" checked/);
    await ctx.openHistory('clase');
    assert.match(history, /Editada/);
});

test('el modal guarda la visibilidad granular en la colección interactiva', async () => {
    let refGuardada;
    let datosGuardados;
    let guardar;
    const snapshot = { exists: true, data: () => ({
        visible: true, sedes: ['Carapungo'], horarios: ['Domingo Matutina']
    }) };
    const ctx = {
        console, db: {},
        sessionStorage: { getItem: () => '{}' },
        doc: (_db, name, id) => ({ name, id }),
        getDoc: async () => snapshot,
        updateDoc: async (ref, data) => { refGuardada = ref; datosGuardados = data; },
        cleanObjectForFirestore: data => data,
        document: {
            body: { insertAdjacentHTML() {} },
            getElementById: id => id === 'guardarVisibilidadBtn'
                ? { addEventListener: (_event, fn) => { guardar = fn; } }
                : { remove() {} },
            querySelectorAll: () => [{ value: 'Carapungo-Domingo Matutina' }]
        },
        showToast() {}, loadClasesList() {}
    };
    const code = section(admin, '        async function toggleClaseVisibilidad(', '        async function viewEvaluacion(');
    vm.runInNewContext(code + '\nthis.open = toggleClaseVisibilidad;', ctx);
    await ctx.open('clase', 'clasesInteractivas');
    await guardar();
    assert.equal(refGuardada.name, 'clasesInteractivas');
    assert.equal(refGuardada.id, 'clase');
    assert.deepEqual(Array.from(datosGuardados.visiblePara), ['Carapungo-Domingo Matutina']);
    assert.equal(datosGuardados.visible, true);
});

test('una clase normal generada con IA se publica solo con sede y horario seleccionados', async () => {
    let saved;
    let alerts = [];
    let selected = false;
    const elements = {
        claseTitleGenerada: { value: 'Clase IA' }, claseDescGenerada: { value: 'Descripción' },
        claseProgramaIA: { value: 'Belleza Integral' }, claseModuloIA: { value: 'modulo1' },
        claseContentGeneradaEditor: { innerHTML: '<p>Contenido</p>' }, claseDuracionIA: { value: '60' },
        claseTitleIA: { value: '' }, claseTextoBaseIA: { value: '' }, claseGeneradaPreview: { style: {} }
    };
    const button = { innerHTML: 'Guardar', disabled: false };
    const ctx = {
        document: {
            getElementById: id => elements[id],
            querySelector: () => button,
            querySelectorAll: selector => selected ? [{ value: selector.includes('Sedes') ? 'Carapungo' : 'Domingo Matutina' }] : []
        },
        console, Blob, Date, db: {},
        collection: () => ({ doc: () => ({ id: 'nueva' }) }),
        setDoc: async (_ref, data) => { saved = data; },
        loadClasesList: async () => {}, allClases: [],
        alert: message => alerts.push(message)
    };
    const code = section(admin, '        async function guardarClaseGenerada()', '        // =================== FUNCIONES HISTORIAL Y AUDITORÍA');
    vm.runInNewContext('let claseEditorIA = null;\n' + code + '\nthis.save = guardarClaseGenerada;', ctx);
    await ctx.save();
    assert.equal(saved, undefined);
    assert.match(alerts[0], /sede y un horario/);
    selected = true;
    alerts = [];
    await ctx.save();
    assert.equal(saved.estado, 'publicado');
    assert.equal(saved.visible, true);
    assert.deepEqual(Array.from(saved.visiblePara), ['Carapungo-Domingo Matutina']);
    assert.match(alerts[0], /publicada/);
});
