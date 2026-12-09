import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
    createHandler, encryptRefreshToken, decryptRefreshToken, getDriveAccessToken
} from '../netlify/functions/drive-oauth.mjs';

const env = { FIREBASE_API_KEY: 'test-key', FIREBASE_PROJECT_ID: 'test-project', DRIVE_OAUTH_CLIENT_SECRET: 'test-secret' };
const origin = 'https://cursoscharlotte.com';
const scope = 'https://www.googleapis.com/auth/drive.file';
const ok = value => ({ ok: true, json: async () => value });
const getEvent = () => ({ httpMethod: 'GET', headers: { authorization: 'Bearer test-session' } });

function harness(overrides = {}) {
    const saved = new Map();
    const calls = [];
    let time = Date.now();
    const store = {
        get: async key => saved.get(key) || null,
        setJSON: async (key, value, options = {}) => {
            if (!options.onlyIfNew || !saved.has(key)) saved.set(key, value);
        },
        set: async (key, value) => saved.set(key, value),
        delete: async key => saved.delete(key)
    };
    const http = async (url, options) => {
        calls.push({ url, options });
        if (url.includes('/token')) return ok({
            access_token: 'test-access-token', refresh_token: 'test-refresh-token', scope
        });
        if (url.includes('/about')) return ok({ user: { permissionId: 'owner-id', emailAddress: 'owner@example.test' } });
        throw new Error('Solicitud inesperada');
    };
    const handler = createHandler({
        env, getStore: async () => store, now: () => time,
        authenticate: async () => ({ uid: 'admin' }), checkAdmin: async () => {},
        http, ...overrides
    });
    const start = () => handler({
        httpMethod: 'POST',
        headers: { authorization: 'Bearer test-session', origin },
        body: JSON.stringify({ action: 'connect' })
    });
    const callback = result => {
        const url = new URL(JSON.parse(result.body).authorizationUrl);
        return {
            httpMethod: 'GET',
            headers: { cookie: result.headers['Set-Cookie'].split(';')[0] },
            queryStringParameters: { state: url.searchParams.get('state'), code: 'test-code' }
        };
    };
    return { handler, start, callback, saved, calls, advance: ms => { time += ms; } };
}

test('requiere sesión y rol administrador antes de acceder al almacén privado', async () => {
    const ctx = harness({
        authenticate: async () => { throw Object.assign(new Error('Solo administrador'), { status: 403 }); },
        getStore: async () => { throw new Error('No debe leer secretos'); }
    });
    assert.equal((await ctx.handler({ httpMethod: 'GET' })).statusCode, 401);
    assert.equal((await ctx.handler(getEvent())).statusCode, 403);
});

test('rechaza un perfil estudiante incluso con sesión Firebase válida', async () => {
    let requests = 0;
    const handler = createHandler({
        env,
        http: async () => ++requests === 1
            ? ok({ users: [{ localId: 'student', emailVerified: true }] })
            : ok({ fields: { role: { stringValue: 'student' } } }),
        getStore: async () => { throw new Error('No debe leer secretos'); }
    });
    assert.equal((await handler(getEvent())).statusCode, 403);
});

test('inicia OAuth offline con PKCE y cookie segura sin exponer el secreto', async () => {
    const ctx = harness();
    const result = await ctx.start();
    assert.equal(result.statusCode, 200);
    const url = new URL(JSON.parse(result.body).authorizationUrl);
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('scope'), scope);
    assert.equal(url.searchParams.get('redirect_uri'), `${origin}/.netlify/functions/drive-oauth`);
    assert.match(result.headers['Set-Cookie'], /HttpOnly; Secure; SameSite=Lax/);
    assert.ok(!result.body.includes('test-secret'));
    assert.ok(!result.body.includes('code_verifier'));
});

test('rechaza orígenes ajenos y solicitudes inválidas sin comenzar OAuth', async () => {
    const ctx = harness();
    const result = await ctx.handler({
        httpMethod: 'POST', headers: { authorization: 'Bearer token', origin: 'https://example.test' },
        body: '{"action":"connect"}'
    });
    assert.equal(result.statusCode, 403);
    assert.equal(ctx.saved.size, 0);
});

test('callback requiere estado y cookie válidos, no acepta estados vencidos', async () => {
    const ctx = harness();
    const start = await ctx.start();
    const callback = ctx.callback(start);
    const altered = { ...callback, headers: { cookie: '__Host-charlotte-drive-state=wrong' } };
    assert.equal((await ctx.handler(altered)).statusCode, 400);
    ctx.advance(11 * 60 * 1000);
    assert.equal((await ctx.handler(callback)).statusCode, 400);
    assert.equal(ctx.calls.length, 0);
});

