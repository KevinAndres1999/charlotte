import { failure, firebaseDocuments } from '../functions/drive-oauth.mjs';

function decode(value) {
    if ('stringValue' in value) return value.stringValue;
    if ('timestampValue' in value) return value.timestampValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return value.doubleValue;
    if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
    if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decode(item)]));
    return null;
}

export function documentData(document) {
    return { ...Object.fromEntries(Object.entries(document.fields || {}).map(([key, value]) => [key, decode(value)])),
        id: document.name.split('/').pop() };
}

export function createFirestoreApi({ env, http }) {
    async function request(path, options = {}, token, allowMissing = false) {
        const url = new URL(`${firebaseDocuments(env)}${path.startsWith(':') ? '' : '/'}${path}`);
        url.searchParams.set('key', env.FIREBASE_API_KEY);
        const result = await http(url.href, {
            ...options, signal: AbortSignal.timeout(8000),
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
        });
        if (result.status === 404 && (allowMissing || options.method === 'DELETE')) return null;
        if (!result.ok) throw failure(502, `No se pudieron leer o guardar los datos (HTTP ${result.status}).`);
        return result.status === 204 ? null : result.json();
    }

    async function get(collection, id, token) {
        const result = await request(`${collection}/${encodeURIComponent(id)}`, {}, token, true);
        return result ? documentData(result) : null;
    }

    async function list(collection, fields = [], token) {
        const result = [];
        let next = '';
        do {
            const query = new URLSearchParams({ pageSize: '300' });
            fields.forEach(field => query.append('mask.fieldPaths', field));
            if (next) query.set('pageToken', next);
            const page = await request(`${collection}?${query}`, {}, token);
            result.push(...(page.documents || []).map(documentData));
            next = page.nextPageToken || '';
        } while (next);
        return result;
    }
    return { request, get, list };
}
