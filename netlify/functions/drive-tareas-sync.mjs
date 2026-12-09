import { createTaskService } from '../lib/drive-tareas.mjs';

export default async function () {
    try {
        const service = createTaskService();
        await service.init();
        const report = await service.sync();
        if (report.errors?.length) console.error('Tareas: permisos pendientes:', report.errors.length);
        return new Response(null, { status: 204 });
    } catch (error) {
        console.error('Falló la sincronización programada de tareas:', error.status || 500);
        return new Response(null, { status: 500 });
    }
}
export const config = { schedule: '7,22,37,52 * * * *' };
