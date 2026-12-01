'use strict';
const test = require('node:test');
const { after } = test;
const assert = require('node:assert/strict');
const path = require('node:path');

const { crearFirestoreFalso } = require('./helpers/firestore-falso.cjs');
const Senal = require(path.join(__dirname, '..', 'js', 'video', 'signaling.js'));

const esperar = ms => new Promise(resolver => setTimeout(resolver, ms));
const asentar = () => esperar(15);
const abiertas = [];
// Si una prueba falla antes de limpiar, los temporizadores de presencia mantendrían vivo el proceso
after(() => Promise.all(abiertas.map(senal => senal.disconnect())));

function entorno(opciones) {
    const falso = crearFirestoreFalso(opciones);
    falso.docs.set('videoRooms/sala', { name: 'Clase', active: true, status: 'scheduled', kicked: [] });
    const sesiones = [];
    const unir = async (uid, { staff = false, name = uid } = {}) => {
        const senal = Senal.crear({ firebase: falso.firebase, db: falso.db, roomId: 'sala', usuario: { uid, name, email: `${uid}@ejemplo.test`, isStaff: staff } });
        abiertas.push(senal);
        const registro = { senal, eventos: [] };
        ['room-joined', 'user-joined', 'user-left', 'offer', 'answer', 'ice-candidate', 'chat-message', 'user-media-state', 'hand-raised',
            'listen-only-mode', 'reaction', 'mute-participant', 'kick-participant', 'room-closed', 'recording-state', 'user-screen-share-started', 'error']
            .forEach(nombre => senal.on(nombre, carga => { registro.eventos.push([nombre, carga]); }));
        registro.de = nombre => registro.eventos.filter(([n]) => n === nombre).map(([, c]) => c);
        sesiones.push(registro);
        await senal.emit('join-room', {});
        await asentar();
        return registro;
    };
    const limpiar = () => Promise.all(sesiones.map(s => s.senal.disconnect()));
    return { ...falso, unir, limpiar };
}

test('el primero entra solo y los siguientes reciben la lista y avisan a los demás una sola vez', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true, name: 'Prof. Ana' });
    assert.deepEqual(docente.de('room-joined')[0].participants, []);

    const alumno = await e.unir('alumno1', { name: 'Luis' });
    const lista = alumno.de('room-joined')[0].participants;
    assert.equal(lista.length, 1);
    assert.equal(lista[0].userName, 'Prof. Ana');
    assert.equal(lista[0].isAdmin, true);

    const avisos = docente.de('user-joined');
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].userName, 'Luis');
    assert.equal(avisos[0].isAdmin, false);
    assert.equal(avisos[0].socketId, alumno.senal.id);
    await e.limpiar();
});

test('treinta participantes se anuncian, reciben la lista vigente y salen sin señales pendientes', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true, name: 'Prof. Ana' });
    const alumnos = [];
    for (let index = 1; index <= 29; index++) {
        alumnos.push(await e.unir(`alumno${index}`, { name: `Alumno ${index}` }));
    }

    assert.equal(alumnos.at(-1).de('room-joined')[0].participants.length, 29);
    assert.equal(docente.de('user-joined').length, 29);
    assert.equal(alumnos[0].de('user-joined').length, 28);

    await e.limpiar();
    const participantes = [...e.docs.keys()].filter(ruta => ruta.includes('/participants/'));
    assert.equal(participantes.length, 0);
});

test('ofertas, respuestas y candidatos llegan al destinatario, en orden, y se borran al leerlos', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const alumno = await e.unir('alumno1');

    await alumno.senal.emit('offer', { to: docente.senal.id, offer: { type: 'offer', sdp: 'x' } });
    alumno.senal.emit('ice-candidate', { to: docente.senal.id, candidate: { candidate: 'c1' } });
    alumno.senal.emit('ice-candidate', { to: docente.senal.id, candidate: { toJSON: () => ({ candidate: 'c2' }) } });
    await esperar(320);

    assert.deepEqual(docente.de('offer'), [{ from: alumno.senal.id, offer: { type: 'offer', sdp: 'x' } }]);
    assert.deepEqual(docente.de('ice-candidate').map(c => c.candidate.candidate), ['c1', 'c2']);
    const senales = [...e.docs.keys()].filter(ruta => ruta.startsWith('videoRooms/sala/signals/'));
    assert.equal(senales.length, 0, 'las señales leídas se eliminan');

    await docente.senal.emit('answer', { to: alumno.senal.id, answer: { type: 'answer', sdp: 'y' } });
    await asentar();
    assert.deepEqual(alumno.de('answer'), [{ from: docente.senal.id, answer: { type: 'answer', sdp: 'y' } }]);
    await e.limpiar();
});

