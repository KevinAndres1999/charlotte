'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { crearHandler, servidoresTurn } = require(path.join(__dirname, '..', 'netlify', 'functions', 'ice-servers.js'));

const evento = (token, metodo = 'GET') => ({ httpMethod: metodo, headers: token ? { authorization: `Bearer ${token}` } : {} });
const usuario = uid => async () => ({ uid });
const sinRed = async () => { throw new Error('no debería llamar a la red'); };

test('exige sesión y rechaza métodos no permitidos', async () => {
    const handler = crearHandler({ entorno: {}, http: sinRed, identificarUsuario: usuario('a') });
    assert.equal((await handler(evento(null))).statusCode, 401);
    assert.equal((await handler(evento('t', 'DELETE'))).statusCode, 405);
});

test('una sesión inválida no recibe credenciales', async () => {
    const handler = crearHandler({ entorno: {}, http: sinRed, identificarUsuario: async () => { throw Object.assign(new Error('Sesión inválida.'), { status: 401 }); } });
    const respuesta = await handler(evento('malo'));
    assert.equal(respuesta.statusCode, 401);
    assert.doesNotMatch(respuesta.body, /credential/);
});

test('sin configuración usa STUN de Google y el respaldo gratuito Open Relay', async () => {
    const handler = crearHandler({ entorno: {}, http: sinRed, identificarUsuario: usuario('b') });
    const cuerpo = JSON.parse((await handler(evento('t'))).body);
    assert.equal(cuerpo.origen, 'openrelay');
    assert.ok(cuerpo.iceServers.some(s => String(s.urls).includes('stun.l.google.com')));
    assert.ok(cuerpo.iceServers.some(s => String(s.urls).startsWith('turns:')));
});

test('usa un TURN propio cuando está configurado', async () => {
    const entorno = { TURN_URLS: 'turn:turno.ejemplo.com:3478, turns:turno.ejemplo.com:443', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'c' };
    const resultado = await servidoresTurn(entorno, sinRed);
    assert.equal(resultado.origen, 'propio');
    assert.deepEqual(resultado.servidores[0].urls, ['turn:turno.ejemplo.com:3478', 'turns:turno.ejemplo.com:443']);
});

test('prefiere Metered y, si falla, cae al respaldo sin romper la llamada', async () => {
    const entorno = { METERED_DOMAIN: 'https://charlotte.metered.live/', METERED_API_KEY: 'k' };
    let url = '';
    const ok = await servidoresTurn(entorno, async direccion => { url = direccion; return { ok: true, json: async () => [{ urls: 'turn:x', username: 'a', credential: 'b' }] }; });
    assert.equal(ok.origen, 'metered');
    assert.equal(url, 'https://charlotte.metered.live/api/v1/turn/credentials?apiKey=k');

    const caido = await servidoresTurn(entorno, async () => { throw new Error('caído'); });
    assert.equal(caido.origen, 'openrelay');
    const vacio = await servidoresTurn(entorno, async () => ({ ok: true, json: async () => [] }));
    assert.equal(vacio.origen, 'openrelay');
});

test('limita las solicitudes por usuario', async () => {
    const handler = crearHandler({ entorno: {}, http: sinRed, identificarUsuario: usuario('limite') });
    let ultimo;
    for (let i = 0; i < 41; i++) ultimo = await handler(evento('t'));
    assert.equal(ultimo.statusCode, 429);
    const otro = crearHandler({ entorno: {}, http: sinRed, identificarUsuario: usuario('otro') });
    assert.equal((await otro(evento('t'))).statusCode, 200);
});
