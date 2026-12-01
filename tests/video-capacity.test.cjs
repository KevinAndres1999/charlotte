'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'webrtc-client.js'), 'utf8');
const start = source.indexOf('function debeConectarCon(');
const end = source.indexOf('function obtenerPeer(', start);
assert.ok(start >= 0 && end > start);
const topology = source.slice(start, end);

function loadTopology(staff) {
    const context = {
        _authInfo: { isStaff: staff },
        isScreenSharing: false,
        peerConnections: new Map()
    };
    vm.runInNewContext(topology, context);
    return context;
}

function summarize(total) {
    const participants = Array.from({ length: total }, (_, index) => ({ staff: index === 0 }));
    return participants.map(local => {
        const context = loadTopology(local.staff);
        const peers = participants.filter(remote => remote !== local && context.debeConectarCon(remote.staff));
        return peers.length;
    });
}

test('una sala de cinco personas usa topología central docente-alumnos', () => {
    const outgoing = summarize(5);
    assert.equal(outgoing[0], 4);
    assert.ok(outgoing.slice(1).every(count => count === 1));
    assert.equal(outgoing.reduce((sum, count) => sum + count, 0), 8);
});

test('una sala de treinta personas usa 29 pares, no 435', () => {
    const outgoing = summarize(30);
    assert.equal(outgoing[0], 29);
    assert.ok(outgoing.slice(1).every(count => count === 1));
    assert.equal(outgoing.reduce((sum, count) => sum + count, 0), 58);
    assert.ok(outgoing.reduce((sum, count) => sum + count, 0) < 30 * 29 / 2);
});

test('el bitrate se reduce con treinta conexiones y diferencia docente de alumno', () => {
    const teacher = loadTopology(true);
    teacher.peerConnections = new Map(Array.from({ length: 29 }, (_, index) => [`peer-${index}`, {}]));
    const student = loadTopology(false);
    student.peerConnections = new Map([['teacher', {}]]);

    assert.equal(teacher.topeBitrateVideo(), 450000);
    assert.equal(student.topeBitrateVideo(), 280000);

    teacher.isScreenSharing = true;
    assert.equal(teacher.topeBitrateVideo(), 1500000);
});

test('la capacidad visible y la del gestor coinciden en treinta personas', () => {
    const roomManager = fs.readFileSync(path.join(__dirname, '..', 'js', 'video', 'gestion-salas.js'), 'utf8');
    const student = fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'modules', 'videoconferencia-estudiante.js'), 'utf8');
    assert.match(roomManager, /max="30"/);
    assert.match(roomManager, /maxParticipants \|\| 30/);
    assert.match(student, /maxParticipants \|\| 30/);
    assert.match(source, /maxParticipants \|\| 30/);
});
