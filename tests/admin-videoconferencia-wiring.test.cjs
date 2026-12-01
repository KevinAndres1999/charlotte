'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const videoModule = fs.readFileSync(path.join(root, 'js', 'admin', 'modules', 'videoconferencia.js'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'js', 'admin', 'admin.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'js', 'webrtc-client.js'), 'utf8');

test('admin carga el gestor, sus utilidades y sus estilos antes de inicializar módulos', () => {
    const css = admin.indexOf('css/video-gestion.css');
    const utils = admin.indexOf('js/video/video-utils.js');
    const manager = admin.indexOf('js/video/gestion-salas.js');
    const adminModule = admin.indexOf('js/admin/admin.js');

    assert.ok(css > 0);
    assert.ok(utils > 0 && utils < adminModule);
    assert.ok(manager > utils && manager < adminModule);
});

test('la navegación conserva el contenedor y carga el módulo de videoconferencia', () => {
    assert.match(admin, /id="roomsContainer"/);
    assert.match(admin, /data-section="videoconferencia"/);
    assert.match(loader, /loadAdminModule\('videoconferencia'\)/);
    assert.match(videoModule, /VideoGestion\.montar/);
    assert.match(videoModule, /getElementById\('roomsContainer'\)/);
});

test('el cliente conserva la topología central y la capacidad de treinta', () => {
    assert.match(client, /function debeConectarCon\(esPersonalRemoto\)/);
    assert.match(client, /return _authInfo\.isStaff \|\| esPersonalRemoto === true/);
    assert.match(client, /maxParticipants \|\| 30/);
});
