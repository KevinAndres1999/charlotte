import crypto from 'node:crypto';
import { privateStore, getDriveAccessToken, failure } from '../functions/drive-oauth.mjs';
import { createFirestoreApi, documentData } from './firebase-documentos.mjs';
import { createDriveApi, validateDriveFile, restrictedDriveFolder, verifyDriveFile, beginDriveUpload, reconcileDriveReaders } from './drive-archivos.mjs';

export const MAX_TASK_BYTES = 25 * 1024 * 1024;
const FIELDS = ['email', 'role', 'rol', 'status', 'programa', 'sede', 'horario'];
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const emailOf = value => String(value || '').trim().toLowerCase();
const isEnrollment = user => Boolean(normalize(user.role || user.rol) || normalize(user.status));
const isStudent = user => ['student', 'estudiante', 'user'].includes(normalize(user.role || user.rol)) &&
    ['active', 'cursando', 'activo', 'approved', 'aprobado'].includes(normalize(user.status));
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const references = (document, id) => document?.adjuntoDrive?.id === id ||
    (Array.isArray(document?.historialIntentos) && document.historialIntentos.some(attempt => attempt?.adjuntoDrive?.id === id));

export function taskAccess(user, activity, now = Date.now()) {
    if (!isStudent(user) || !activity || activity.visible === false || activity.activa === false ||
        !normalize(activity.programa) || normalize(user.programa) !== normalize(activity.programa)) return false;
    if (['visiblePara', 'sedes', 'horarios'].some(field => activity[field] != null && !Array.isArray(activity[field]))) return false;
    for (const [field, before] of [['fechaInicio', true], ['fechaFin', false]]) {
        if (!activity[field]) continue;
        const date = Date.parse(activity[field]);
        if (Number.isNaN(date) || (before ? date > now : date < now)) return false;
    }
    if (activity.visiblePara?.length) return activity.visiblePara.map(normalize).includes(`${normalize(user.sede)}-${normalize(user.horario)}`);
    return (!activity.sedes?.length || activity.sedes.map(normalize).includes(normalize(user.sede))) &&
        (!activity.horarios?.length || activity.horarios.map(normalize).includes(normalize(user.horario)));
}

function taskEmails(users, activity, now) {
    const groups = new Map();
    for (const user of users) {
        if (!isEnrollment(user)) continue;
        const email = emailOf(user.email);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
        if (!groups.has(email)) groups.set(email, []);
        groups.get(email).push(user);
    }
    return [...groups].filter(([, profiles]) => profiles.every(user => taskAccess(user, activity, now))).map(([email]) => email);
}

export async function identifyTaskUser(token, env, http) {
    const result = await http(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(8000)
    });
    if (!result.ok) throw failure(401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
    const user = (await result.json()).users?.[0];
    if (!user?.localId || !user.emailVerified || !user.email || user.disabled) {
        throw failure(403, 'Inicia sesión con tu correo verificado para gestionar archivos de tareas.');
    }
    const firebase = createFirestoreApi({ env, http });
    const profile = await firebase.get('users', user.localId);
    if (profile && ['admin', 'superadmin'].includes(normalize(profile.role || profile.rol))) {
        return { uid: user.localId, email: emailOf(user.email), admin: true, token };
    }
    const matches = await firebase.request(':runQuery', { method: 'POST', body: JSON.stringify({
        structuredQuery: {
            from: [{ collectionId: 'users' }], select: { fields: FIELDS.map(fieldPath => ({ fieldPath })) },
            where: { fieldFilter: { field: { fieldPath: 'email' }, op: 'EQUAL', value: { stringValue: emailOf(user.email) } } }
        }
    }) });
    const profiles = matches.filter(item => item.document).map(item => documentData(item.document)).filter(isEnrollment);
    if (profile && isEnrollment(profile) && emailOf(profile.email) === emailOf(user.email) && !profiles.some(item => item.id === profile.id)) profiles.push(profile);
    if (!profiles.length || !profiles.every(isStudent)) throw failure(403, 'Solo estudiantes activos pueden enviar archivos de tareas.');
    return { uid: user.localId, email: emailOf(user.email), admin: false, profiles, token };
}

