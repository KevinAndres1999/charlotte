import crypto from 'node:crypto';
import { getStore as openStore } from '@netlify/blobs';

const CLIENT_ID = '971007838036-1ok0jqtp777fofr67eu2knhfk4m3o7h0.apps.googleusercontent.com';
const ORIGIN = 'https://cursoscharlotte.com';
const CALLBACK = `${ORIGIN}/.netlify/functions/drive-oauth`;
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const COOKIE = '__Host-charlotte-drive-state';
const STATE_TTL = 10 * 60 * 1000;
const CONNECTION_KEY = 'connection';

function failure(status, message) {
    return Object.assign(new Error(message), { status });
}

function response(statusCode, body, headers = {}) {
    return {
        statusCode,
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            ...headers
        },
        body: JSON.stringify(body)
    };
}

function stateCookie(value, maxAge) {
    return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function digest(value) {
    return crypto.createHash('sha256').update(value).digest('base64url');
}

function encryptRefreshToken(value, secret) {
    const iv = crypto.randomBytes(12);
    const key = crypto.createHash('sha256').update(`charlotte-drive:${secret}`).digest();
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64url')).join('.');
}

function decryptRefreshToken(value, secret) {
    const parts = value.split('.').map(part => Buffer.from(part, 'base64url'));
    if (parts.length !== 3) throw failure(500, 'La autorización de Drive está dañada. Vuelve a conectar.');
    const key = crypto.createHash('sha256').update(`charlotte-drive:${secret}`).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, parts[0]);
    decipher.setAuthTag(parts[1]);
    return Buffer.concat([decipher.update(parts[2]), decipher.final()]).toString('utf8');
}

async function privateStore() {
    return openStore({ name: 'charlotte-drive-private', consistency: 'strong' });
}