test('los candidatos se agrupan en un solo documento', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const alumno = await e.unir('alumno1');
    for (let i = 0; i < 12; i++) alumno.senal.emit('ice-candidate', { to: docente.senal.id, candidate: { candidate: 'c' + i } });
    const antes = [...e.docs.keys()].filter(r => r.includes('/signals/')).length;
    await esperar(280);
    assert.equal(antes, 0);
    assert.equal(docente.de('ice-candidate').length, 12);
    await e.limpiar();
});

test('una señal que llega antes del aviso de entrada primero registra al participante', async () => {
    const e = entorno({ retardoOyentes: { participants: 60 } });
    const docente = await e.unir('docente', { staff: true });
    const alumno = await e.unir('alumno1');
    await alumno.senal.emit('offer', { to: docente.senal.id, offer: { sdp: 'z' } });
    await esperar(200);
    const orden = docente.eventos.map(([n]) => n).filter(n => n === 'user-joined' || n === 'offer');
    assert.deepEqual(orden, ['user-joined', 'offer'], 'user-joined una vez y antes de la oferta');
    await e.limpiar();
});

test('estado de medios, mano, solo escuchar y grabación se reflejan en los demás', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const alumno = await e.unir('alumno1', { name: 'Luis' });

    await alumno.senal.emit('media-state-change', { audio: false, video: true });
    await alumno.senal.emit('hand-raised', { raised: true });
    await alumno.senal.emit('listen-only-mode', { enabled: true });
    await docente.senal.emit('recording-state', { recording: true });
    await asentar();

    assert.deepEqual(docente.de('user-media-state')[0], { socketId: alumno.senal.id, audio: false, video: true });
    assert.equal(docente.de('hand-raised')[0].raised, true);
    assert.equal(docente.de('listen-only-mode')[0].enabled, true);
    assert.equal(alumno.de('recording-state')[0].recording, true);
    await e.limpiar();
});

test('el chat llega a todos y quien entra después ve el historial', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true, name: 'Prof. Ana' });
    const alumno = await e.unir('alumno1', { name: 'Luis' });
    await alumno.senal.emit('chat-message', { message: 'Hola profe' });
    await asentar();
    assert.equal(docente.de('chat-message')[0].message, 'Hola profe');
    assert.equal(docente.de('chat-message')[0].userName, 'Luis');

    const tarde = await e.unir('alumno2');
    assert.deepEqual(tarde.de('chat-message').map(m => m.message), ['Hola profe']);
    await e.limpiar();
});

test('silenciar solo afecta al elegido y las reacciones llegan a los demás', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const a = await e.unir('alumno1');
    const b = await e.unir('alumno2');

    await docente.senal.emit('mute-participant', { socketId: a.senal.id, reason: 'Hay eco' });
    await b.senal.emit('reaction', { reaction: '👍' });
    await asentar();

    assert.deepEqual(a.de('mute-participant'), [{ reason: 'Hay eco' }]);
    assert.equal(b.de('mute-participant').length, 0);
    assert.equal(docente.de('reaction')[0].reaction, '👍');
    assert.equal(b.de('reaction').length, 0, 'no recibe su propia reacción');
    await e.limpiar();
});

test('expulsar avisa al elegido, lo saca de la lista y le impide volver a entrar', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const a = await e.unir('alumno1');
    const b = await e.unir('alumno2');

    await docente.senal.emit('kick-participant', { socketId: a.senal.id, reason: 'Interrumpe' });
    await asentar();

    assert.ok(a.de('kick-participant').length >= 1);
    assert.equal(b.de('user-left').filter(x => x.socketId === a.senal.id).length, 1);
    assert.deepEqual(e.docs.get('videoRooms/sala').kicked, ['alumno1']);
    assert.equal(e.docs.has(`videoRooms/sala/participants/${a.senal.id}`), false);
    await e.limpiar();
});