test('guarda el refresh token cifrado, revalida el administrador e impide reusar el callback', async () => {
    let checked = 0;
    const ctx = harness({ checkAdmin: async () => { checked++; } });
    const start = await ctx.start();
    const result = await ctx.handler(ctx.callback(start));
    assert.equal(result.statusCode, 303);
    assert.equal(checked, 1);
    const connection = ctx.saved.get('connection');
    assert.equal(connection.email, 'owner@example.test');
    assert.notEqual(connection.refreshToken, 'test-refresh-token');
    assert.equal(decryptRefreshToken(connection.refreshToken, 'test-secret'), 'test-refresh-token');
    assert.ok(!result.body.includes('test-refresh-token'));
    const exchange = new URLSearchParams(ctx.calls[0].options.body);
    assert.ok(exchange.get('code_verifier'));
    assert.equal((await ctx.handler(ctx.callback(start))).statusCode, 400);
});

test('no reemplaza el Drive original por otra cuenta', async () => {
    const ctx = harness();
    ctx.saved.set('connection', { permissionId: 'other-owner', refreshToken: 'original' });
    const start = await ctx.start();
    assert.equal((await ctx.handler(ctx.callback(start))).statusCode, 409);
    assert.equal(ctx.saved.get('connection').refreshToken, 'original');
});

test('no sustituye la cuenta reservada por otra conexión inicial simultánea', async () => {
    const ctx = harness();
    ctx.saved.set('owner', { permissionId: 'concurrent-owner' });
    const start = await ctx.start();
    assert.equal((await ctx.handler(ctx.callback(start))).statusCode, 409);
    assert.equal(ctx.saved.has('connection'), false);
});

test('el estado comprueba la renovación sin devolver tokens al cliente', async () => {
    const ctx = harness();
    await ctx.handler(ctx.callback(await ctx.start()));
    const result = await ctx.handler(getEvent());
    assert.equal(JSON.parse(result.body).connected, true);
    assert.equal(JSON.parse(result.body).email, 'owner@example.test');
    assert.ok(!result.body.includes('refreshToken'));
    assert.ok(!result.body.includes('test-access-token'));
    assert.ok(ctx.calls.some(call => call.options.body?.includes('grant_type=refresh_token')));
});

test('informa explícitamente de configuración pendiente y autorizaciones revocadas', async () => {
    const ctx = harness({ env: { ...env, DRIVE_OAUTH_CLIENT_SECRET: '' } });
    const result = JSON.parse((await ctx.handler(getEvent())).body);
    assert.equal(result.configured, false);
    assert.deepEqual(result.missing, ['DRIVE_OAUTH_CLIENT_SECRET']);
    await assert.rejects(() => getDriveAccessToken(
        { refreshToken: encryptRefreshToken('refresh', 'secret') }, 'secret', async () => ({ ok: false })
    ), /expiró o fue revocada/);
});

test('no guarda una conexión si Google no concede refresh token o cancela el acceso', async () => {
    const noRefresh = harness({ http: async () => ok({ access_token: 'token', scope }) });
    const result = await noRefresh.handler(noRefresh.callback(await noRefresh.start()));
    assert.equal(result.statusCode, 400);
    assert.equal(noRefresh.saved.has('connection'), false);

    const denied = harness();
    const callback = denied.callback(await denied.start());
    callback.queryStringParameters = { state: callback.queryStringParameters.state, error: 'access_denied' };
    assert.equal((await denied.handler(callback)).statusCode, 400);
    assert.equal(denied.saved.has('connection'), false);
});

test('el panel muestra configuración pendiente y envía la sesión solo al servidor de Charlotte', async () => {
    const source = fs.readFileSync(new URL('../js/admin/drive-conexion.js', import.meta.url), 'utf8');
    const status = {};
    const button = () => ({ addEventListener(_name, callback) { this.click = callback; } });
    const connect = button();
    const check = button();
    const calls = [];
    let destination;
    const context = {
        URL, console,
        document: {
            readyState: 'complete',
            getElementById: id => ({ driveConexionEstado: status, driveConectar: connect, driveComprobar: check })[id]
        },
        window: {
            auth: { currentUser: { getIdToken: async () => 'firebase-session' } },
            location: { href: `${origin}/admin.html`, assign: url => { destination = url; } }
        },
        fetch: async (url, options) => {
            calls.push({ url, options });
            return {
                ok: true, headers: { get: () => 'application/json' },
                json: async () => options.method === 'POST'
                    ? { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=test' }
                    : { configured: false, missing: ['DRIVE_OAUTH_CLIENT_SECRET'] }
            };
        }
    };
    vm.runInNewContext(fs.readFileSync(new URL('../js/drive-archivos.js', import.meta.url), 'utf8'), context);
    vm.runInNewContext(source, context);
    await check.click();
    assert.match(status.textContent, /DRIVE_OAUTH_CLIENT_SECRET/);
    await connect.click();
    assert.equal(new URL(destination).origin, 'https://accounts.google.com');
    assert.equal(calls[0].url, '/.netlify/functions/drive-oauth');
    assert.equal(calls[1].options.headers.Authorization, 'Bearer firebase-session');
    assert.equal(check.disabled, false);
});
