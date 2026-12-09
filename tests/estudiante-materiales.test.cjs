'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const VideoUtils = require('../js/video/video-utils.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'app.js'), 'utf8');
const start = source.indexOf('function renderMateriales()');
const end = source.indexOf('function volverAModulos()', start);
assert.ok(start >= 0 && end > start);
const code = source.slice(start, end);

function harness(materiales) {
    const bucket = 'charlotte-a0d47.firebasestorage.app';
    const container = { innerHTML: '', querySelectorAll: () => [] };
    const body = {
        replaceChildren(element) { this.child = element; this.textContent = ''; },
        textContent: ''
    };
    const dialog = {
        showModal() { this.open = true; },
        close() { this.open = false; this.onclose(); }
    };
    const title = {};
    const link = {};
    const close = {};
    const elements = {
        materialesList: container, materialViewer: dialog, materialViewerBody: body,
        materialViewerTitle: title, materialViewerLink: link, materialViewerClose: close
    };
    const stored = {};
    const alerts = [];
    const context = {
        filteredMateriales: materiales,
        window: { FIREBASE_CONFIG: { storageBucket: bucket }, VideoUtils },
        document: {
            getElementById: id => elements[id],
            createElement: tag => ({
                tag, setAttribute(name, value) { this[name] = value; }
            })
        },
        sessionStorage: { getItem: () => JSON.stringify({ programa: 'Belleza Integral' }) },
        localStorage: { setItem: (key, value) => { stored[key] = value; } },
        updateDashboard() {}, alert: message => alerts.push(message), URL
    };
    vm.runInNewContext(code, context);
    return { context, container, dialog, body, title, link, close, stored, alerts };
}

function material(tipo = 'pdf') {
    return {
        id: 'm1', titulo: 'Guía', tipo, storagePath: 'materiales/uniqueId',
        nombreArchivo: 'guia.pdf',
        url: 'https://firebasestorage.googleapis.com/v0/b/charlotte-a0d47.firebasestorage.app/o/materiales%2FuniqueId?alt=media&token=token'
    };
}

test('muestra el visor para archivos propios y conserva los enlaces anteriores', () => {
    const ctx = harness([material(), { id: 'viejo', tipo: 'link', titulo: 'Enlace', url: 'https://example.com' }]);
    ctx.context.renderMateriales();
    assert.match(ctx.container.innerHTML, /onclick="abrirMaterial\(0\)"/);
    assert.match(ctx.container.innerHTML, /guia\.pdf/);
    assert.match(ctx.container.innerHTML, /href="https:\/\/example\.com"/);
    assert.match(ctx.container.innerHTML, /Abrir Enlace/);
});

test('abre y cierra el visor de PDF, imagen y video y registra el acceso', () => {
    for (const [tipo, tag] of [['pdf', 'iframe'], ['imagen', 'img'], ['video', 'video']]) {
        const ctx = harness([material(tipo)]);
        ctx.context.abrirMaterial(0);
        assert.equal(ctx.dialog.open, true);
        assert.equal(ctx.body.child.tag, tag);
        assert.equal(ctx.body.child.src, material().url);
        assert.equal(ctx.stored['material-m1-completed'], 'true');
        if (tipo === 'video') assert.equal(ctx.body.child.controls, true);
        ctx.close.onclick();
        assert.equal(ctx.dialog.open, false);
        assert.equal(ctx.body.child, undefined);
    }
});

test('ofrece documentos sin visor y no inserta nombres o enlaces inseguros', () => {
    const ctx = harness([
        { ...material('docx'), titulo: '<img src=x onerror=alert(1)>', nombreArchivo: 'guia"><script>.docx' },
        { ...material(), url: 'https://example.com/archivo' }
    ]);
    ctx.context.renderMateriales();
    assert.match(ctx.container.innerHTML, /Abrir o descargar material/);
    assert.doesNotMatch(ctx.container.innerHTML, /<script>/);
    assert.doesNotMatch(ctx.container.innerHTML, /href="https:\/\/example\.com\/archivo"/);
    ctx.context.abrirMaterial(1);
    assert.match(ctx.alerts[0], /no está disponible/);
});

test('registra el acceso a documentos y enlaces anteriores al pulsarlos', () => {
    const ctx = harness([material('docx'), { id: 'anterior', tipo: 'link', url: 'https://example.com' }]);
    const links = [0, 1].map(index => ({
        dataset: { index: String(index) },
        addEventListener(_type, callback) { this.click = callback; }
    }));
    ctx.container.querySelectorAll = () => links;
    ctx.context.renderMateriales();
    links.forEach(link => link.click());
    assert.equal(ctx.stored['material-m1-completed'], 'true');
    assert.equal(ctx.stored['material-anterior-completed'], 'true');
});

test('muestra un mensaje cuando falla la carga de imagen o video', () => {
    const ctx = harness([material('imagen')]);
    ctx.context.abrirMaterial(0);
    ctx.body.child.onerror();
    assert.match(ctx.body.textContent, /No se pudo mostrar/);
    assert.equal(ctx.link.href, material().url);
});

test('Drive usa su visor restringido incluso para Word y conserva el registro de acceso', () => {
    const driveFileId = 'archivo_privado_123';
    const url = `https://drive.google.com/file/d/${driveFileId}/view`;
    const ctx = harness([{ id: 'drive', titulo: 'Documento', tipo: 'docx', almacenamiento: 'drive', driveFileId, url }]);
    ctx.context.renderMateriales();
    assert.match(ctx.container.innerHTML, /onclick="abrirMaterial\(0\)"/);
    assert.match(ctx.container.innerHTML, /Acceso restringido/);
    ctx.context.abrirMaterial(0);
    assert.equal(ctx.body.child.tag, 'iframe');
    assert.equal(ctx.body.child.src, `https://drive.google.com/file/d/${driveFileId}/preview`);
    assert.equal(ctx.link.href, url);
    assert.match(ctx.link.textContent, /Iniciar sesión con Google/);
    assert.equal(ctx.stored['material-drive-completed'], 'true');
});

test('no abre documentos Drive con identificador o URL discordante', () => {
    for (const [driveFileId, url] of [
        ['archivo_privado_123', 'https://example.com/archivo'],
        ['archivo/../privado', 'https://drive.google.com/file/d/archivo/../privado/view']
    ]) {
        const ctx = harness([{ id: 'drive', tipo: 'pdf', almacenamiento: 'drive', driveFileId, url }]);
        ctx.context.renderMateriales();
        assert.doesNotMatch(ctx.container.innerHTML, /onclick="abrirMaterial/);
        ctx.context.abrirMaterial(0);
        assert.equal(ctx.dialog.open, undefined);
        assert.match(ctx.alerts[0], /no está disponible/);
    }
});
