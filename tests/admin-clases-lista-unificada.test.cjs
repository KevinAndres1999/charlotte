'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const start = html.indexOf('        function escaparTextoClaseAdmin(');
const end = html.indexOf('        function showModuloSelector()', start);
assert.ok(start >= 0 && end > start);
const code = html.slice(start, end);

function setup({ failInteractive = false } = {}) {
    const actions = [];
    const alerts = [];
    const buttons = [];
    const elements = {
        clasesCargaAviso: { textContent: '' },
        clasesResumen: { innerHTML: '', querySelectorAll: () => [] },
        clasesList: {
            innerHTML: '',
            querySelectorAll() {
                buttons.length = 0;
                const pattern = /data-interactiva-indice="(\d+)" data-interactiva-accion="([^"]+)"/g;
                for (const match of this.innerHTML.matchAll(pattern)) {
                    buttons.push({
                        dataset: { interactivaIndice: match[1], interactivaAccion: match[2] },
                        addEventListener(_event, fn) { this.click = fn; }
                    });
                }
                return buttons;
            }
        },
        filterProgramaClases: { value: '' },
        filterModuloClases: { value: '' },
        filterBuscarClases: { value: '' }
    };
    const clase = { titulo: 'Interactiva <script>', descripcion: 'Descripción',
        programa: 'Panadería y Pastelería', modulo: 'modulo2', estado: 'publicado',
        visible: true, horarios: ['Domingo Matutina'], sedes: ['Carapungo'], secciones: [{}] };
    const normal = { titulo: 'Clase normal', programa: clase.programa, modulo: clase.modulo };
    const snapshot = data => ({ docs: [{ id: 'mismo-id', data: () => data }] });
    const context = {
        document: {
            getElementById: id => elements[id],
            querySelector: () => ({ click: () => actions.push(['tab-editar']) })
        },
        window: { clasesModule: {
            editandoId: null,
            editarClaseInteractiva: (id, value) => actions.push(['editar', id, value.titulo]),
            cancelarEdicionInteractiva: () => actions.push(['cancelar'])
        } },
        console: { log() {}, error() {} },
        db: {},
        collection: (_db, name) => name,
        getDocs: async name => {
            if (name === 'clasesInteractivas' && failInteractive) throw new Error('red');
            return snapshot(name === 'classes' ? normal : clase);
        },
        getModuloName: modulo => modulo,
        doc: (_db, name, id) => ({ name, id }),
        getDoc: async () => ({ exists: true, data: () => clase }),
        updateDoc: async (ref, data) => actions.push(['update', ref.name, ref.id, data]),
        deleteDoc: async ref => actions.push(['delete', ref.name, ref.id]),
        toggleClaseVisibilidad: async (id, name) => actions.push(['visibilidad', name, id]),
        mostrarModoClase: mode => actions.push(['modo', mode]),
        confirm: () => true,
        alert: message => alerts.push(message)
    };
    vm.runInNewContext(code + '\nthis.load = loadClasesList; this.filter = filtrarClases;', context);
    return { context, elements, buttons, actions, alerts, clase };
}

test('agrupa clases normales e interactivas juntas y aplica los mismos filtros', async () => {
    const { context, elements, buttons } = setup();
    await context.load();
    const content = elements.clasesList.innerHTML;
    assert.match(content, /2 clases/);
    assert.match(content, /Clase normal/);
    assert.match(content, /Interactiva &lt;script&gt;/);
    assert.match(content, /Clase interactiva/);
    assert.match(content, /editClase\('mismo-id'\)/);
    assert.equal(buttons.length, 4);
    assert.match(elements.clasesResumen.innerHTML, />2<\/div>/);
    elements.filterBuscarClases.value = 'interactiva';
    context.filter();
    assert.doesNotMatch(elements.clasesList.innerHTML, /Clase normal/);
    assert.match(elements.clasesList.innerHTML, /Clase interactiva/);
    elements.filterModuloClases.value = 'modulo1';
    context.filter();
    assert.match(elements.clasesList.innerHTML, /No se encontraron clases/);
});

test('las acciones de la tarjeta usan la colección interactiva, incluso con IDs iguales', async () => {
    const { context, buttons, actions, alerts } = setup();
    await context.load();
    await buttons.find(button => button.dataset.interactivaAccion === 'ver').click();
    assert.deepEqual(actions.slice(0, 2), [['modo', 'interactiva'], ['editar', 'mismo-id', 'Interactiva <script>']]);
    await buttons.find(button => button.dataset.interactivaAccion === 'editar').click();
    assert.deepEqual(actions[4], ['tab-editar']);
    await buttons.find(button => button.dataset.interactivaAccion === 'visibilidad').click();
    assert.deepEqual(actions.find(action => action[0] === 'visibilidad'), ['visibilidad', 'clasesInteractivas', 'mismo-id']);
    await buttons.find(button => button.dataset.interactivaAccion === 'eliminar').click();
    assert.deepEqual(actions.find(action => action[0] === 'delete'), ['delete', 'clasesInteractivas', 'mismo-id']);
    assert.deepEqual(alerts, []);
});

test('si falla la carga de interactivas, conserva las normales y muestra el error', async () => {
    const { context, elements } = setup({ failInteractive: true });
    await context.load();
    assert.match(elements.clasesList.innerHTML, /Clase normal/);
    assert.match(elements.clasesCargaAviso.textContent, /No se pudieron cargar las clases interactivas/);
});
