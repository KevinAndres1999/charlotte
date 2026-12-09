import { createService } from '../lib/drive-materiales.mjs';

export default async function () {
    const service = createService();
    try {
        await service.init();
        const report = await service.sync();
        if (report.errors?.length) console.error('Drive: materiales con permisos pendientes:', report.errors.length);
        return new Response(null, { status: 204 });
    } catch (error) {
        console.error('Falló la sincronización programada de Drive:', error.status || 500);
        return new Response(null, { status: 500 });
    }
}

export const config = { schedule: '*/15 * * * *' };
