(function () {
    'use strict';
    const MAX_BYTES = 25 * 1024 * 1024;
    const request = (action, data = {}) => window.CharlotteArchivos.request('/.netlify/functions/drive-tareas', {
        method: 'POST', body: JSON.stringify({ action, ...data })
    });
    async function upload(file, context, onProgress) {
        if (!file || !file.size || file.size > MAX_BYTES) throw new Error('Selecciona un archivo de hasta 25 MB.');
        let id;
        try {
            onProgress('Preparando archivo privado...');
            const prepared = await request('start', { ...context, nombreArchivo: file.name,
                bytes: file.size, mimeType: file.type || 'application/octet-stream' });
            id = prepared.id;
            await window.CharlotteArchivos.sendFile(prepared.uploadUrl, file, onProgress);
            onProgress('Verificando archivo...');
            return await request('finish', { id });
        } catch (error) {
            if (id) {
                try { await request('discard', { id }); }
                catch (cleanupError) {
                    console.error('No se pudo retirar el adjunto pendiente:', cleanupError);
                    throw new Error(`${error.message} No se pudo limpiar el archivo pendiente; informa a administración.`);
                }
            }
            throw error;
        }
    }
    async function resolveFile(context) {
        const file = await request('file', context);
        const match = /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,200})\/view$/.exec(file.url);
        if (!match) throw new Error('La dirección del archivo no es válida.');
        return { ...file, fileId: match[1] };
    }
    async function open(context) {
        const tab = window.open('about:blank', '_blank');
        if (tab) tab.opener = null;
        try {
            const file = await resolveFile(context);
            if (!tab) throw new Error('El navegador bloqueó la pestaña. Abre el adjunto desde el visor o permite las ventanas emergentes.');
            tab.location.replace(file.url);
        } catch (error) {
            if (tab) tab.close();
            console.error('No se pudo abrir el archivo:', error);
            alert(error.message);
        }
    }
    async function render(element, context) {
        if (!element) return;
        element.textContent = 'Preparando archivo privado...';
        try {
            const file = await resolveFile(context);
            const link = document.createElement('a');
            link.href = file.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.className = 'btn-primary';
            link.textContent = `Abrir en Drive: ${file.nombreArchivo}`;
            const note = document.createElement('p');
            note.textContent = 'Si el visor no aparece, abre el archivo en otra pestaña e inicia sesión en Google con la cuenta autorizada.';
            const frame = document.createElement('iframe');
            frame.src = `https://drive.google.com/file/d/${file.fileId}/preview`;
            frame.title = file.nombreArchivo;
            frame.loading = 'lazy';
            frame.style.cssText = 'width:100%;height:65vh;border:0;margin-top:12px;';
            frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-popups-to-escape-sandbox');
            element.replaceChildren(link, note, frame);
        } catch (error) {
            console.error('No se pudo abrir el archivo de la tarea:', error);
            element.textContent = `No se pudo abrir el adjunto: ${error.message}`;
        }
    }
    window.CharlotteTareas = {
        upload, render, open,
        discard: id => request('discard', { id }),
        confirm: id => request('commit', { id }),
        sync: () => request('sync'),
        status: () => request('status')
    };
    function init() {
        const button = document.getElementById('tareasSincronizar');
        const status = document.getElementById('tareasSincronizacionEstado');
        if (!button || !status) return;
        button.addEventListener('click', async () => {
            button.disabled = true;
            status.textContent = 'Sincronizando archivos de tareas...';
            try {
                const report = await request('sync');
                status.textContent = report.busy ? 'Ya hay una revisión en curso.' :
                    `Se revisaron ${report.processed} archivos.${report.pending ? ' Quedan permisos pendientes.' : ''}${report.errors?.length ? ' Errores: ' + report.errors.map(item => item.error).join(' ') : ''}`;
            } catch (error) {
                console.error('Error sincronizando tareas:', error);
                status.textContent = error.message;
            } finally { button.disabled = false; }
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
