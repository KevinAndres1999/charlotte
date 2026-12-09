import { failure, ORIGIN } from './drive-oauth.mjs';
import { identifyTaskUser, createTaskService } from '../lib/drive-tareas.mjs';

export function createHandler({ env = process.env, http = (...args) => fetch(...args),
    authenticate = identifyTaskUser, serviceFactory = createTaskService } = {}) {
    return async request => {
        const json = (status, data) => new Response(JSON.stringify(data), {
            status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
        try {
            if (request.method !== 'POST') return json(405, { error: 'Método no permitido.' });
            if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID) throw failure(503, 'Falta configurar Firebase.');
            const authorization = request.headers.get('authorization') || '';
            if (!authorization.startsWith('Bearer ')) throw failure(401, 'Inicia sesión para gestionar tareas.');
            const actor = await authenticate(authorization.slice(7), env, http);
            if (request.headers.get('origin') !== ORIGIN) throw failure(403, 'Origen no autorizado.');
            let body;
            try { body = await request.json(); } catch { throw failure(400, 'Solicitud inválida.'); }
            if (!['start', 'finish', 'commit', 'discard', 'file', 'sync', 'status'].includes(body?.action)) throw failure(400, 'Acción desconocida.');
            if (['sync', 'status'].includes(body.action) && !actor.admin) throw failure(403, 'Solo administración puede revisar la sincronización.');
            const service = serviceFactory({ env, http });
            await service.init();
            if (body.action === 'start') return json(200, await service.start(body, actor));
            if (body.action === 'file') return json(200, await service.file(body, actor));
            if (body.action === 'sync') return json(200, await service.sync());
            if (body.action === 'status') return json(200, await service.status());
            return json(200, await service[body.action](body.id, actor));
        } catch (error) {
            console.error('Error de archivos de tareas:', error.status || 500);
            return json(error.status || 500, { error: error.status ? error.message : 'No se pudo completar la operación de tareas. Reintenta.' });
        }
    };
}
export default createHandler();
