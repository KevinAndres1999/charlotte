import crypto from 'node:crypto';
import {
    privateStore, getDriveAccessToken, firebaseDocuments, failure, ORIGIN
} from '../functions/drive-oauth.mjs';

const API = 'https://www.googleapis.com/drive/v3';
const FIELDS = ['email', 'role', 'rol', 'status', 'programa', 'sede', 'horario'];
const ACTIVE = new Set(['active', 'cursando', 'activo', 'approved', 'aprobado']);
const STUDENTS = new Set(['student', 'estudiante', 'user']);
const TYPES = new Set(['pdf', 'docx', 'video', 'imagen', 'otro']);
const text = value => typeof value === 'string' ? value.trim() : '';
const normalize = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const emailOf = value => text(value).toLowerCase();

export function eligibleEmails(users, material, now = Date.now()) {
    if (!material || material.visible !== true) return [];
    const start = material.fechaInicio ? Date.parse(material.fechaInicio) : -Infinity;
    const end = material.fechaFin ? Date.parse(material.fechaFin) : Infinity;
    if (Number.isNaN(start) || Number.isNaN(end) || start > now || end < now) return [];
    const groups = new Map();
    for (const user of users) {
        const email = emailOf(user.email);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
        if (!groups.has(email)) groups.set(email, []);
        groups.get(email).push(user);
    }
    return [...groups].filter(([, records]) => records.every(user => {
        if (!STUDENTS.has(normalize(user.role || user.rol)) || !ACTIVE.has(normalize(user.status))) return false;
        if (!normalize(material.programa) || normalize(user.programa) !== normalize(material.programa)) return false;
        const sede = normalize(user.sede), horario = normalize(user.horario);
        if (!sede || !horario) return false;
        if (Array.isArray(material.visiblePara) && material.visiblePara.length) {
            return material.visiblePara.map(normalize).includes(`${sede}-${horario}`);
        }
        return Array.isArray(material.sedes) && material.sedes.map(normalize).includes(sede) &&
            Array.isArray(material.horarios) && material.horarios.map(normalize).includes(horario);
    })).map(([email]) => email);
}

function decode(value) {
    if ('stringValue' in value) return value.stringValue;
    if ('timestampValue' in value) return value.timestampValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return value.doubleValue;
    if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
    return null;
}

function documentData(document) {
    return { ...Object.fromEntries(Object.entries(document.fields || {}).map(([key, value]) => [key, decode(value)])),
        id: document.name.split('/').pop() };
}

function encode(value) {
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') return { doubleValue: value };
    return { stringValue: value };
}

export function validateUpload(body) {
    const data = body.material;
    if (!data || !text(data.titulo) || text(data.titulo).length > 180 || typeof data.descripcion !== 'string' || text(data.descripcion).length > 5000 ||
        !text(data.programa) || text(data.programa).length > 100 || !TYPES.has(data.tipo) ||
        !Array.isArray(data.sedes) || !Array.isArray(data.horarios) ||
        !data.sedes.length || data.sedes.length > 10 || !data.horarios.length || data.horarios.length > 10 ||
        [...data.sedes, ...data.horarios].some(value => !text(value) || text(value).length > 100)) {
        throw failure(400, 'Revisa título, descripción, tipo, programa, sedes y horarios.');
    }
    if (!text(body.nombreArchivo) || body.nombreArchivo.length > 255 || /[\u0000-\u001f]/.test(body.nombreArchivo) ||
        !Number.isSafeInteger(body.bytes) || body.bytes <= 0 ||
        typeof body.mimeType !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(body.mimeType)) {
        throw failure(400, 'El archivo debe tener un nombre, tamaño y formato válidos.');
    }
    return {
        titulo: text(data.titulo), descripcion: text(data.descripcion), programa: text(data.programa), tipo: data.tipo,
        sedes: [...new Set(data.sedes.map(text))], horarios: [...new Set(data.horarios.map(text))]
    };
}

