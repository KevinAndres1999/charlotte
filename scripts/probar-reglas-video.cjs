// Prueba las reglas de videoRooms contra el motor real de Firebase (sin emulador ni Java).
// Uso: node scripts/probar-reglas-video.cjs  (requiere la llave de servicio local, solo lectura/test)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { GoogleAuth } = require('google-auth-library');

const raiz = path.join(__dirname, '..');
const llave = fs.readdirSync(raiz).find(n => /^charlotte-a0d47-firebase-adminsdk.*\.json$/.test(n));
if (!llave) throw new Error('No se encontró la llave de servicio local.');
const credenciales = JSON.parse(fs.readFileSync(path.join(raiz, llave), 'utf8'));
const reglas = fs.readFileSync(path.join(raiz, 'firestore.rules'), 'utf8');
const DOC = '/databases/(default)/documents';

const perfiles = {
    admin: { role: 'admin' },
    docente: { role: 'teacher' },
    alumno: { role: 'student', programa: 'Panadería y Pastelería', sede: 'Carapungo', horario: 'Sábado Matutina' },
    otro: { role: 'student', programa: 'Belleza Integral', sede: 'Carapungo', horario: 'Sábado Matutina' }
};
const sala = (extra = {}) => ({ data: { name: 'Clase', active: true, status: 'scheduled', createdByUid: 'docente', programa: 'Panadería y Pastelería', sedes: ['Carapungo'], horarios: [], kicked: [], ...extra } });

function mocks(uid, roomExtra) {
    const lista = [];
    for (const [id, datos] of Object.entries(perfiles)) {
        lista.push({ function: 'get', args: [{ exactValue: `${DOC}/users/${id}` }], result: { value: { data: datos } } });
        lista.push({ function: 'exists', args: [{ exactValue: `${DOC}/users/${id}` }], result: { value: true } });
    }
    lista.push({ function: 'get', args: [{ exactValue: `${DOC}/videoRooms/sala1` }], result: { value: sala(roomExtra) } });
    return lista;
}

function caso(nombre, expectation, { uid, method, ruta, nuevo, existente, roomExtra }) {
    return {
        nombre,
        expectation,
        request: { auth: { uid, token: {} }, path: `${DOC}/${ruta}`, method, ...(nuevo ? { resource: { data: nuevo } } : {}) },
        ...(existente ? { resource: { data: existente } } : {}),
        functionMocks: mocks(uid, roomExtra)
    };
}

