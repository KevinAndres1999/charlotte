(function () {
    'use strict';

    const endpoint = '/.netlify/functions/drive-oauth';

    async function request(options = {}) {
        const user = window.auth?.currentUser;
        if (!user) throw new Error('Inicia sesión como administrador para conectar Drive.');
        const token = await user.getIdToken();
        const result = await fetch(endpoint, {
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

    function init() {
        const status = document.getElementById('driveConexionEstado');
        const connect = document.getElementById('driveConectar');
        const check = document.getElementById('driveComprobar');
        if (!status || !connect || !check) return;

        async function run(action) {
            connect.disabled = true;
            check.disabled = true;
            status.textContent = 'Comprobando conexión...';
            try {
                await action();
            } catch (error) {
                console.error('Error de conexión de Drive:', error);
                status.textContent = error.message;
            } finally {
                connect.disabled = false;
                check.disabled = false;
            }
        }

        check.addEventListener('click', () => run(async () => {
            const data = await request();
            if (!data.configured) {
                status.textContent = `Falta configurar en Netlify: ${data.missing.join(', ')}.`;
            } else if (data.connected) {
                status.textContent = `Drive conectado: ${data.email}. La autorización queda guardada en el servidor.`;
                connect.textContent = 'Renovar autorización de Drive';
            } else {
                status.textContent = 'Configuración lista. Pulsa Conectar Google Drive y autoriza la cuenta propietaria.';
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
