(function () {
    'use strict';

    const endpoint = '/.netlify/functions/drive-oauth';

    async function request(options = {}, url = endpoint) {
        const user = window.auth?.currentUser;
        if (!user) throw new Error('Inicia sesión como administrador para conectar Drive.');
        const token = await user.getIdToken();
        const result = await fetch(url, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });
        if (!(result.headers.get('content-type') || '').includes('application/json')) {
            throw new Error('La función de conexión de Drive no está disponible. Debe desplegarse en Netlify.');
        }
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || 'No se pudo completar la conexión con Drive.');
        return data;
    }

    function materialRequest(action, data = {}) {
        return request({ method: 'POST', body: JSON.stringify({ action, ...data }) }, '/.netlify/functions/drive-materiales');
    }

    function sendFile(url, file, onProgress) {
        if (new URL(url).origin !== 'https://www.googleapis.com') throw new Error('Dirección de carga de Drive inválida.');
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', url);
            xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
            xhr.upload.onprogress = event => {
                if (event.lengthComputable) onProgress(`Subiendo a Drive: ${Math.round(event.loaded / event.total * 100)}%`);
            };
            xhr.onload = () => xhr.status >= 200 && xhr.status < 300
                ? resolve() : reject(new Error(`Drive no pudo recibir el archivo (HTTP ${xhr.status}).`));
            xhr.onerror = () => reject(new Error('Se interrumpió la carga a Drive. Revisa tu conexión e inténtalo nuevamente.'));
            xhr.onabort = () => reject(new Error('La carga a Drive fue cancelada.'));
            xhr.send(file);
        });
    }

    async function upload(file, material, onProgress) {
        let id;
        try {
            onProgress('Preparando archivo restringido en Drive...');
            const prepared = await materialRequest('start', {
                material, nombreArchivo: file.name, bytes: file.size, mimeType: file.type || 'application/octet-stream'
            });
            id = prepared.id;
            await sendFile(prepared.uploadUrl, file, onProgress);
            onProgress('Publicando material...');
            await materialRequest('publish', { id });
        } catch (error) {
            if (id) {
                try {
                    await materialRequest('delete', { id });
                } catch (cleanupError) {
                    console.error('No se pudo limpiar la carga de Drive:', cleanupError);
                    throw new Error(`${error.message} No se pudo limpiar el archivo pendiente; el servidor reintentará su retirada.`);
                }
            }
            throw error;
        }
        try {
            onProgress('Sincronizando permisos de estudiantes...');
            const report = await materialRequest('sync');
            return { id, report };
        } catch (error) {
            console.error('Material publicado; permisos pendientes:', error);
            return { id, syncError: error.message };
        }
    }

    window.CharlotteDrive = { upload, remove: id => materialRequest('delete', { id }) };

    function init() {
        const status = document.getElementById('driveConexionEstado');
        const connect = document.getElementById('driveConectar');
        const check = document.getElementById('driveComprobar');
        const sync = document.getElementById('driveSincronizar');
        if (!status || !connect || !check) return;

        async function run(action) {
            connect.disabled = true;
            check.disabled = true;
            if (sync) sync.disabled = true;
            status.textContent = 'Comprobando conexión...';
            try {
                await action();
            } catch (error) {
                console.error('Error de conexión de Drive:', error);
                status.textContent = error.message;
            } finally {
                connect.disabled = false;
                check.disabled = false;
                if (sync) sync.disabled = false;
            }
        }

        check.addEventListener('click', () => run(async () => {
            const data = await request();
            if (!data.configured) {
                status.textContent = `Falta configurar en Netlify: ${data.missing.join(', ')}.`;
            } else if (data.connected) {
                status.textContent = `Drive conectado: ${data.email}. La autorización queda guardada en el servidor.`;
                connect.textContent = 'Renovar autorización de Drive';
                const health = await request({}, '/.netlify/functions/drive-materiales');
                if (health.sync?.error || health.sync?.errors?.length) {
                    status.textContent += ` Atención: ${health.sync.error || health.sync.errors.map(item => item.error).join(' ')}`;
                } else if (health.sync?.at) {
                    status.textContent += ` Última revisión de permisos: ${new Date(health.sync.at).toLocaleString('es-EC')}.${health.sync.pending ? ' Quedan permisos pendientes.' : ''}`;
                }
            } else {
                status.textContent = 'Configuración lista. Pulsa Conectar Google Drive y autoriza la cuenta propietaria.';
            }
        }));

        if (sync) sync.addEventListener('click', () => run(async () => {
            const report = await materialRequest('sync');
            if (report.busy) {
                status.textContent = 'Ya hay una sincronización en curso. Se continuará automáticamente.';
            } else if (report.errors.length) {
                status.textContent = `Se revisaron ${report.processed} materiales. Permisos pendientes: ${report.errors.map(item => item.error).join(' ')}`;
            } else {
                status.textContent = `Se sincronizaron ${report.processed} materiales.${report.pending ? ' Quedan permisos pendientes; se continuará automáticamente.' : ''}`;
            }
        }));

        connect.addEventListener('click', () => run(async () => {
            const data = await request({ method: 'POST', body: JSON.stringify({ action: 'connect' }) });
            const target = new URL(data.authorizationUrl);
            if (target.origin !== 'https://accounts.google.com') throw new Error('La dirección de autorización de Google no es válida.');
            status.textContent = 'Abriendo autorización de Google...';
            window.location.assign(target.href);
        }));

        const url = new URL(window.location.href);
        if (url.searchParams.get('drive') === 'conectado') {
            status.textContent = 'Autorización guardada. Pulsa Comprobar conexión para verificar la cuenta conectada.';
            url.searchParams.delete('drive');
            window.history.replaceState(window.history.state, '', url.href);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
