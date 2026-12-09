'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');

function browser(options = {}) {
    const actions = [];
    const document = {
        readyState: 'complete', getElementById: () => null,
        createElement: tag => ({ tag, style: {}, setAttribute() {} })
    };
    const context = { document, console: { error() {} }, alert() {}, window: {
        CharlotteArchivos: {
            request: async (_url, config) => {
                const body = JSON.parse(config.body);
                actions.push(body.action);
                if (body.action === 'start') return { id: 'private-id', uploadUrl: 'https://google.test/upload' };
                if (body.action === 'finish' && options.finishError) throw new Error('incomplete');
                if (body.action === 'file') return { url: options.url, nombreArchivo: '<img src=x onerror=alert(1)>' };
                return { id: 'private-id' };
            },
            sendFile: async () => { actions.push('bytes'); }
        }
    } };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'js', 'drive-tareas.js'), 'utf8'), context);
    return { api: context.window.CharlotteTareas, actions };
}

test('la carga transmite los bytes antes de finalizar y limpia los archivos rechazados', async () => {
    const valid = browser();
    await valid.api.upload({ name: 'respuesta.pdf', size: 42 }, { kind: 'entrega', activityId: 'activity' }, () => {});
    assert.deepEqual(valid.actions, ['start', 'bytes', 'finish']);
    const invalid = browser({ finishError: true });
    await assert.rejects(invalid.api.upload({ name: 'respuesta.pdf', size: 42 }, {}, () => {}), /incomplete/);
    assert.deepEqual(invalid.actions, ['start', 'bytes', 'finish', 'discard']);
});

test('el visor rechaza direcciones ajenas y trata el nombre del archivo como texto', async () => {
    const element = { textContent: '', replaceChildren(...children) { this.children = children; } };
    await browser({ url: 'https://example.test/evil' }).api.render(element, {});
    assert.match(element.textContent, /no es válida/);
    assert.equal(element.children, undefined);
    await browser({ url: 'https://drive.google.com/file/d/archivo_privado_123/view' }).api.render(element, {});
    assert.equal(element.children[0].textContent, 'Abrir en Drive: <img src=x onerror=alert(1)>');
    assert.equal(element.children[2].src, 'https://drive.google.com/file/d/archivo_privado_123/preview');
});

function activityForm(options = {}) {
    const source = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
    const actions = [];
    const alerts = [];
    let submit, saved;
    const button = { disabled: false };
    const form = { addEventListener: (_event, handler) => { submit = handler; }, querySelector: () => button, reset() {} };
    const fields = { actividadForm: form, actividadArchivo: { files: options.file ? [{ size: 42 }] : [] }, actividadArchivoProgreso: {} };
    for (const [key, value] of Object.entries({ Title: 'Tarea', Objetivos: '', Dificultad: '', Tiempo: '',
        Programa: 'Panaderia', Modulo: '1', Materiales: '', Url: '', Desc: 'Responder', Rubrica: '' })) {
        fields[`actividad${key}`] = { value };
    }
    const context = {
        document: { getElementById: id => fields[id], querySelectorAll: () => [] },
        db: {}, collection: () => ({ doc: () => ({ id: 'new-activity', set: async value => {
            actions.push('save');
            if (options.saveError) throw new Error('save failed');
            saved = value;
        } }) }),
        actividadEditor: null, loadDashboardStats() {}, loadActividadesList() {},
        alert: message => alerts.push(message), console: { error() {} },
        window: { CharlotteTareas: {
            upload: async (_file, context) => {
                assert.equal(context.activityId, 'new-activity');
                assert.equal(context.kind, 'tarea');
                actions.push('upload'); return { id: 'attachment' };
            },
            confirm: async () => { actions.push('confirm'); },
            sync: async () => { actions.push('sync'); if (options.syncError) throw new Error('sync failed'); return { processed: 1 }; },
            discard: async () => { actions.push('discard'); }
        } }
    };
    vm.runInNewContext(source.slice(source.indexOf('// Formulario de actividades'), source.indexOf('// Formulario de materiales')), context);
    return { run: () => submit({ preventDefault() {} }), actions, alerts, button, saved: () => saved };
}

test('una actividad sin archivo no necesita Drive y conserva el flujo existente', async () => {
    const h = activityForm();
    await h.run();
    assert.deepEqual(h.actions, ['save']);
    assert.equal(h.saved().adjuntoDrive, undefined);
    assert.equal(h.saved().titulo, 'Tarea');
});

test('guarda el adjunto con el ID reservado y no elimina archivos publicados si falla la sincronización', async () => {
    const h = activityForm({ file: true, syncError: true });
    await h.run();
    assert.deepEqual(h.actions, ['upload', 'save', 'confirm', 'sync']);
    assert.equal(h.saved().adjuntoDrive.id, 'attachment');
    assert.match(h.alerts[0], /Actividad creada.*pendientes/);
    assert.equal(h.button.disabled, false);
    const failed = activityForm({ file: true, saveError: true });
    await failed.run();
    assert.deepEqual(failed.actions, ['upload', 'save', 'discard']);
    assert.equal(failed.saved(), undefined);
});