const casos = [
    caso('docente crea sala', 'ALLOW', { uid: 'docente', method: 'create', ruta: 'videoRooms/sala1', nuevo: { name: 'Clase', createdByUid: 'docente' } }),
    caso('alumno NO crea sala', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1', nuevo: { name: 'Clase', createdByUid: 'alumno' } }),
    caso('docente no puede firmar como otro', 'DENY', { uid: 'docente', method: 'create', ruta: 'videoRooms/sala1', nuevo: { name: 'Clase', createdByUid: 'admin' } }),
    caso('alumno lee salas', 'ALLOW', { uid: 'alumno', method: 'get', ruta: 'videoRooms/sala1' }),
    caso('anónimo no lee salas', 'DENY', { uid: null, method: 'get', ruta: 'videoRooms/sala1' }),
    caso('alumno del programa entra', 'ALLOW', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/participants/alumno_ab12', nuevo: { uid: 'alumno', isStaff: false, name: 'Ana' } }),
    caso('alumno de otro programa NO entra', 'DENY', { uid: 'otro', method: 'create', ruta: 'videoRooms/sala1/participants/otro_ab12', nuevo: { uid: 'otro', isStaff: false, name: 'Luis' } }),
    caso('alumno no se declara staff', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/participants/alumno_ab12', nuevo: { uid: 'alumno', isStaff: true, name: 'Ana' } }),
    caso('alumno no usa la sesión de otro', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/participants/docente_ab12', nuevo: { uid: 'alumno', isStaff: false, name: 'Ana' } }),
    caso('docente entra a cualquier sala', 'ALLOW', { uid: 'docente', method: 'create', ruta: 'videoRooms/sala1/participants/docente_ab12', nuevo: { uid: 'docente', isStaff: true, name: 'Doc' }, roomExtra: { programa: 'Belleza Integral' } }),
    caso('expulsado NO vuelve a entrar', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/participants/alumno_ab12', nuevo: { uid: 'alumno', isStaff: false, name: 'Ana' }, roomExtra: { kicked: ['alumno'] } }),
    caso('sala finalizada NO admite entrada', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/participants/alumno_ab12', nuevo: { uid: 'alumno', isStaff: false, name: 'Ana' }, roomExtra: { status: 'ended' } }),
    caso('alumno actualiza su presencia', 'ALLOW', { uid: 'alumno', method: 'update', ruta: 'videoRooms/sala1/participants/alumno_ab12', nuevo: { uid: 'alumno', isStaff: false, name: 'Ana', audio: false }, existente: { uid: 'alumno', isStaff: false, name: 'Ana' } }),
    caso('alumno NO edita presencia ajena', 'DENY', { uid: 'alumno', method: 'update', ruta: 'videoRooms/sala1/participants/otro_ab12', nuevo: { uid: 'otro', isStaff: false, name: 'X', audio: false }, existente: { uid: 'otro', isStaff: false, name: 'Luis' } }),
    caso('docente expulsa (borra participante)', 'ALLOW', { uid: 'docente', method: 'delete', ruta: 'videoRooms/sala1/participants/alumno_ab12', existente: { uid: 'alumno' } }),
    caso('alumno NO expulsa a otro', 'DENY', { uid: 'alumno', method: 'delete', ruta: 'videoRooms/sala1/participants/otro_ab12', existente: { uid: 'otro' } }),
    caso('docente agrega a la lista de expulsados', 'ALLOW', { uid: 'docente', method: 'update', ruta: 'videoRooms/sala1', nuevo: { name: 'Clase', createdByUid: 'admin', kicked: ['alumno'] }, existente: { name: 'Clase', createdByUid: 'admin', kicked: [] } }),
    caso('alumno NO modifica la sala', 'DENY', { uid: 'alumno', method: 'update', ruta: 'videoRooms/sala1', nuevo: { name: 'Hack', createdByUid: 'docente' }, existente: { name: 'Clase', createdByUid: 'docente' } }),
    caso('envía oferta a otro', 'ALLOW', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/signals/s1', nuevo: { from: 'alumno_ab12', fromUid: 'alumno', to: 'docente_cd34', toUid: 'docente', type: 'offer', data: '{}' } }),
    caso('no suplanta el remitente', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/signals/s1', nuevo: { from: 'docente_cd34', fromUid: 'docente', to: 'x_1234', toUid: 'x', type: 'offer', data: '{}' } }),
    caso('lee sus señales', 'ALLOW', { uid: 'docente', method: 'get', ruta: 'videoRooms/sala1/signals/s1', existente: { toUid: 'docente' } }),
    caso('NO lee señales ajenas', 'DENY', { uid: 'alumno', method: 'get', ruta: 'videoRooms/sala1/signals/s1', existente: { toUid: 'docente' } }),
    caso('docente silencia', 'ALLOW', { uid: 'docente', method: 'create', ruta: 'videoRooms/sala1/events/e1', nuevo: { from: 'docente_cd34', fromUid: 'docente', type: 'mute', toPid: 'alumno_ab12' } }),
    caso('alumno NO silencia', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/events/e1', nuevo: { from: 'alumno_ab12', fromUid: 'alumno', type: 'mute', toPid: 'otro_ab12' } }),
    caso('alumno envía reacción', 'ALLOW', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/events/e1', nuevo: { from: 'alumno_ab12', fromUid: 'alumno', type: 'reaction', emoji: '👍' } }),
    caso('alumno envía chat', 'ALLOW', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/messages/m1', nuevo: { from: 'alumno_ab12', fromUid: 'alumno', text: 'Hola', name: 'Ana' } }),
    caso('chat vacío NO', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/messages/m1', nuevo: { from: 'alumno_ab12', fromUid: 'alumno', text: '', name: 'Ana' } }),
    caso('alumno escribe su asistencia', 'ALLOW', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/attendance/alumno', nuevo: { name: 'Ana' } }),
    caso('alumno NO escribe asistencia ajena', 'DENY', { uid: 'alumno', method: 'create', ruta: 'videoRooms/sala1/attendance/otro', nuevo: { name: 'Luis' } }),
    caso('alumno NO lee asistencia ajena', 'DENY', { uid: 'alumno', method: 'get', ruta: 'videoRooms/sala1/attendance/otro' }),
    caso('docente lee la asistencia', 'ALLOW', { uid: 'docente', method: 'get', ruta: 'videoRooms/sala1/attendance/alumno' })
];

(async () => {
    const auth = new GoogleAuth({ credentials: credenciales, scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
    const cliente = await auth.getClient();
    const { token } = await cliente.getAccessToken();
    const testCases = casos.map(({ nombre, ...resto }) => ({ ...resto, ...(resto.request.auth.uid === null ? { request: { ...resto.request, auth: null } } : {}) }));
    const respuesta = await fetch(`https://firebaserules.googleapis.com/v1/projects/${credenciales.project_id}:test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: reglas }] }, testSuite: { testCases } })
    });
    const cuerpo = await respuesta.json();
    if (!respuesta.ok) { console.error(JSON.stringify(cuerpo, null, 1)); process.exit(1); }
    if (cuerpo.issues?.length) { console.error('Problemas en las reglas:', JSON.stringify(cuerpo.issues, null, 1)); process.exit(1); }
    let fallos = 0;
    (cuerpo.testResults || []).forEach((resultado, i) => {
        const ok = resultado.state === 'SUCCESS';
        if (!ok) fallos++;
        console.log(`${ok ? '✔' : '✖'} ${casos[i].nombre}${ok ? '' : ' -> ' + resultado.state + ' ' + (resultado.errorPosition ? JSON.stringify(resultado.errorPosition) : '') + ' ' + (resultado.debugMessages || []).join(' | ')}`);
    });
    console.log(`\n${casos.length - fallos}/${casos.length} correctas`);
    process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
