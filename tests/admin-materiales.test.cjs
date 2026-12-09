'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');

function extract(startText, endText) {
    const start = source.indexOf(startText);
    const end = source.indexOf(endText, start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
}

function materialFormContext(options = {}) {
    let submit;
    const writes = [];
    const deleted = [];
    const alerts = [];
    const button = { disabled: false };
    const progress = { textContent: '' };
    const file = { name: 'guia.pdf', size: 2 * 1024 * 1024 };
    const form = {
        addEventListener: (_event, handler) => { submit = handler; },
        querySelector: () => button,
        reset() { this.wasReset = true; }
    };
    const elements = {
        materialForm: form, materialTitle: { value: 'Guía' }, materialDesc: { value: 'Descripción' },
        materialPrograma: { value: 'Belleza Integral' }, materialTipo: { value: 'pdf' },
        materialArchivo: { files: [file] }, materialProgreso: progress
    };
    const ref = {
        put(uploaded) {
            assert.equal(uploaded, file);
            const task = options.uploadError ? Promise.reject(options.uploadError) : Promise.resolve();
            task.on = (_event, callback) => callback({ bytesTransferred: 1, totalBytes: 2 });
            return task;
        },
        async getDownloadURL() { return 'https://storage.example/guia'; },
        async delete() {
            deleted.push(true);
            if (options.cleanupError) throw options.cleanupError;
        }
    };
    const context = {
        document: {
            getElementById: id => elements[id],
            querySelectorAll: selector => [{ value: selector.includes('Horarios') ? 'Sábado Matutina' : 'Carapungo' }]
        },
        db: {}, collection: () => ({ doc: () => ({ id: 'uniqueId' }) }),
        storage: { ref: name => { assert.equal(name, 'materiales/uniqueId'); return ref; } },
        addDoc: async (_collection, data) => {
            if (options.saveError) throw options.saveError;
            writes.push(data);
        },
        alert: message => alerts.push(message),
        loadMaterialesList() {}, loadDashboardStats() {}, console: { error() {} }
    };
    vm.runInNewContext(extract('// Formulario de materiales', '// Formulario de cuestionarios'), context);
    return { submit: () => submit({ preventDefault() {} }), writes, deleted, alerts, button, progress, form };
}

test('publica un archivo subido con los datos compatibles con estudiantes', async () => {
    const ctx = materialFormContext();
    await ctx.submit();
    assert.equal(ctx.writes.length, 1);
    const material = ctx.writes[0];
    assert.equal(material.url, 'https://storage.example/guia');
    assert.equal(material.storagePath, 'materiales/uniqueId');
    assert.equal(material.nombreArchivo, 'guia.pdf');
    assert.equal(material.tamano, 2);
    assert.deepEqual(Array.from(material.visiblePara), ['Carapungo-Sábado Matutina']);
    assert.equal(ctx.form.wasReset, true);
    assert.equal(ctx.button.disabled, false);
});

test('no publica si la subida falla y permite reintentar', async () => {
    const ctx = materialFormContext({ uploadError: new Error('upload') });
    await ctx.submit();
    assert.equal(ctx.writes.length, 0);
    assert.equal(ctx.deleted.length, 0);
    assert.match(ctx.alerts[0], /No se pudo subir/);
    assert.equal(ctx.button.disabled, false);
});

test('elimina el archivo subido cuando falla la publicación', async () => {
    const ctx = materialFormContext({ saveError: new Error('firestore') });
    await ctx.submit();
    assert.equal(ctx.deleted.length, 1);
    assert.equal(ctx.form.wasReset, undefined);
    assert.match(ctx.progress.textContent, /No se pudo subir/);
});

test('avisa cuando no puede limpiar un archivo no publicado', async () => {
    const ctx = materialFormContext({ saveError: new Error('firestore'), cleanupError: new Error('storage') });
    await ctx.submit();
    assert.match(ctx.alerts[0], /No se pudo eliminar el archivo subido/);
    assert.equal(ctx.button.disabled, false);
});

test('al eliminar un material subido elimina su archivo; los enlaces anteriores siguen funcionando', async () => {
    const actions = [];
    let data = { storagePath: 'materiales/uniqueId' };
    const context = {
        confirm: () => true, db: {},
        doc: (_db, name, id) => ({ name, id }),
        getDoc: async () => ({ exists: true, data: () => data }),
        storage: { ref: name => ({ delete: async () => actions.push(name) }) },
        deleteDoc: async () => actions.push('document'),
        alert() {}, loadDashboardStats() {},
        document: { querySelector: () => null }, console
    };
    vm.runInNewContext(extract('async function deleteItem(collectionName, id)', '// Función para limpiar datos huérfanos'), context);
    await context.deleteItem('materials', 'id');
    assert.deepEqual(actions, ['materiales/uniqueId', 'document']);
    actions.length = 0;
    data = { url: 'https://example.com' };
    await context.deleteItem('materials', 'legacy');
    assert.deepEqual(actions, ['document']);
});

test('conserva el registro si falla la eliminación del archivo y permite reintentar si ya no existe', async () => {
    const actions = [];
    let code = 'storage/unauthorized';
    const context = {
        confirm: () => true, db: {},
        doc: (_db, name, id) => ({ name, id }),
        getDoc: async () => ({ exists: true, data: () => ({ storagePath: 'materiales/uniqueId' }) }),
        storage: { ref: () => ({ delete: async () => { throw Object.assign(new Error(code), { code }); } }) },
        deleteDoc: async () => actions.push('document'),
        alert: message => actions.push(message), loadDashboardStats() {},
        document: { querySelector: () => null }, console: { error() {} }
    };
    vm.runInNewContext(extract('async function deleteItem(collectionName, id)', '// Función para limpiar datos huérfanos'), context);
    await context.deleteItem('materials', 'id');
    assert.deepEqual(actions, ['Error al eliminar']);
    actions.length = 0;
    code = 'storage/object-not-found';
    await context.deleteItem('materials', 'id');
    assert.equal(actions[0], 'document');
});
