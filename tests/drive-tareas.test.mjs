import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskService, identifyTaskUser, taskAccess, MAX_TASK_BYTES } from '../netlify/lib/drive-tareas.mjs';
import { createHandler } from '../netlify/functions/drive-tareas.mjs';
import { encryptRefreshToken } from '../netlify/functions/drive-oauth.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const fileId = 'archivo_tarea_123';
const profile = { email: 'student@example.test', role: 'student', status: 'active', programa: 'Panaderia', sede: 'Quito', horario: 'Sabado' };
const student = { uid: 'student', email: profile.email, admin: false, token: 'student-token', profiles: [profile] };
const admin = { uid: 'admin', email: 'admin@example.test', admin: true, token: 'admin-token' };
const activity = { id: 'activity', programa: 'Panaderia', visible: true, sedes: ['Quito'], horarios: ['Sabado'] };
const submissionId = `activity-${student.email}`;
const owner = { id: 'owner', type: 'user', role: 'owner', emailAddress: 'owner@example.test' };
const env = { FIREBASE_API_KEY: 'test', FIREBASE_PROJECT_ID: 'demo-charlotte', DRIVE_OAUTH_CLIENT_SECRET: 'test-secret' };
const encode = value => value === null ? { nullValue: null } : Array.isArray(value) ? { arrayValue: { values: value.map(encode) } } :
    typeof value === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)])) } } :
    typeof value === 'boolean' ? { booleanValue: value } : typeof value === 'number' ? { doubleValue: value } : { stringValue: value };
const document = (key, data) => ({ name: `projects/demo/databases/(default)/documents/${key}`,
    fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)])) });
const reply = (data, status = 200, headers = {}) => new Response(status === 204 ? null : JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json', ...headers }
});

