import test from 'node:test';
import assert from 'node:assert/strict';
import { createService, eligibleEmails } from '../netlify/lib/drive-materiales.mjs';
import { encryptRefreshToken } from '../netlify/functions/drive-oauth.mjs';
import { createHandler } from '../netlify/functions/drive-materiales.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const fileId = 'archivo_privado_123';
const material = { titulo: 'Guia', descripcion: '', tipo: 'pdf', programa: 'Panaderia',
    sedes: ['Quito'], horarios: ['Sabado'], visiblePara: ['Quito-Sabado'], visible: true, driveFileId: fileId };
const student = { email: 'alumno@example.test', role: 'student', status: 'active',
    programa: 'Panaderia', sede: 'Quito', horario: 'Sabado' };
const record = { id, fileId, material, bytes: 42, nombreArchivo: 'guia.pdf', phase: 'active', createdAt: 0 };
const owner = { id: 'owner', type: 'user', role: 'owner', emailAddress: 'owner@example.test' };
function encode(value) {
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
    if (typeof value === 'boolean') return { booleanValue: value };
    return { stringValue: value };
}
const document = (collection, name, data) => ({ name: `projects/demo/databases/(default)/documents/${collection}/${name}`,
    fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)])) });

async function harness(options = {}) {
    const secret = 'test-secret';
    const values = new Map([
        ['connection', { email: owner.emailAddress, refreshToken: encryptRefreshToken('test-refresh', secret) }],
        ['materials-folder', { id: 'folder' }],
        [`materials/${id}`, structuredClone(record)]
    ]);
    const versions = new Map();
    let version = 0;
    const store = {
        async get(key) { return structuredClone(values.get(key) ?? null); },
        async getWithMetadata(key) { return values.has(key) ? { data: structuredClone(values.get(key)), etag: versions.get(key) } : null; },
        async setJSON(key, value, condition = {}) {
            if ((condition.onlyIfNew && values.has(key)) ||
                (condition.onlyIfMatch && condition.onlyIfMatch !== versions.get(key))) return { modified: false };
            const etag = String(++version);
            values.set(key, structuredClone(value)); versions.set(key, etag);
            return { modified: true, etag };
        },
        async set(key, value) { values.set(key, value); },
        async delete(key) { values.delete(key); },
        async list() { return { blobs: [...values.keys()].filter(key => key.startsWith('materials/')).map(key => ({ key })) }; }
    };
    const actions = [];
    let currentPermissions = structuredClone(options.permissions || [owner]);
    let activeRecord = id;
    const http = async (input, config = {}) => {
        const url = new URL(input);
        const method = config.method || 'GET';
        const body = config.body ? JSON.parse(config.body.startsWith('{') ? config.body : '{}') : undefined;
        const reply = (data, status = 200, headers) => new Response(status === 204 ? null : JSON.stringify(data), {
            status, headers: { 'Content-Type': 'application/json', ...headers }
        });
        if (url.hostname === 'oauth2.googleapis.com') return reply({ access_token: 'test-access' });
        if (url.hostname === 'firestore.googleapis.com') {
            const collection = url.pathname.split('/documents/')[1];
            if (method === 'PATCH') { actions.push({ kind: 'publish', body, authorization: config.headers.Authorization }); return reply({}); }
            if (method === 'DELETE') { actions.push({ kind: 'delete-document' }); return reply({}); }
            if (collection === 'users') {
                if (options.usersError) return reply({}, options.usersError);
                assert.ok(url.searchParams.getAll('mask.fieldPaths').includes('email'));
                return reply({ documents: (options.users || [student]).map((user, i) => document('users', `u${i}`, user)) });
            }
            if (collection === 'materials') return reply({ documents: [document('materials', id, options.material || material)] });
        }
        if (url.pathname.startsWith('/upload/')) {
            if (method === 'OPTIONS') {
                assert.equal(config.headers.Origin, 'https://cursoscharlotte.com');
                assert.equal(config.headers['Access-Control-Request-Method'], 'PUT');
                assert.equal(config.headers['Access-Control-Request-Headers'], 'content-type');
                return reply(null, 204, options.blockCors ? {} : {
                    'Access-Control-Allow-Origin': 'https://cursoscharlotte.com',
                    'Access-Control-Allow-Methods': 'PUT',
                    'Access-Control-Allow-Headers': 'Content-Type'
                });
            }
            assert.equal(config.headers.Origin, 'https://cursoscharlotte.com');
            actions.push({ kind: 'start', body });
            activeRecord = body.appProperties.charlotteMaterialId;
            return reply({}, 200, { location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=test' });
        }
        if (url.pathname.endsWith('/generateIds')) return reply({ ids: [fileId] });
        if (url.pathname.endsWith('/files/folder/permissions')) return reply({ permissions: options.folderPermissions || [owner] });
        if (url.pathname.endsWith('/files/folder')) return reply({ ownedByMe: true, mimeType: 'application/vnd.google-apps.folder' });
        if (url.pathname.endsWith(`/files/${fileId}/permissions`)) {
            if (method === 'POST') {
                assert.equal(url.searchParams.get('sendNotificationEmail'), 'false');
                if (options.shareError || options.shareErrorEmails?.includes(body.emailAddress)) {
                    actions.push({ kind: 'grant-failed', email: body.emailAddress });
                    return reply({ error: { message: 'Recipient cannot receive this permission.' } }, 400);
                }
                actions.push({ kind: 'grant', body });
                currentPermissions.push({ id: `grant-${currentPermissions.length}`, ...body });
                return reply({});
            }
            return reply({ permissions: currentPermissions });
        }
        if (url.pathname.includes(`/files/${fileId}/permissions/`) && method === 'DELETE') {
            const permissionId = url.pathname.split('/').pop();
            actions.push({ kind: 'revoke', permissionId });
            currentPermissions = currentPermissions.filter(permission => permission.id !== permissionId);
            return reply(null, 204);
        }
        if (url.pathname.endsWith(`/files/${fileId}`)) {
            if (method === 'DELETE') {
                actions.push({ kind: 'delete-file' });
                return reply({}, options.deleteError || 204);
            }
            return reply({ id: fileId, ownedByMe: true, size: options.size ?? 42, appProperties: { charlotteMaterialId: activeRecord } });
        }
        throw new Error(`Unexpected mock request: ${method} ${url.pathname}`);
    };
    const service = createService({ env: { FIREBASE_API_KEY: 'test', FIREBASE_PROJECT_ID: 'demo', DRIVE_OAUTH_CLIENT_SECRET: secret },
        http, getStore: async () => store, now: () => Date.parse('2026-01-01') });
    await service.init();
    return { service, values, actions, store };
}

test('solo concede acceso a estudiantes activos de la asignación y rechaza duplicados contradictorios', () => {
    const users = [student, { ...student, email: 'otro@example.test', sede: 'Otra' },
        { ...student, email: 'baja@example.test', status: 'retired' },
        { ...student, email: 'docente@example.test', role: 'teacher' },
        { ...student, email: 'duplicado@example.test' }, { ...student, email: 'duplicado@example.test', horario: 'Otro' }];
    assert.deepEqual(eligibleEmails(users, material), [student.email]);
    assert.deepEqual(eligibleEmails(users, { ...material, visible: false }), []);
    assert.deepEqual(eligibleEmails(users, { ...material, fechaFin: '2020-01-01' }), []);
    assert.deepEqual(eligibleEmails(users, { ...material, fechaFin: 'invalid' }), []);
});

test('inicia carga privada y publica únicamente después de verificar el archivo completo', async () => {
    const h = await harness();
    const started = await h.service.start({ material, nombreArchivo: 'guia.pdf', bytes: 42, mimeType: 'application/pdf' }, { uid: 'admin' });
    assert.deepEqual(Object.keys(started).sort(), ['id', 'uploadUrl']);
    assert.deepEqual(h.actions[0].body.parents, ['folder']);
    assert.equal(h.actions[0].body.writersCanShare, false);
    await h.service.publish(started.id, 'admin-id-token');
    const published = h.actions.find(action => action.kind === 'publish');
    assert.equal(published.authorization, 'Bearer admin-id-token');
    assert.equal(published.body.fields.almacenamiento.stringValue, 'drive');
    assert.equal(published.body.fields.url.stringValue, `https://drive.google.com/file/d/${fileId}/view`);
    assert.equal(h.values.get(`materials/${started.id}`).phase, 'active');
    const incomplete = await harness({ size: 2 });
    await assert.rejects(incomplete.service.publish(id, 'admin-id-token'), /incompleta/);
    assert.equal(incomplete.actions.length, 0);
});

test('no entrega sesiones que Google no autoriza para cargar desde el navegador de Charlotte', async () => {
    const h = await harness({ blockCors: true });
    await assert.rejects(h.service.start({
        material, nombreArchivo: 'guia.pdf', bytes: 42, mimeType: 'application/pdf'
    }, { uid: 'admin' }), /CORS/);
    assert.ok(!h.actions.some(action => action.kind === 'publish'));
});

test('revoca enlaces públicos y alumnos retirados antes de agregar lectores nuevos', async () => {
    const h = await harness({ permissions: [owner, { id: 'public', type: 'anyone', role: 'reader' },
        { id: 'old', type: 'user', role: 'reader', emailAddress: 'baja@example.test' }] });
    const report = await h.service.sync();
    assert.deepEqual(h.actions.map(action => action.kind), ['revoke', 'revoke', 'grant']);
    assert.deepEqual(h.actions[2].body, { type: 'user', role: 'reader', emailAddress: student.email });
    assert.equal(report.errors.length, 0);
    assert.equal(report.processed, 1);
});

test('no modifica archivos cuando falla la lectura del padrón, incluso con HTTP 404', async () => {
    for (const usersError of [403, 404, 503]) {
        const h = await harness({ usersError });
        await assert.rejects(h.service.sync(), /No se pudieron leer/);
        assert.equal(h.actions.length, 0);
        assert.match(h.values.get('sync-status').error, /No se pudieron leer/);
    }
});

test('no consume lecturas del padrón si todavía no hay materiales administrados por Drive', async () => {
    const h = await harness({ usersError: 503 });
    h.values.delete(`materials/${id}`);
    const report = await h.service.sync();
    assert.equal(report.processed, 0);
    assert.equal(report.errors.length, 0);
});

test('completa revocaciones en lotes antes de conceder permisos y permite reintentar', async () => {
    const h = await harness({ permissions: [owner, ...Array.from({ length: 22 }, (_, i) =>
        ({ id: `p${i}`, type: 'user', role: 'reader', emailAddress: `retirado${i}@example.test` }))] });
    const first = await h.service.sync();
    assert.equal(first.pending, 1);
    assert.equal(h.actions.length, 20);
    assert.ok(h.actions.every(action => action.kind === 'revoke'));
    const second = await h.service.sync();
    assert.equal(second.pending, 0);
    assert.deepEqual(h.actions.slice(20).map(action => action.kind), ['revoke', 'revoke', 'grant']);
});

test('impide subir a carpetas compartidas y borrar identificadores ajenos al registro privado', async () => {
    const h = await harness({ folderPermissions: [owner, { id: 'public', role: 'reader', type: 'anyone' }] });
    await assert.rejects(h.service.start({ material, nombreArchivo: 'guia.pdf', bytes: 42, mimeType: 'application/pdf' }, { uid: 'admin' }), /Restringida/);
    await assert.rejects(h.service.remove('22222222-2222-4222-8222-222222222222', 'token'), /No se encontró/);
    assert.equal(h.actions.length, 0);
});

test('conserva el registro para reintentar si Drive rechaza la eliminación', async () => {
    const h = await harness({ deleteError: 503 });
    await assert.rejects(h.service.remove(id, 'token'), /Drive no pudo/);
    assert.equal(h.values.get(`materials/${id}`).phase, 'deleting');
    assert.deepEqual(h.actions.map(action => action.kind), ['delete-file']);
});

test('muestra la causa devuelta por Google cuando falla un permiso, sin simular sincronización correcta', async () => {
    const h = await harness({ shareError: true });
    const report = await h.service.sync();
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0].error, /HTTP 400.*Recipient cannot receive/);
    assert.match(h.values.get(`materials/${id}`).lastError, /Recipient cannot receive/);
    assert.equal(h.values.get(`materials/${id}`).lastSynced, null);
});