test('terminar la clase cierra la sala para todos', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const alumno = await e.unir('alumno1');
    await docente.senal.emit('end-class', {});
    await asentar();
    assert.ok(alumno.de('room-closed').length >= 1);
    assert.equal(e.docs.get('videoRooms/sala').status, 'ended');
    await e.limpiar();
});

test('ignora a quienes llevan más de dos minutos y medio sin dar señales de vida', async () => {
    let reloj = 1_000_000;
    const e = entorno({ ahora: () => reloj });
    e.docs.set('videoRooms/sala/participants/fantasma_abcd', { uid: 'fantasma', name: 'Fantasma', isStaff: false, lastSeen: new e.Marca(reloj - 400_000) });
    e.docs.set('videoRooms/sala/participants/activo_abcd', { uid: 'activo', name: 'Activo', isStaff: false, lastSeen: new e.Marca(reloj - 20_000) });
    const alumno = await e.unir('alumno1');
    assert.deepEqual(alumno.de('room-joined')[0].participants.map(p => p.userName), ['Activo']);
    await e.limpiar();
});

test('al salir se elimina su presencia, los demás son avisados y se guarda la asistencia', async () => {
    let reloj = 5_000_000;
    const e = entorno({ ahora: () => reloj });
    const docente = await e.unir('docente', { staff: true });
    const alumno = await e.unir('alumno1', { name: 'Luis' });
    assert.equal(e.docs.get('videoRooms/sala/attendance/alumno1').joins, 1);

    reloj += 95_000;
    await alumno.senal.disconnect();
    await asentar();

    assert.equal(e.docs.has(`videoRooms/sala/participants/${alumno.senal.id}`), false);
    assert.equal(docente.de('user-left')[0].socketId, alumno.senal.id);
    const asistencia = e.docs.get('videoRooms/sala/attendance/alumno1');
    assert.equal(asistencia.open, false);
    assert.equal(asistencia.name, 'Luis');
    assert.ok(asistencia.totalSeconds >= 0);
    assert.ok(asistencia.lastLeaveAt);
    await e.limpiar();
});

test('reingresar suma un ingreso sin perder la primera entrada', async () => {
    const e = entorno();
    const primera = await e.unir('alumno1');
    const inicial = e.docs.get('videoRooms/sala/attendance/alumno1').firstJoinAt;
    await primera.senal.disconnect();
    await e.unir('alumno1');
    const asistencia = e.docs.get('videoRooms/sala/attendance/alumno1');
    assert.equal(asistencia.joins, 2);
    assert.equal(asistencia.firstJoinAt.toMillis(), inicial.toMillis());
    await e.limpiar();
});

test('si las reglas rechazan la entrada avisa con un mensaje claro y no queda conectado', async () => {
    const e = entorno({ denegar: (operacion, ruta) => operacion === 'write' && ruta.includes('/participants/') });
    const alumno = await e.unir('alumno1');
    assert.match(alumno.de('error')[0].message, /No tienes acceso/);
    assert.equal(alumno.de('room-joined').length, 0);
    assert.equal(alumno.senal.connected, false);
    await e.limpiar();
});

test('dos pestañas del mismo usuario no se pisan: cada señal la procesa solo su destinataria', async () => {
    const e = entorno();
    const docente = await e.unir('docente', { staff: true });
    const alumnoA = await e.unir('alumno1');
    const alumnoB = await e.unir('alumno1');
    assert.notEqual(alumnoA.senal.id, alumnoB.senal.id);

    await docente.senal.emit('offer', { to: alumnoA.senal.id, offer: { sdp: 'solo-A' } });
    await asentar();
    assert.equal(alumnoA.de('offer').length, 1);
    assert.equal(alumnoB.de('offer').length, 0);
    await e.limpiar();
});

test('identificadores de sesión: formato aceptado por las reglas y uid recuperable', () => {
    const interno = Senal._internos;
    for (let i = 0; i < 50; i++) {
        const pid = interno.nuevoIdSesion('Ab12Cd34');
        assert.match(pid, /^Ab12Cd34_[A-Za-z0-9]{4,12}$/);
        assert.equal(interno.uidDeSesion(pid), 'Ab12Cd34');
    }
});
