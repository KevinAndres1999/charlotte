(function () {
    'use strict';
    async function request(url, options = {}) {
        const user = window.auth?.currentUser;
        if (!user) throw new Error('Inicia sesión para gestionar archivos en Drive.');
        const token = await user.getIdToken();
        const result = await fetch(url, { ...options, headers: {
            Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'
        } });
        if (!(result.headers.get('content-type') || '').includes('application/json')) {
            throw new Error('La función de Drive no está disponible. Debe desplegarse en Netlify.');
        }
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || 'No se pudo completar la operación de Drive.');
        return data;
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
    window.CharlotteArchivos = { request, sendFile };
})();
