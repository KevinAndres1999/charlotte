import crypto from 'node:crypto';
import {
    privateStore, getDriveAccessToken, failure
} from '../functions/drive-oauth.mjs';
import { createFirestoreApi } from './firebase-documentos.mjs';
import { createDriveApi, validateDriveFile, restrictedDriveFolder, verifyDriveFile, beginDriveUpload, reconcileDriveReaders } from './drive-archivos.mjs';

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
    validateDriveFile(body);
    return {
        titulo: text(data.titulo), descripcion: text(data.descripcion), programa: text(data.programa), tipo: data.tipo,
        sedes: [...new Set(data.sedes.map(text))], horarios: [...new Set(data.horarios.map(text))]
    };
}

export function createService({
    env = process.env, http = (...args) => fetch(...args),
    getStore = privateStore, now = Date.now
} = {}) {
    let store, connection, accessToken, drive, permissions;
    const firebase = createFirestoreApi({ env, http });
    const firestore = firebase.request;
    const listDocuments = firebase.list;
    async function init() {
        if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID || !env.DRIVE_OAUTH_CLIENT_SECRET) {
            throw failure(503, 'Falta configurar Drive o Firebase en Netlify.');
        }
        store = await getStore();
        connection = await store.get('connection', { type: 'json' });
        if (!connection) throw failure(409, 'Conecta Google Drive antes de subir materiales.');
        accessToken = await getDriveAccessToken(connection, env.DRIVE_OAUTH_CLIENT_SECRET, http);
        ({ drive, permissions } = createDriveApi({ http, accessToken }));
    }

    const folder = () => restrictedDriveFolder({ store, drive, permissions,
        key: 'materials-folder', name: 'Charlotte Materiales (restringidos)' });

    async function recordFor(id) {
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw failure(400, 'Material inválido.');
        const record = await store.get(`materials/${id}`, { type: 'json' });
        if (!record) throw failure(404, 'No se encontró el material administrado por Drive.');
        return record;
    }

    const ownedFile = record => verifyDriveFile(drive, record, 'charlotteMaterialId');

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
        const uploadUrl = await beginDriveUpload({ http, accessToken, record, mimeType: body.mimeType, parent, marker: 'charlotteMaterialId' });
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
        return reconcileDriveReaders({ drive, permissions, record, emails: eligibleEmails(users, material, now()),
            ownerEmail: connection.email, budget, now });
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