function firebaseDocuments(env) {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/(default)/documents`;
}

async function requireAdminProfile(uid, env, http) {
    const result = await http(`${firebaseDocuments(env)}/users/${encodeURIComponent(uid)}?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`);
    if (!result.ok) throw failure(403, 'No se pudo validar el perfil de administrador.');
    const fields = (await result.json()).fields || {};
    const role = (fields.role?.stringValue || fields.rol?.stringValue || '').toLowerCase();
    if (!['admin', 'superadmin'].includes(role)) throw failure(403, 'Solo un administrador puede conectar Drive.');
}

async function identifyAdmin(token, env, http) {
    const result = await http(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token })
    });
    if (!result.ok) throw failure(401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
    const user = (await result.json()).users?.[0];
    if (!user?.localId || !user.emailVerified || user.disabled) {
        throw failure(403, 'Inicia sesión con un administrador cuyo correo esté verificado.');
    }
    await requireAdminProfile(user.localId, env, http);
    return { uid: user.localId };
}

async function getDriveAccessToken(connection, secret, http) {
    let refreshToken;
    try {
        refreshToken = decryptRefreshToken(connection.refreshToken, secret);
    } catch (error) {
        throw failure(503, 'No se pudo leer la autorización de Drive. Vuelve a conectar la cuenta original.');
    }
    const result = await http('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: CLIENT_ID,
            client_secret: secret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token'
        }).toString()
    });
    if (!result.ok) throw failure(503, 'La autorización de Drive expiró o fue revocada. Vuelve a conectar la cuenta original.');
    const tokens = await result.json();
    if (!tokens.access_token) throw failure(502, 'Google no devolvió una autorización válida de Drive.');
    return tokens.access_token;
}

function createHandler({
    env = process.env,
    http = (...args) => fetch(...args),
    getStore = privateStore,
    authenticate = identifyAdmin,
    checkAdmin = requireAdminProfile,
    now = Date.now
} = {}) {
    return async event => {
        const headers = event.headers || {};
        const params = event.queryStringParameters || {};
        const isCallback = event.httpMethod === 'GET' && ('code' in params || 'error' in params);
        const clearCookie = { 'Set-Cookie': stateCookie('', 0) };
        try {
            if (!['GET', 'POST'].includes(event.httpMethod)) return response(405, { error: 'Método no permitido.' });
            const missing = ['DRIVE_OAUTH_CLIENT_SECRET', 'FIREBASE_API_KEY', 'FIREBASE_PROJECT_ID'].filter(key => !env[key]);
            if (isCallback && missing.length) throw failure(503, 'Falta configurar la conexión de Drive en Netlify.');
            if (isCallback) {
                const state = params.state || '';
                const cookies = String(headers.cookie || headers.Cookie || '').split(';').map(value => value.trim());
                const cookie = cookies.find(value => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '';
                if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(cookie) ||
                    !crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(state))) {
                    throw failure(400, 'La autorización no corresponde a este navegador. Vuelve a conectar Drive.');
                }
                const store = await getStore(event);
                const key = `oauth/${digest(state)}`;
                const pending = await store.get(key, { type: 'json' });
                if (!pending || now() - pending.createdAt > STATE_TTL) {
                    if (pending) await store.delete(key);
                    throw failure(400, 'La autorización expiró. Vuelve a conectar Drive.');
                }
                await store.delete(key);
                await checkAdmin(pending.uid, env, http);
                if (params.error) throw failure(400, 'No autorizaste el acceso a Drive. Puedes volver a intentarlo.');
                const exchange = await http('https://oauth2.googleapis.com/token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams({
                        code: params.code,
                        client_id: CLIENT_ID,
                        client_secret: env.DRIVE_OAUTH_CLIENT_SECRET,
                        redirect_uri: CALLBACK,
                        grant_type: 'authorization_code',
                        code_verifier: pending.verifier
                    }).toString()
                });
                if (!exchange.ok) throw failure(502, 'Google no pudo completar la autorización. Revisa el cliente OAuth y vuelve a conectar.');
                const tokens = await exchange.json();
                if (!tokens.access_token || !tokens.refresh_token || !(tokens.scope || '').split(' ').includes(SCOPE)) {
                    throw failure(400, 'Google no concedió acceso permanente a los archivos. Vuelve a conectar y acepta el permiso solicitado.');
                }
                const about = await http('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,permissionId)', {
                    headers: { Authorization: `Bearer ${tokens.access_token}` }
                });
                if (!about.ok) throw failure(502, 'No se pudo comprobar la cuenta de Drive.');
                const account = (await about.json()).user;
                if (!account?.permissionId || !account.emailAddress) throw failure(502, 'Google no devolvió la cuenta propietaria de Drive.');
                const previous = await store.get(CONNECTION_KEY, { type: 'json' });
                if (previous && previous.permissionId !== account.permissionId) {
                    throw failure(409, 'Ya hay otra cuenta de Drive conectada. Usa la cuenta propietaria original para conservar el acceso a sus archivos.');
                }
                // La reserva atómica impide que dos conexiones iniciales cambien de propietario.
                await store.setJSON('owner', { permissionId: previous?.permissionId || account.permissionId }, { onlyIfNew: true });
                const owner = await store.get('owner', { type: 'json' });
                if (owner.permissionId !== account.permissionId) {
                    throw failure(409, 'Otra cuenta propietaria ya fue conectada. Vuelve a autorizar la cuenta original.');
                }
                await store.setJSON(CONNECTION_KEY, {
                    permissionId: account.permissionId,
                    email: account.emailAddress,
                    connectedAt: new Date(now()).toISOString(),
                    connectedBy: pending.uid,
                    refreshToken: encryptRefreshToken(tokens.refresh_token, env.DRIVE_OAUTH_CLIENT_SECRET)
                });
                return {
                    statusCode: 303,
                    headers: { Location: `${ORIGIN}/admin.html?drive=conectado#materiales`, 'Cache-Control': 'no-store', ...clearCookie },
                    body: ''
                };
            }

            if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID) throw failure(503, 'Falta configurar Firebase en las funciones de Netlify.');
            const authorization = headers.authorization || headers.Authorization || '';
            if (!authorization.startsWith('Bearer ')) throw failure(401, 'Inicia sesión para conectar Drive.');
            const admin = await authenticate(authorization.slice(7), env, http);
            if (event.httpMethod === 'GET') {
                if (missing.length) return response(200, { configured: false, connected: false, missing });
                const store = await getStore(event);
                const connection = await store.get(CONNECTION_KEY, { type: 'json' });
                if (connection) await getDriveAccessToken(connection, env.DRIVE_OAUTH_CLIENT_SECRET, http);
                return response(200, {
                    configured: true,
                    connected: Boolean(connection),
                    email: connection?.email || '',
                    connectedAt: connection?.connectedAt || ''
                });
            }
            if ((headers.origin || headers.Origin) !== ORIGIN) throw failure(403, 'Origen no autorizado.');
            if (missing.length) throw failure(503, 'Agrega DRIVE_OAUTH_CLIENT_SECRET en Netlify antes de conectar Drive.');
            let body;
            try {
                body = JSON.parse(event.body || '{}');
            } catch (error) {
                throw failure(400, 'Solicitud inválida.');
            }
            if (body.action !== 'connect') throw failure(400, 'Acción desconocida.');
            const store = await getStore(event);
            // Una sola solicitud vigente por administrador limita estados abandonados y reintentos.
            const index = `admin-state/${admin.uid}`;
            const oldKey = await store.get(index, { type: 'text' });
            if (oldKey) await store.delete(oldKey);
            const state = crypto.randomBytes(32).toString('base64url');
            const verifier = crypto.randomBytes(32).toString('base64url');
            const key = `oauth/${digest(state)}`;
            await store.setJSON(key, { uid: admin.uid, verifier, createdAt: now() });
            await store.set(index, key);
            const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
            url.search = new URLSearchParams({
                client_id: CLIENT_ID,
                redirect_uri: CALLBACK,
                response_type: 'code',
                scope: SCOPE,
                access_type: 'offline',
                prompt: 'consent',
                state,
                code_challenge: digest(verifier),
                code_challenge_method: 'S256'
            }).toString();
            return response(200, { authorizationUrl: url.href }, { 'Set-Cookie': stateCookie(state, STATE_TTL / 1000) });
        } catch (error) {
            console.error('Error de conexión de Drive:', error.status || 500);
            return response(error.status || 500, {
                error: error.status ? error.message : 'No se pudo conectar Drive. Revisa la configuración del servidor e inténtalo nuevamente.'
            }, isCallback ? clearCookie : {});
        }
    };
}

const handler = createHandler();

export default async function (request) {
    const url = new URL(request.url);
    const result = await handler({
        httpMethod: request.method,
        headers: Object.fromEntries(request.headers),
        queryStringParameters: Object.fromEntries(url.searchParams),
        body: request.method === 'POST' ? await request.text() : null
    });
    return new Response(result.body, { status: result.statusCode, headers: result.headers });
}

export {
    createHandler, encryptRefreshToken, decryptRefreshToken, getDriveAccessToken,
    privateStore, identifyAdmin, firebaseDocuments, failure, ORIGIN
};
