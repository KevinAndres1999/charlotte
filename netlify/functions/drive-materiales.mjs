import { createService } from '../lib/drive-materiales.mjs';
import { identifyAdmin, failure, ORIGIN } from './drive-oauth.mjs';

export function createHandler({
    env = process.env, http = (...args) => fetch(...args),
    authenticate = identifyAdmin, serviceFactory = createService
} = {}) {
    return async request => {
        const json = (status, data) => new Response(JSON.stringify(data), {
            status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
        try {
            if (!['GET', 'POST'].includes(request.method)) return json(405, { error: 'Método no permitido.' });
            if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID) throw failure(503, 'Falta configurar Firebase en Netlify.');
            const authorization = request.headers.get('authorization') || '';
            if (!authorization.startsWith('Bearer ')) throw failure(401, 'Inicia sesión como administrador.');
            const token = authorization.slice(7);
            const admin = await authenticate(token, env, http);
            if (request.method === 'POST' && request.headers.get('origin') !== ORIGIN) throw failure(403, 'Origen no autorizado.');
            let body = {};
            if (request.method === 'POST') {
                try { body = await request.json(); } catch (error) { throw failure(400, 'Solicitud inválida.'); }
                if (!['start', 'publish', 'delete', 'sync'].includes(body?.action)) throw failure(400, 'Acción desconocida.');
            }
            const service = serviceFactory({ env, http });
            await service.init();
            if (request.method === 'GET') return json(200, await service.status());
            if (body.action === 'start') return json(200, await service.start(body, admin));
            if (body.action === 'publish') return json(200, await service.publish(body.id, token));
            if (body.action === 'delete') return json(200, await service.remove(body.id, token));
            return json(200, await service.sync());
        } catch (error) {
            console.error('Error de materiales Drive:', error.status || 500);
            return json(error.status || 500, {
                error: error.status ? error.message : 'No se pudo completar la operación de Drive. Reintenta o comprueba la conexión.'
            });
        }
    };
}

export default createHandler();