export function createService({
    env = process.env, http = (...args) => fetch(...args),
    getStore = privateStore, now = Date.now
} = {}) {
    let store, connection, accessToken;
    async function init() {
        if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID || !env.DRIVE_OAUTH_CLIENT_SECRET) {
            throw failure(503, 'Falta configurar Drive o Firebase en Netlify.');
        }
        store = await getStore();
        connection = await store.get('connection', { type: 'json' });
        if (!connection) throw failure(409, 'Conecta Google Drive antes de subir materiales.');
        accessToken = await getDriveAccessToken(connection, env.DRIVE_OAUTH_CLIENT_SECRET, http);
    }

    async function drive(path, options = {}) {
        const result = await http(`${API}${path}`, {
            ...options, signal: AbortSignal.timeout(8000),
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
        });
        if (!result.ok && !(options.method === 'DELETE' && result.status === 404)) {
            const details = (result.headers.get('content-type') || '').includes('application/json') ? await result.json() : null;
            const reason = text(details?.error?.message).slice(0, 500);
            throw failure(502, `Drive no pudo completar la operación (HTTP ${result.status}). ${reason || 'Revisa espacio, autorización y permisos.'}`);
        }
        return result.status === 204 || result.status === 404 ? null : result.json();
    }

    async function permissions(fileId) {
        const result = [];
        let next = '';
        do {
            const query = new URLSearchParams({ pageSize: '100', fields: 'permissions(id,type,role,emailAddress),nextPageToken' });
            if (next) query.set('pageToken', next);
            const page = await drive(`/files/${encodeURIComponent(fileId)}/permissions?${query}`);
            result.push(...(page.permissions || []));
            next = page.nextPageToken || '';
        } while (next);
        return result;
    }

    async function folder() {
        let data = await store.get('materials-folder', { type: 'json' });
        if (!data) {
            const created = await drive('/files?fields=id', { method: 'POST', body: JSON.stringify({
                name: 'Charlotte Materiales (restringidos)', mimeType: 'application/vnd.google-apps.folder'
            }) });
            await store.setJSON('materials-folder', { id: created.id }, { onlyIfNew: true });
            data = await store.get('materials-folder', { type: 'json' });
        }
        const info = await drive(`/files/${encodeURIComponent(data.id)}?fields=id,ownedByMe,trashed,mimeType`);
        if (!info.ownedByMe || info.trashed || info.mimeType !== 'application/vnd.google-apps.folder') {
            throw failure(409, 'La carpeta de materiales no está disponible en el Drive propietario.');
        }
        if ((await permissions(data.id)).some(permission => permission.role !== 'owner')) {
            throw failure(409, 'La carpeta de materiales debe estar Restringida y sin lectores adicionales. Corrige sus permisos en Drive.');
        }
        return data.id;
    }

    async function firestore(path, options = {}, token) {
        const url = new URL(`${firebaseDocuments(env)}/${path}`);
        url.searchParams.set('key', env.FIREBASE_API_KEY);
        const result = await http(url.href, {
            ...options, signal: AbortSignal.timeout(8000),
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
        });
        if (result.status === 404 && options.method === 'DELETE') return null;
        if (!result.ok) throw failure(502, `No se pudieron leer o guardar los datos de materiales (HTTP ${result.status}).`);
        return result.status === 204 ? null : result.json();
    }

    async function listDocuments(collection, fields) {
        const result = [];
        let next = '';
        do {
            const query = new URLSearchParams({ pageSize: '300' });
            fields.forEach(field => query.append('mask.fieldPaths', field));
            if (next) query.set('pageToken', next);
            const page = await firestore(`${collection}?${query}`);
            result.push(...(page?.documents || []).map(documentData));
            next = page?.nextPageToken || '';
        } while (next);
        return result;
    }

    async function recordFor(id) {
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw failure(400, 'Material inválido.');
        const record = await store.get(`materials/${id}`, { type: 'json' });
        if (!record) throw failure(404, 'No se encontró el material administrado por Drive.');
        return record;
    }

    async function ownedFile(record) {
        const file = await drive(`/files/${encodeURIComponent(record.fileId)}?fields=id,size,ownedByMe,trashed,appProperties`);
        if (!file.ownedByMe || file.trashed || file.appProperties?.charlotteMaterialId !== record.id) {
            throw failure(409, 'El archivo no pertenece a esta publicación o fue retirado de Drive.');
        }
        return file;
    }

    async function start(body, admin) {
        const material = validateUpload(body);
        const parent = await folder();
        const id = crypto.randomUUID();
        const ids = await drive('/files/generateIds?count=1&space=drive&type=files');
        const fileId = ids.ids?.[0];
        if (!fileId) throw failure(502, 'Drive no pudo reservar el archivo.');
        const record = { id, fileId, material, creatorUid: admin.uid, bytes: body.bytes,
            nombreArchivo: body.nombreArchivo, createdAt: now(), phase: 'uploading' };
        await store.setJSON(`materials/${id}`, record);
        const upload = await http('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
            method: 'POST', signal: AbortSignal.timeout(8000),
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Origin: ORIGIN,
                'X-Upload-Content-Type': body.mimeType, 'X-Upload-Content-Length': String(body.bytes) },
            body: JSON.stringify({ id: fileId, name: body.nombreArchivo, mimeType: body.mimeType,
                parents: [parent], writersCanShare: false, appProperties: { charlotteMaterialId: id } })
        });
        const uploadUrl = upload.headers.get('location');
        if (!upload.ok || !uploadUrl || new URL(uploadUrl).origin !== 'https://www.googleapis.com') {
            throw failure(502, 'Drive no pudo iniciar la carga del archivo.');
        }
        const preflight = await http(uploadUrl, {
            method: 'OPTIONS', signal: AbortSignal.timeout(8000),
            headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' }
        });
        const allowed = name => (preflight.headers.get(name) || '').toLowerCase().split(',').map(value => value.trim());
        if (!preflight.ok || ![ORIGIN, '*'].includes(preflight.headers.get('access-control-allow-origin')) ||
            !allowed('access-control-allow-methods').some(value => value === 'put' || value === '*') ||
            !allowed('access-control-allow-headers').some(value => value === 'content-type' || value === '*')) {
            throw failure(502, 'Drive no habilitó la carga desde cursoscharlotte.com (CORS). No se publicó el material.');
        }
        return { id, uploadUrl };
    }

    async function publish(id, token) {
        const record = await recordFor(id);
        if (record.phase === 'deleting') throw failure(409, 'El material está siendo eliminado.');
        const file = await ownedFile(record);
        if (Number(file.size) !== record.bytes) throw failure(409, 'La carga está incompleta. Vuelve a subir el archivo.');
        const material = {
            ...record.material, visible: true, fecha: new Date(now()).toISOString().split('T')[0],
            visiblePara: record.material.sedes.flatMap(sede => record.material.horarios.map(horario => `${sede}-${horario}`)),
            tamano: Math.round(record.bytes / (1024 * 1024) * 100) / 100,
            nombreArchivo: record.nombreArchivo, almacenamiento: 'drive', driveFileId: record.fileId,
            url: `https://drive.google.com/file/d/${record.fileId}/view`
        };
        // PATCH sin precondición permite reintentar la misma publicación sin duplicarla.
        await firestore(`materials/${record.id}`, {
            method: 'PATCH', body: JSON.stringify({ fields: Object.fromEntries(Object.entries(material).map(([key, value]) => [key, encode(value)])) })
        }, token);
        await store.setJSON(`materials/${id}`, { ...record, phase: 'active', lastError: '', lastSynced: null });
        return { id, pending: true };
    }

    async function remove(id, token) {
        const record = await recordFor(id);
        await store.setJSON(`materials/${id}`, { ...record, phase: 'deleting' });
        // El identificador proviene del registro privado, nunca de una URL del navegador.
        await drive(`/files/${encodeURIComponent(record.fileId)}`, { method: 'DELETE' });
        await firestore(`materials/${id}`, { method: 'DELETE' }, token);
        await store.delete(`materials/${id}`);
        return { deleted: true };
    }

    async function reconcile(record, material, users, budget) {
        await ownedFile(record);
        const result = { complete: false, errors: [], grantCursor: record.grantCursor || '' };
        const allowed = new Set(eligibleEmails(users, material, now()));
        allowed.delete(emailOf(connection.email));
        const current = await permissions(record.fileId);
        const revoke = current.filter(permission => permission.role !== 'owner' &&
            (permission.type !== 'user' || permission.role !== 'reader' || !allowed.has(emailOf(permission.emailAddress))));
        for (const permission of revoke) {
            if (!budget.remaining || now() >= budget.until) return result;
            await drive(`/files/${encodeURIComponent(record.fileId)}/permissions/${encodeURIComponent(permission.id)}`, { method: 'DELETE' });
            budget.remaining--;
        }
        const existing = new Set(current.filter(permission => permission.type === 'user' && permission.role === 'reader')
            .map(permission => emailOf(permission.emailAddress)));
        const missing = [...allowed].filter(email => !existing.has(email)).sort();
        // Rotar los intentos evita que correos sin cuenta Google bloqueen siempre al mismo grupo.
        const first = missing.findIndex(email => email > result.grantCursor);
        const ordered = first > 0 ? [...missing.slice(first), ...missing.slice(0, first)] : missing;
        for (const email of ordered) {
            if (!budget.remaining || now() >= budget.until) return result;
            budget.remaining--;
            try {
                await drive(`/files/${encodeURIComponent(record.fileId)}/permissions?sendNotificationEmail=false`, {
                    method: 'POST', body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: email })
                });
            } catch (error) {
                result.errors.push({ error: `No se pudo dar acceso a ${email}. ${error.status ? error.message : 'Error temporal de conexión; se reintentará.'}` });
            }
            result.grantCursor = email;
        }
        result.complete = result.errors.length === 0;
        return result;
    }

    async function sync() {
        const lease = await store.getWithMetadata('sync-lease', { type: 'json' });
        if (lease?.data?.until > now()) return { busy: true };
        const claim = await store.setJSON('sync-lease', { until: now() + 60000 },
            lease ? { onlyIfMatch: lease.etag } : { onlyIfNew: true });
        if (!claim.modified) return { busy: true };
        const report = { processed: 0, pending: 0, errors: [], at: new Date(now()).toISOString() };
        const budget = { remaining: 20, until: now() + 18000 };
        try {
            const listing = await store.list({ prefix: 'materials/' });
            if (!listing.blobs.length) {
                await store.setJSON('sync-status', report);
                return report;
            }
            await folder();
            const [users, materials] = await Promise.all([
                listDocuments('users', FIELDS),
                listDocuments('materials', ['driveFileId', 'visible', 'programa', 'sedes', 'horarios', 'visiblePara', 'fechaInicio', 'fechaFin'])
            ]);
            const docs = new Map(materials.map(material => [material.id, material]));
            const keys = listing.blobs.map(blob => blob.key).sort();
            const cursor = await store.get('sync-cursor', { type: 'text' });
            const first = keys.findIndex(key => key > (cursor || ''));
            const ordered = first > 0 ? [...keys.slice(first), ...keys.slice(0, first)] : keys;
            for (const key of ordered) {
                if (!budget.remaining || now() >= budget.until) { report.pending++; break; }
                const record = await store.get(key, { type: 'json' });
                if (!record) continue;
                try {
                    let material = docs.get(record.id);
                    if (record.phase === 'uploading' && !material) {
                        if (now() - record.createdAt > 24 * 60 * 60 * 1000) {
                            await drive(`/files/${encodeURIComponent(record.fileId)}`, { method: 'DELETE' });
                            await store.delete(key);
                        }
                        continue;
                    }
                    if (record.phase === 'deleting' || !material) {
                        await drive(`/files/${encodeURIComponent(record.fileId)}`, { method: 'DELETE' });
                        if (!material) await store.delete(key);
                        continue;
                    }
                    if (material.driveFileId !== record.fileId) material = null;
                    const result = await reconcile(record, material, users, budget);
                    await store.setJSON(key, { ...record, phase: 'active', grantCursor: result.grantCursor,
                        lastError: result.errors.map(item => item.error).join(' '),
                        lastSynced: result.complete ? report.at : null });
                    report.errors.push(...result.errors.map(item => ({ id: record.id, ...item })));
                    report.processed++;
                    if (!result.complete) report.pending++;
                } catch (error) {
                    const message = error.status ? error.message : 'No se pudo sincronizar el material; se reintentará.';
                    await store.setJSON(key, { ...record, lastError: message });
                    report.errors.push({ id: record.id, error: message });
                }
                await store.set('sync-cursor', key);
            }
            await store.setJSON('sync-status', report);
            return report;
        } catch (error) {
            await store.setJSON('sync-status', { ...report, error: error.status ? error.message : 'Falló la sincronización de Drive.' });
            throw error;
        } finally {
            await store.setJSON('sync-lease', { until: 0 }, { onlyIfMatch: claim.etag });
        }
    }

    async function status() {
        return { connected: true, sync: await store.get('sync-status', { type: 'json' }) };
    }

    return { init, start, publish, remove, sync, status };
}
