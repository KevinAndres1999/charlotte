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
    const context = {
        document: {
            getElementById: id => elements[id],
            querySelectorAll: selector => [{ value: selector.includes('Horarios') ? 'Sábado Matutina' : 'Carapungo' }]
        },
        window: { CharlotteDrive: { upload: async (uploaded, data, progress) => {
            assert.equal(uploaded, file);
            progress('Subiendo a Drive: 50%');
            if (options.uploadError) throw options.uploadError;
            writes.push(data);
            return options.result || { report: { processed: 1, pending: 0, errors: [] } };
        } } },
        alert: message => alerts.push(message),
        loadMaterialesList() {}, loadDashboardStats() {}, console: { error() {} }
    };
    vm.runInNewContext(extract('// Formulario de materiales', '// Formulario de cuestionarios'), context);
    return { submit: () => submit({ preventDefault() {} }), writes, alerts, button, progress, form };
}

test('publica en Drive con la asignación del formulario sin usar Firebase Storage', async () => {
    const ctx = materialFormContext();
    await ctx.submit();
    assert.equal(ctx.writes.length, 1);
    const material = ctx.writes[0];
    assert.equal(material.titulo, 'Guía');
    assert.equal(material.programa, 'Belleza Integral');
    assert.deepEqual(Array.from(material.sedes), ['Carapungo']);
    assert.deepEqual(Array.from(material.horarios), ['Sábado Matutina']);
    assert.equal(ctx.form.wasReset, true);
    assert.equal(ctx.button.disabled, false);
});

test('no publica si la subida falla y permite reintentar', async () => {
    const ctx = materialFormContext({ uploadError: new Error('upload') });
    await ctx.submit();
    assert.equal(ctx.writes.length, 0);
    assert.equal(ctx.alerts[0], 'upload');
    assert.equal(ctx.form.wasReset, undefined);
    assert.equal(ctx.button.disabled, false);
});

test('distingue publicación correcta de permisos que aún están pendientes', async () => {
    const ctx = materialFormContext({ result: { syncError: 'temporarily unavailable' } });
    await ctx.submit();
    assert.match(ctx.alerts[0], /Material publicado.*permisos pendientes/);
    assert.equal(ctx.form.wasReset, true);
    assert.equal(ctx.button.disabled, false);
});

test('al eliminar un material subido elimina su archivo; los enlaces anteriores siguen funcionando', async () => {
    const actions = [];
    let data = { storagePath: 'materiales/uniqueId' };
    const context = {
        confirm: () => true, db: {},
        doc: (_db, name, id) => ({ name, id }),
        getDoc: async () => ({ exists: true, data: () => data }),
        window: { CharlotteDrive: { remove: async () => actions.push('drive') } },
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
    actions.length = 0;
    data = { almacenamiento: 'drive' };
    await context.deleteItem('materials', 'drive-id');
    assert.deepEqual(actions, ['drive']);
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

function driveUploadContext(options = {}) {
    const actions = [];
    const xhrs = [];
    const context = {
        window: { auth: { currentUser: { getIdToken: async () => 'firebase-session' } } },
        document: { readyState: 'loading', addEventListener() {} },
        URL, console: { error() {} },
        XMLHttpRequest: class {
            constructor() { this.upload = {}; this.headers = {}; xhrs.push(this); }
            open(method, url) { this.method = method; this.url = url; }
            setRequestHeader(name, value) { this.headers[name] = value; }
            send(file) { this.file = file; this.status = options.uploadError ? 503 : 200; this.onload(); }
        },
        fetch: async (url, config) => {
            assert.equal(url, '/.netlify/functions/drive-materiales');
            assert.equal(config.headers.Authorization, 'Bearer firebase-session');
            const body = JSON.parse(config.body);
            actions.push(body);
            const failed = body.action === options.failAction || (options.cleanupError && body.action === 'delete');
            return new Response(JSON.stringify(failed ? { error: `fallo ${body.action}` } : body.action === 'start'
                ? { id: 'managed-id', uploadUrl: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=test' }
                : { processed: 1, pending: 0, errors: [] }), {
                status: failed ? 503 : 200, headers: { 'Content-Type': 'application/json' }
            });
        }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'drive-archivos.js'), 'utf8'), context);
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'drive-conexion.js'), 'utf8'), context);
    const file = { name: 'guia.pdf', size: 42, type: 'application/pdf' };
    return { actions, xhrs, file, upload: () => context.window.CharlotteDrive.upload(file, { titulo: 'Guia' }, () => {}) };
}

test('carga el archivo directamente a Google sin enviar el token Firebase a Google', async () => {
    const h = driveUploadContext();
    await h.upload();
    assert.deepEqual(h.actions.map(action => action.action), ['start', 'publish', 'sync']);
    assert.equal(h.xhrs[0].method, 'PUT');
    assert.equal(h.xhrs[0].file, h.file);
    assert.deepEqual(h.xhrs[0].headers, { 'Content-Type': 'application/pdf' });
});

test('limpia las cargas fallidas e informa si también falla la limpieza', async () => {
    for (const options of [{ uploadError: true }, { failAction: 'publish' }, { uploadError: true, cleanupError: true }]) {
        const h = driveUploadContext(options);
        await assert.rejects(h.upload(), options.cleanupError ? /No se pudo limpiar/ : /no pudo recibir|fallo publish/);
        assert.equal(h.actions.at(-1).action, 'delete');
        assert.ok(!h.actions.some(action => action.action === 'sync'));
    }
});

test('no elimina un material publicado cuando solo falla la sincronización', async () => {
    const h = driveUploadContext({ failAction: 'sync' });
    const result = await h.upload();
    assert.equal(result.syncError, 'fallo sync');
    assert.deepEqual(h.actions.map(action => action.action), ['start', 'publish', 'sync']);
});
