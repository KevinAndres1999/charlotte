/**
 * Servidores ICE (STUN/TURN) para las videoconferencias.
 * Valida la sesión de Firebase y devuelve la lista que usa RTCPeerConnection.
 *
 * Prioridad de TURN:
 *  1. Metered (credenciales temporales): METERED_DOMAIN + METERED_API_KEY
 *  2. Servidor propio: TURN_URLS (separadas por coma) + TURN_USERNAME + TURN_CREDENTIAL
 *  3. Open Relay público y gratuito de Metered (sin registro; con cupo compartido)
 */
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

const OPEN_RELAY = [
  { urls: 'stun:openrelay.metered.ca:80' },
  { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turns:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
];

const LIMITE_SOLICITUDES = 40;
const VENTANA_MS = 60 * 60 * 1000;
const solicitudes = new Map();

const json = (statusCode, cuerpo) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(cuerpo)
});

function limitar(uid, ahora = Date.now()) {
  const recientes = (solicitudes.get(uid) || []).filter(marca => ahora - marca < VENTANA_MS);
  if (recientes.length >= LIMITE_SOLICITUDES) return false;
  recientes.push(ahora);
  solicitudes.set(uid, recientes);
  return true;
}

async function identificar(token, entorno, http) {
  const apiKey = entorno.FIREBASE_API_KEY;
  if (!apiKey) throw Object.assign(new Error('Configuración de Firebase incompleta.'), { status: 500 });
  const cuenta = await http(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: token })
  });
  if (!cuenta.ok) throw Object.assign(new Error('Sesión inválida.'), { status: 401 });
  const usuario = (await cuenta.json()).users?.[0];
  if (!usuario?.localId || usuario.disabled) throw Object.assign(new Error('Sesión inválida.'), { status: 401 });
  return { uid: usuario.localId };
}

async function servidoresTurn(entorno, http) {
  if (entorno.METERED_DOMAIN && entorno.METERED_API_KEY) {
    try {
      const dominio = String(entorno.METERED_DOMAIN).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      const respuesta = await http(`https://${dominio}/api/v1/turn/credentials?apiKey=${encodeURIComponent(entorno.METERED_API_KEY)}`);
      if (respuesta.ok) {
        const lista = await respuesta.json();
        if (Array.isArray(lista) && lista.length) return { origen: 'metered', servidores: lista };
      }
    } catch (error) {
      console.warn('Metered no respondió, se usa el respaldo:', error.message);
    }
  }
  if (entorno.TURN_URLS && entorno.TURN_USERNAME && entorno.TURN_CREDENTIAL) {
    const urls = String(entorno.TURN_URLS).split(',').map(url => url.trim()).filter(Boolean);
    if (urls.length) return { origen: 'propio', servidores: [{ urls, username: entorno.TURN_USERNAME, credential: entorno.TURN_CREDENTIAL }] };
  }
  return { origen: 'openrelay', servidores: OPEN_RELAY };
}

function crearHandler({ entorno = process.env, http = (...args) => fetch(...args), identificarUsuario = identificar } = {}) {
  return async event => {
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST') return json(405, { error: 'Método no permitido.' });
    const autorizacion = event.headers?.authorization || event.headers?.Authorization || '';
    const token = autorizacion.startsWith('Bearer ') ? autorizacion.slice(7).trim() : '';
    if (!token) return json(401, { error: 'Inicia sesión para unirte a la videoconferencia.' });

    let usuario;
    try {
      usuario = await identificarUsuario(token, entorno, http);
    } catch (error) {
      return json(error.status || 401, { error: error.message || 'Sesión inválida.' });
    }
    if (!limitar(usuario.uid)) return json(429, { error: 'Demasiadas solicitudes. Intenta más tarde.' });

    const { origen, servidores } = await servidoresTurn(entorno, http);
    return json(200, { iceServers: [...STUN, ...servidores], origen, ttl: 600 });
  };
}

exports.handler = crearHandler();
exports.crearHandler = crearHandler;
exports.servidoresTurn = servidoresTurn;
