import { failure, ORIGIN } from '../functions/drive-oauth.mjs';

const emailOf = value => String(value || '').trim().toLowerCase();

export function validateDriveFile(body, maxBytes = Infinity) {
    if (typeof body.nombreArchivo !== 'string' || !body.nombreArchivo.trim() || body.nombreArchivo.length > 255 ||
        /[\u0000-\u001f]/.test(body.nombreArchivo) || !Number.isSafeInteger(body.bytes) || body.bytes <= 0 ||
        typeof body.mimeType !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(body.mimeType)) {
        throw failure(400, 'El archivo debe tener un nombre, tamaño y formato válidos.');
    }
    if (body.bytes > maxBytes) throw failure(400, `El archivo supera el máximo de ${maxBytes / 1024 / 1024} MB.`);
}

export function createDriveApi({ http, accessToken }) {
    async function drive(path, options = {}) {
        const result = await http(`https://www.googleapis.com/drive/v3${path}`, {
            ...options, signal: AbortSignal.timeout(8000),
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
        });
        if (!result.ok && !(options.method === 'DELETE' && result.status === 404)) {
            const details = (result.headers.get('content-type') || '').includes('application/json') ? await result.json() : null;
            const reason = typeof details?.error?.message === 'string' ? details.error.message.trim().slice(0, 500) : '';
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
    return { drive, permissions };
}

export async function restrictedDriveFolder({ store, drive, permissions, key, name }) {
    let data = await store.get(key, { type: 'json' });
    if (!data) {
        const created = await drive('/files?fields=id', { method: 'POST', body: JSON.stringify({
            name, mimeType: 'application/vnd.google-apps.folder'
        }) });
        await store.setJSON(key, { id: created.id }, { onlyIfNew: true });
        data = await store.get(key, { type: 'json' });
    }
    const info = await drive(`/files/${encodeURIComponent(data.id)}?fields=id,ownedByMe,trashed,mimeType`);
    if (!info.ownedByMe || info.trashed || info.mimeType !== 'application/vnd.google-apps.folder') {
        throw failure(409, 'La carpeta no está disponible en el Drive propietario.');
    }
    if ((await permissions(data.id)).some(permission => permission.role !== 'owner')) {
        throw failure(409, 'La carpeta debe estar Restringida y sin lectores adicionales. Corrige sus permisos en Drive.');
    }
    return data.id;
}

export async function verifyDriveFile(drive, record, marker) {
    const file = await drive(`/files/${encodeURIComponent(record.fileId)}?fields=id,size,ownedByMe,trashed,appProperties`);
    if (!file.ownedByMe || file.trashed || file.appProperties?.[marker] !== record.id) {
        throw failure(409, 'El archivo no pertenece a esta publicación o fue retirado de Drive.');
    }
    return file;
}

export async function beginDriveUpload({ http, accessToken, record, mimeType, parent, marker }) {
    const upload = await http('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Origin: ORIGIN,
            'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(record.bytes) },
        body: JSON.stringify({ id: record.fileId, name: record.nombreArchivo, mimeType,
            parents: [parent], writersCanShare: false, appProperties: { [marker]: record.id } })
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
        throw failure(502, 'Drive no habilitó la carga desde cursoscharlotte.com (CORS). No se publicó el archivo.');
    }
    return uploadUrl;
}

export async function reconcileDriveReaders({ drive, permissions, record, emails, ownerEmail, budget, now = Date.now }) {
    const result = { complete: false, errors: [], grantCursor: record.grantCursor || '' };
    const allowed = new Set(emails.map(emailOf));
    allowed.delete(emailOf(ownerEmail));
    const current = await permissions(record.fileId);
    const revoke = current.filter(permission => permission.role !== 'owner' &&
        (permission.type !== 'user' || permission.role !== 'reader' || !allowed.has(emailOf(permission.emailAddress))));
    for (const permission of revoke) {
        if (!budget.remaining || now() >= budget.until) return result;
        budget.remaining--;
        await drive(`/files/${encodeURIComponent(record.fileId)}/permissions/${encodeURIComponent(permission.id)}`, { method: 'DELETE' });
    }
    const existing = new Set(current.filter(permission => permission.type === 'user' && permission.role === 'reader')
        .map(permission => emailOf(permission.emailAddress)));
    const missing = [...allowed].filter(email => !existing.has(email)).sort();
    // Los destinatarios rechazados no deben bloquear siempre al mismo grupo.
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