async function harness(options = {}) {
    const record = { id, fileId, activityId: 'activity', creatorUid: student.uid, studentEmail: student.email,
        kind: options.kind || 'entrega', bytes: 42, nombreArchivo: 'respuesta.pdf', phase: 'active', createdAt: 0 };
    const values = new Map([
        ['connection', { email: owner.emailAddress, refreshToken: encryptRefreshToken('test-refresh', env.DRIVE_OAUTH_CLIENT_SECRET) }],
        ['tasks-folder', { id: 'folder' }], [`tasks/${id}`, record]
    ]);
    const versions = new Map();
    let version = 0;
    const store = {
        async get(key) { return structuredClone(values.get(key) ?? null); },
        async getWithMetadata(key) { return values.has(key) ? { data: structuredClone(values.get(key)), etag: versions.get(key) } : null; },
        async setJSON(key, value, condition = {}) {
            if ((condition.onlyIfNew && values.has(key)) ||
                (condition.onlyIfMatch && condition.onlyIfMatch !== versions.get(key))) return { modified: false };
            const etag = String(++version); values.set(key, structuredClone(value)); versions.set(key, etag);
            return { modified: true, etag };
        },
        async set(key, value) { values.set(key, value); },
        async delete(key) { values.delete(key); },
        async list() { return { blobs: [...values.keys()].filter(key => key.startsWith('tasks/')).map(key => ({ key })) }; }
    };
    const docs = new Map([
        ['activities/activity', { ...activity, ...(record.kind === 'tarea' ? { adjuntoDrive: { id } } : {}) }],
        [`entregas/${submissionId}`, { actividadId: 'activity', estudianteId: student.email, adjuntoDrive: { id }, calificada: false }],
        ['users/student', profile]
    ]);
    const actions = [];
    let marker = id;
    let currentPermissions = structuredClone(options.permissions || [owner]);
    const http = async (input, config = {}) => {
        const url = new URL(input);
        const method = config.method || 'GET';
        const body = config.body?.startsWith('{') ? JSON.parse(config.body) : null;
        if (url.hostname === 'oauth2.googleapis.com') return reply({ access_token: 'private-test-token' });
        if (url.hostname === 'firestore.googleapis.com') {
            const key = decodeURIComponent(url.pathname.split('/documents/')[1] || '');
            if (key === 'users') return reply({ documents: (options.users || [profile]).map((user, i) => document(`users/u${i}`, user)) });
            if (key === 'activities') return reply({ documents: [document('activities/activity', docs.get('activities/activity'))] });
            return docs.has(key) ? reply(document(key, docs.get(key))) : reply({}, 404);
        }
        if (url.pathname.startsWith('/upload/')) {
            if (method === 'OPTIONS') return reply(null, 204, {
                'Access-Control-Allow-Origin': 'https://cursoscharlotte.com', 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': 'Content-Type'
            });
            assert.equal(config.headers.Origin, 'https://cursoscharlotte.com');
            marker = body.appProperties.charlotteTareaId;
            actions.push({ action: 'upload', body });
            return reply({}, 200, { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=test' });
        }
        if (url.pathname.endsWith('/generateIds')) return reply({ ids: [fileId] });
        if (url.pathname.endsWith('/files/folder/permissions')) return reply({ permissions: [owner] });
        if (url.pathname.endsWith('/files/folder')) return reply({ ownedByMe: true, mimeType: 'application/vnd.google-apps.folder' });
        if (url.pathname.endsWith(`/files/${fileId}/permissions`)) {
            if (method === 'POST') {
                assert.equal(body.role, 'reader'); assert.equal(body.type, 'user');
                actions.push({ action: 'grant', email: body.emailAddress });
                currentPermissions.push({ id: `grant-${currentPermissions.length}`, ...body });
                return reply({});
            }
            return reply({ permissions: currentPermissions });
        }
        if (url.pathname.includes(`/files/${fileId}/permissions/`) && method === 'DELETE') {
            const permissionId = url.pathname.split('/').pop();
            actions.push({ action: 'revoke', permissionId });
            currentPermissions = currentPermissions.filter(permission => permission.id !== permissionId);
            return reply(null, 204);
        }
        if (url.pathname.endsWith(`/files/${fileId}`)) {
            if (method === 'DELETE') { actions.push({ action: 'delete' }); return reply(null, 204); }
            return reply({ ownedByMe: true, size: options.fileSize ?? 42, appProperties: { charlotteTareaId: options.wrongMarker ? 'other' : marker } });
        }
        throw new Error(`Unexpected mock request: ${method} ${url.pathname}`);
    };
    const service = createTaskService({ env, http, getStore: async () => store, now: () => Date.parse('2026-01-01') });
    await service.init();
    return { service, values, actions, docs };
}

test('la matrícula decide quién puede responder y consultar la tarea', () => {
    assert.equal(taskAccess(profile, activity), true);
    for (const change of [{ status: 'retired' }, { programa: 'Otro' }, { sede: 'Otra' }, { horario: 'Otro' }]) {
        assert.equal(taskAccess({ ...profile, ...change }, activity), false);
    }
    assert.equal(taskAccess(profile, { ...activity, visible: false }), false);
    assert.equal(taskAccess(profile, { ...activity, sedes: null, horarios: null }), true);
});

test('ignora registros de puntos sin matrícula, pero no ignora matrículas inactivas ni concede acceso sin una activa', async () => {
    const metadata = { email: student.email, nombre: 'Alumno', puntos: 15 };
    let enrolled = profile;
    const http = async url => {
        if (url.includes('accounts:lookup')) return reply({ users: [{ localId: 'auth-uid', email: student.email, emailVerified: true }] });
        if (url.includes(':runQuery')) return reply([metadata, ...(enrolled ? [enrolled] : [])].map((data, i) => ({ document: document(`users/u${i}`, data) })));
        return reply(document('users/auth-uid', metadata));
    };
    const actor = await identifyTaskUser('token', env, http);
    assert.equal(actor.profiles.length, 1);
    assert.equal(taskAccess(actor.profiles[0], activity), true);
    const response = await harness({ users: [profile, metadata] });
    await response.service.sync();
    assert.deepEqual(response.actions.filter(item => item.action === 'grant').map(item => item.email), [student.email]);
    const prompt = await harness({ kind: 'tarea', users: [profile, metadata] });
    await prompt.service.sync();
    assert.deepEqual(prompt.actions.filter(item => item.action === 'grant').map(item => item.email), [student.email]);
    enrolled = { ...profile, status: 'retirado' };
    await assert.rejects(identifyTaskUser('token', env, http), /estudiantes activos/);
    enrolled = null;
    await assert.rejects(identifyTaskUser('token', env, http), /estudiantes activos/);
    const conflictHttp = async url => {
        if (url.includes('accounts:lookup')) return reply({ users: [{ localId: 'auth-uid', email: student.email, emailVerified: true }] });
        if (url.includes(':runQuery')) return reply([profile, { ...profile, status: 'pending' }, metadata].map((data, i) => ({
            document: document(`users/u${i}`, data)
        })));
        return reply(document('users/auth-uid', metadata));
    };
    await assert.rejects(identifyTaskUser('token', env, conflictHttp), /estudiantes activos/);
});

test('verifica correo, estado activo y perfil administrador desde Firebase, no desde el cuerpo del navegador', async () => {
    let verified = false;
    let status = 'active';
    const http = async url => {
        if (url.includes('accounts:lookup')) return reply({ users: [{ localId: student.uid, email: student.email, emailVerified: verified }] });
        if (url.includes(':runQuery')) return reply([{ document: document('users/student', { ...profile, status }) }]);
        return reply(document('users/student', { ...profile, status }));
    };
    await assert.rejects(identifyTaskUser('token', env, http), /correo verificado/);
    verified = true;
    const actor = await identifyTaskUser('token', env, http);
    assert.equal(actor.admin, false);
    assert.equal(actor.email, student.email);
    status = 'pending';
    await assert.rejects(identifyTaskUser('token', env, http), /estudiantes activos/);
});

test('acepta un archivo de 25 MB, rechaza excedentes y no expone tokens de Google', async () => {
    const h = await harness();
    const result = await h.service.start({ kind: 'entrega', activityId: 'activity',
        nombreArchivo: 'respuesta.pdf', bytes: MAX_TASK_BYTES, mimeType: 'application/pdf' }, student);
    assert.deepEqual(Object.keys(result).sort(), ['id', 'uploadUrl']);
    assert.equal(h.actions[0].body.writersCanShare, false);
    const tooLarge = { kind: 'entrega', activityId: 'activity', nombreArchivo: 'large.pdf', bytes: MAX_TASK_BYTES + 1, mimeType: 'application/pdf' };
    await assert.rejects(h.service.start(tooLarge, student), /25 MB/);
    await assert.rejects(h.service.start({ ...tooLarge, bytes: 42, kind: 'tarea' }, student), /Solo administración/);
});

test('rechaza cargas para actividades ajenas y entregas calificadas sin reintento', async () => {
    const h = await harness();
    const body = { kind: 'entrega', activityId: 'activity', nombreArchivo: 'respuesta.pdf', bytes: 42, mimeType: 'application/pdf' };
    await assert.rejects(h.service.start(body, { ...student, profiles: [{ ...profile, sede: 'Otra' }] }), /no está asignada/);
    h.docs.get(`entregas/${submissionId}`).calificada = true;
    await assert.rejects(h.service.start(body, student), /reintento autorizado/);
    assert.equal(h.actions.length, 0);
});

test('no confirma archivos incompletos, cargas ajenas ni identificadores manipulados', async () => {
    const incomplete = await harness({ fileSize: 1 });
    await assert.rejects(incomplete.service.finish(id, student), /no terminó de subir/);
    const h = await harness();
    await assert.rejects(h.service.finish(id, { ...student, uid: 'other' }), /otra sesión/);
    await assert.rejects(h.service.finish('../connection', student), /Archivo inválido/);
    const wrong = await harness({ wrongMarker: true });
    await assert.rejects(wrong.service.finish(id, student), /no pertenece/);
});

test('un estudiante no puede abrir otra entrega aunque conozca su identificador', async () => {
    const h = await harness();
    await assert.rejects(h.service.file({ kind: 'entrega', submissionId }, {
        ...student, uid: 'other', email: 'other@example.test'
    }), /otro estudiante/);
    h.docs.get(`entregas/${submissionId}`).url = 'https://example.test/untrusted';
    const file = await h.service.file({ kind: 'entrega', submissionId }, admin);
    assert.equal(file.url, `https://drive.google.com/file/d/${fileId}/view`);
    assert.ok(!h.actions.some(action => action.action === 'grant'));
});

test('no permite sustituir un adjunto por el archivo privado de otra actividad', async () => {
    const h = await harness();
    h.docs.get(`entregas/${submissionId}`).actividadId = 'other-activity';
    await assert.rejects(h.service.file({ kind: 'entrega', submissionId }, admin), /no corresponde/);
});

test('conserva archivos ya publicados e históricos al intentar limpiar una carga', async () => {
    const h = await harness();
    await assert.rejects(h.service.discard(id, student), /no se eliminó/);
    const source = h.docs.get(`entregas/${submissionId}`);
    delete source.adjuntoDrive;
    source.historialIntentos = [{ adjuntoDrive: { id } }];
    await assert.rejects(h.service.discard(id, student), /no se eliminó/);
    source.historialIntentos = [];
    await h.service.discard(id, student);
    assert.deepEqual(h.actions.map(item => item.action), ['delete']);
});

test('confirma adjuntos referenciados y conserva los finalizados si se desconoce el resultado del guardado', async () => {
    const h = await harness();
    const record = h.values.get(`tasks/${id}`);
    record.phase = 'ready';
    await h.service.sync();
    assert.equal(h.values.get(`tasks/${id}`).phase, 'ready');
    assert.ok(!h.actions.some(item => item.action === 'delete'));
    await h.service.commit(id, student);
    assert.equal(h.values.get(`tasks/${id}`).phase, 'active');
    delete h.docs.get(`entregas/${submissionId}`).adjuntoDrive;
    await assert.rejects(h.service.commit(id, student), /Guarda primero/);
});

test('la limpieza de cargas incompletas respeta el máximo de 20 operaciones', async () => {
    const h = await harness();
    const record = { ...h.values.get(`tasks/${id}`), phase: 'uploading' };
    h.values.delete(`tasks/${id}`);
    for (let i = 0; i < 21; i++) {
        const key = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        h.values.set(`tasks/${key}`, { ...record, id: key });
    }
    const result = await h.service.sync();
    assert.equal(h.actions.filter(item => item.action === 'delete').length, 20);
    assert.equal(result.processed, 20);
    assert.equal(result.pending, 1);
    await h.service.sync();
    assert.equal(h.actions.filter(item => item.action === 'delete').length, 21);
});

test('las respuestas solo conceden lectura al autor, nunca a sus compañeros, y primero revocan permisos indebidos', async () => {
    const h = await harness({
        users: [profile, { ...profile, email: 'peer@example.test' }],
        permissions: [owner, { id: 'public', type: 'anyone', role: 'reader' },
            { id: 'peer', type: 'user', role: 'reader', emailAddress: 'peer@example.test' }]
    });
    const result = await h.service.sync();
    assert.equal(result.errors.length, 0);
    assert.deepEqual(h.actions.map(item => item.action), ['revoke', 'revoke', 'grant']);
    assert.equal(h.actions[2].email, student.email);
});

test('los archivos de la tarea se asignan por matrícula y no se comparten si se retira la actividad', async () => {
    const h = await harness({ kind: 'tarea', users: [profile, { ...profile, email: 'other@example.test', sede: 'Otra' }] });
    await h.service.sync();
    assert.deepEqual(h.actions.filter(item => item.action === 'grant').map(item => item.email), [student.email]);
    h.docs.get('activities/activity').visible = false;
    await h.service.sync();
    assert.equal(h.actions.at(-1).action, 'revoke');
});

test('el endpoint exige sesión, origen propio y rol administrador para sincronizar', async () => {
    let actor = student;
    let serviceCalls = 0;
    const handler = createHandler({ env, authenticate: async () => actor,
        serviceFactory: () => { serviceCalls++; return { init: async () => {}, sync: async () => ({ processed: 0 }) }; } });
    const request = headers => new Request('https://cursoscharlotte.com/.netlify/functions/drive-tareas', {
        method: 'POST', headers, body: JSON.stringify({ action: 'sync', role: 'admin' })
    });
    assert.equal((await handler(request({}))).status, 401);
    assert.equal((await handler(request({ authorization: 'Bearer test', origin: 'https://cursoscharlotte.com' }))).status, 403);
    actor = admin;
    assert.equal((await handler(request({ authorization: 'Bearer test', origin: 'https://example.test' }))).status, 403);
    assert.equal(serviceCalls, 0);
    assert.equal((await handler(request({ authorization: 'Bearer test', origin: 'https://cursoscharlotte.com' }))).status, 200);
});