export function createTaskService({ env = process.env, http = (...args) => fetch(...args), getStore = privateStore, now = Date.now } = {}) {
    const firebase = createFirestoreApi({ env, http });
    let store, connection, accessToken, drive, permissions;
    async function init() {
        if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID || !env.DRIVE_OAUTH_CLIENT_SECRET) throw failure(503, 'Falta configurar Drive o Firebase en Netlify.');
        store = await getStore();
        connection = await store.get('connection', { type: 'json' });
        if (!connection) throw failure(409, 'El administrador debe conectar Google Drive.');
        accessToken = await getDriveAccessToken(connection, env.DRIVE_OAUTH_CLIENT_SECRET, http);
        ({ drive, permissions } = createDriveApi({ http, accessToken }));
    }
    const folder = () => restrictedDriveFolder({ store, drive, permissions, key: 'tasks-folder', name: 'Charlotte Tareas y Entregas (privadas)' });
    const ownedFile = record => verifyDriveFile(drive, record, 'charlotteTareaId');
    const submissionId = (activityId, email) => `${activityId}-${email}`;

    async function activityFor(activityId, actor, writing = false) {
        if (!safeId(activityId)) throw failure(400, 'Actividad inválida.');
        const activity = await firebase.get('activities', activityId, actor.token);
        if (!activity) throw failure(404, 'La actividad ya no existe.');
        if (!actor.admin && !actor.profiles.every(profile => taskAccess(profile, activity, now()))) throw failure(403, 'Esta actividad no está asignada a tu matrícula activa.');
        if (writing && !actor.admin) {
            const previous = await firebase.get('entregas', submissionId(activityId, actor.email), actor.token);
            if (previous?.calificada && !previous.reintentoPermitido) throw failure(409, 'Esta entrega ya está calificada y no tiene un reintento autorizado.');
        }
        return activity;
    }
    async function recordFor(id) {
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw failure(400, 'Archivo inválido.');
        const record = await store.get(`tasks/${id}`, { type: 'json' });
        if (!record) throw failure(404, 'No se encontró el archivo de la tarea.');
        return record;
    }
    async function authorizeRecord(record, actor) {
        if (record.kind === 'tarea') {
            if (!actor.admin) await activityFor(record.activityId, actor);
        } else if (!actor.admin && (record.creatorUid !== actor.uid || record.studentEmail !== actor.email)) {
            throw failure(403, 'No puedes acceder a entregas de otro estudiante.');
        }
    }
    async function start(body, actor) {
        validateDriveFile(body, MAX_TASK_BYTES);
        if (!safeId(body.activityId) || !['tarea', 'entrega'].includes(body.kind)) throw failure(400, 'Revisa la actividad y el tipo de archivo.');
        if (body.kind === 'tarea' && !actor.admin) throw failure(403, 'Solo administración puede adjuntar la tarea.');
        if (body.kind === 'entrega') {
            if (actor.admin) throw failure(403, 'Las respuestas se envían desde la cuenta del estudiante.');
            await activityFor(body.activityId, actor, true);
        }
        const parent = await folder();
        const reserved = await drive('/files/generateIds?count=1&space=drive&type=files');
        if (!reserved.ids?.[0]) throw failure(502, 'Drive no pudo reservar el archivo.');
        const record = { id: crypto.randomUUID(), fileId: reserved.ids[0], activityId: body.activityId,
            kind: body.kind, creatorUid: actor.uid, studentEmail: actor.admin ? null : actor.email,
            nombreArchivo: body.nombreArchivo, bytes: body.bytes, phase: 'uploading', createdAt: now() };
        await store.setJSON(`tasks/${record.id}`, record);
        const uploadUrl = await beginDriveUpload({ http, accessToken, record, mimeType: body.mimeType, parent, marker: 'charlotteTareaId' });
        return { id: record.id, uploadUrl };
    }
    async function finish(id, actor) {
        const record = await recordFor(id);
        if (record.creatorUid !== actor.uid) throw failure(403, 'La carga pertenece a otra sesión.');
        if (record.kind === 'tarea' && !actor.admin) throw failure(403, 'Solo administración puede adjuntar la tarea.');
        if (record.kind === 'entrega') await activityFor(record.activityId, actor, true);
        const file = await ownedFile(record);
        if (Number(file.size) !== record.bytes) throw failure(409, 'El archivo no terminó de subir. Reintenta la carga.');
        await store.setJSON(`tasks/${id}`, { ...record, phase: 'ready' });
        return { id, nombreArchivo: record.nombreArchivo, bytes: record.bytes };
    }
    async function commit(id, actor) {
        const record = await recordFor(id);
        if (record.creatorUid !== actor.uid || record.phase === 'uploading') throw failure(403, 'No puedes confirmar esta carga.');
        const source = record.kind === 'tarea'
            ? await firebase.get('activities', record.activityId, actor.token)
            : await firebase.get('entregas', submissionId(record.activityId, record.studentEmail), actor.token);
        if (!references(source, id)) throw failure(409, 'Guarda primero la actividad o la entrega con su archivo.');
        await store.setJSON(`tasks/${id}`, { ...record, phase: 'active' });
        return { saved: true };
    }
    async function discard(id, actor) {
        const record = await recordFor(id);
        if (record.creatorUid !== actor.uid && !actor.admin) throw failure(403, 'No puedes eliminar este archivo.');
        const source = record.kind === 'tarea'
            ? await firebase.get('activities', record.activityId, actor.token)
            : await firebase.get('entregas', submissionId(record.activityId, record.studentEmail), actor.token);
        if (references(source, id)) throw failure(409, 'El archivo ya forma parte de una actividad o entrega guardada; no se eliminó.');
        await drive(`/files/${encodeURIComponent(record.fileId)}`, { method: 'DELETE' });
        await store.delete(`tasks/${id}`);
        return { deleted: true };
    }
    async function file(body, actor) {
        let source;
        if (body.kind === 'tarea') {
            source = await activityFor(body.activityId, actor);
        } else if (body.kind === 'entrega' && typeof body.submissionId === 'string' && body.submissionId.length <= 512) {
            if (!actor.admin && !body.submissionId.endsWith(`-${actor.email}`)) throw failure(403, 'No puedes acceder a entregas de otro estudiante.');
            source = await firebase.get('entregas', body.submissionId, actor.token);
        } else throw failure(400, 'Archivo solicitado inválido.');
        const attachment = body.attachmentId || source?.adjuntoDrive?.id;
        if (!source || !attachment || !references(source, attachment)) throw failure(404, 'Esta entrega o actividad no tiene ese archivo adjunto.');
        const record = await recordFor(attachment);
        if (record.kind !== body.kind || (record.kind === 'tarea' ? source.id !== record.activityId :
            source.actividadId !== record.activityId || emailOf(source.estudianteId) !== record.studentEmail)) {
            throw failure(403, 'El archivo no corresponde a esta entrega.');
        }
        await authorizeRecord(record, actor);
        if (!['ready', 'active'].includes(record.phase)) throw failure(409, 'El archivo aún no está listo.');
        await ownedFile(record);
        if (!actor.admin && emailOf(connection.email) !== actor.email) {
            await drive(`/files/${encodeURIComponent(record.fileId)}/permissions?sendNotificationEmail=false`, {
                method: 'POST', body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: actor.email })
            });
        }
        return { url: `https://drive.google.com/file/d/${record.fileId}/view`, nombreArchivo: record.nombreArchivo };
    }
    async function sync() {
        const lease = await store.getWithMetadata('tasks-sync-lease', { type: 'json' });
        if (lease?.data?.until > now()) return { busy: true };
        const claim = await store.setJSON('tasks-sync-lease', { until: now() + 60000 }, lease ? { onlyIfMatch: lease.etag } : { onlyIfNew: true });
        if (!claim.modified) return { busy: true };
        const report = { processed: 0, pending: 0, errors: [], at: new Date(now()).toISOString() };
        const budget = { remaining: 20, until: now() + 18000 };
        try {
            const listing = await store.list({ prefix: 'tasks/' });
            if (!listing.blobs.length) return report;
            await folder();
            const [users, activities] = await Promise.all([firebase.list('users', FIELDS),
                firebase.list('activities', ['adjuntoDrive', 'programa', 'sedes', 'horarios', 'visiblePara', 'visible', 'activa', 'fechaInicio', 'fechaFin'])]);
            const activityMap = new Map(activities.map(activity => [activity.id, activity]));
            const keys = listing.blobs.map(blob => blob.key).sort();
            const cursor = await store.get('tasks-sync-cursor', { type: 'text' });
            const first = keys.findIndex(key => key > (cursor || ''));
            const ordered = first > 0 ? [...keys.slice(first), ...keys.slice(0, first)] : keys;
            for (const key of ordered) {
                if (!budget.remaining || now() >= budget.until) { report.pending++; break; }
                const record = await store.get(key, { type: 'json' });
                if (!record) continue;
                try {
                    if (record.phase === 'uploading') {
                        if (now() - record.createdAt > 24 * 60 * 60 * 1000) {
                            budget.remaining--;
                            await drive(`/files/${encodeURIComponent(record.fileId)}`, { method: 'DELETE' });
                            await store.delete(key);
                            report.processed++;
                        }
                        await store.set('tasks-sync-cursor', key);
                        continue;
                    }
                    const activity = activityMap.get(record.activityId);
                    await ownedFile(record);
                    const authorProfiles = users.filter(user => isEnrollment(user) && emailOf(user.email) === record.studentEmail);
                    const emails = record.kind === 'tarea'
                        ? (activity?.adjuntoDrive?.id === record.id ? taskEmails(users, activity, now()) : [])
                        : (authorProfiles.length && authorProfiles.every(isStudent) ? [record.studentEmail] : []);
                    const result = await reconcileDriveReaders({ drive, permissions, record, emails, ownerEmail: connection.email, budget, now });
                    await store.setJSON(key, { ...record, grantCursor: result.grantCursor,
                        lastSynced: result.complete ? report.at : null, lastError: result.errors.map(item => item.error).join(' ') });
                    report.processed++;
                    if (!result.complete) report.pending++;
                    report.errors.push(...result.errors.map(item => ({ id: record.id, ...item })));
                } catch (error) {
                    const message = error.status ? error.message : 'No se pudo revisar el archivo; se reintentará.';
                    await store.setJSON(key, { ...record, lastError: message });
                    report.errors.push({ id: record.id, error: message });
                }
                await store.set('tasks-sync-cursor', key);
            }
            return report;
        } catch (error) {
            report.error = error.status ? error.message : 'Falló la sincronización de tareas.';
            throw error;
        } finally {
            await store.setJSON('tasks-sync-status', report);
            await store.setJSON('tasks-sync-lease', { until: 0 }, { onlyIfMatch: claim.etag });
        }
    }
    async function status() { return { sync: await store.get('tasks-sync-status', { type: 'json' }) }; }
    return { init, start, finish, commit, discard, file, sync, status };
}