test('un destinatario rechazado no bloquea permisos de los demás estudiantes', async () => {
    const h = await harness({
        users: [{ ...student, email: 'a-no-google@example.test' }, { ...student, email: 'z-valido@example.test' }],
        shareErrorEmails: ['a-no-google@example.test']
    });
    const report = await h.service.sync();
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0].error, /a-no-google@example.test/);
    assert.equal(h.actions.find(action => action.kind === 'grant').body.emailAddress, 'z-valido@example.test');
});

test('los intentos fallidos respetan el límite y no bloquean destinatarios de lotes posteriores', async () => {
    const rejected = Array.from({ length: 22 }, (_, i) => `a${String(i).padStart(2, '0')}@example.test`);
    const h = await harness({
        users: [...rejected, 'z-valido@example.test'].map(email => ({ ...student, email })),
        shareErrorEmails: rejected
    });
    const first = await h.service.sync();
    assert.equal(first.pending, 1);
    assert.equal(h.actions.length, 20);
    assert.ok(h.actions.every(action => action.kind === 'grant-failed'));
    await h.service.sync();
    assert.equal(h.actions.find(action => action.kind === 'grant').body.emailAddress, 'z-valido@example.test');
});

test('el endpoint exige sesión, perfil administrador y origen propio antes de tocar Drive', async () => {
    let role = 'student';
    const handler = createHandler({
        env: { FIREBASE_API_KEY: 'test', FIREBASE_PROJECT_ID: 'demo' },
        http: async url => new Response(JSON.stringify(url.includes('accounts:lookup')
            ? { users: [{ localId: 'user', emailVerified: true }] }
            : { fields: { role: { stringValue: role } } })),
        serviceFactory: () => { throw new Error('No debe acceder al servicio'); }
    });
    const request = headers => new Request('https://cursoscharlotte.com/.netlify/functions/drive-materiales', {
        method: 'POST', headers, body: JSON.stringify({ action: 'sync' })
    });
    assert.equal((await handler(request({}))).status, 401);
    assert.equal((await handler(request({ authorization: 'Bearer test', origin: 'https://cursoscharlotte.com' }))).status, 403);
    role = 'admin';
    assert.equal((await handler(request({ authorization: 'Bearer test', origin: 'https://example.test' }))).status, 403);
});
