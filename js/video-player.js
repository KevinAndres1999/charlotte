/**
 * Utilidades compartidas para reproducir los videos de la plataforma
 * (portal del estudiante y vista previa del administrador).
 *
 * Los videos subidos desde el admin viven en un repositorio de GitHub y se
 * publicaban solo con jsDelivr, que rechaza (403) los archivos de más de 20 MB.
 * raw.githubusercontent.com sirve el mismo archivo sin ese límite, así que se usa
 * como alternativa automática.
 */
(function (global) {
    'use strict';

    var LIMITE_JSDELIVR = 20 * 1024 * 1024;
    var RE_JSDELIVR = /^https?:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^@/]+)@([^/]+)\/(.+)$/i;
    var RE_ARCHIVO = /\.(mp4|webm|ogg|ogv|mov|m4v)(\?|#|$)/i;

    function esc(valor) {
        return String(valor == null ? '' : valor).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function normalizarUrl(url) {
        var limpia = String(url || '').trim();
        if (!limpia) return '';
        if (/^\/\//.test(limpia)) return 'https:' + limpia;
        if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(limpia) && !/^[a-z][a-z0-9+.-]*:/i.test(limpia)) return 'https://' + limpia;
        return limpia;
    }

    function aRawGithub(url) {
        var m = RE_JSDELIVR.exec(url);
        return m ? 'https://raw.githubusercontent.com/' + m[1] + '/' + m[2] + '/' + m[3] + '/' + m[4] : null;
    }

    /** Lista ordenada de URLs a intentar para un video de archivo. */
    function urlsDeReproduccion(url, tamano) {
        var base = normalizarUrl(url);
        var raw = aRawGithub(base);
        if (!raw) return base ? [base] : [];
        var grande = Number(tamano) >= LIMITE_JSDELIVR;
        return grande ? [raw, base] : [base, raw];
    }

    function idYoutube(url) {
        var m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i.exec(url);
        return m ? m[1] : null;
    }

    function idVimeo(url) {
        var m = /vimeo\.com\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d+)/i.exec(url);
        return m ? m[1] : null;
    }

    function idDrive(url) {
        var m = /drive\.google\.com\/file\/d\/([\w-]+)/i.exec(url) || /drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([\w-]+)/i.exec(url);
        return m ? m[1] : null;
    }

    /** Clasifica el enlace y devuelve cómo reproducirlo. */
    function analizar(url, tamano) {
        var base = normalizarUrl(url);
        if (!base) return { tipo: 'vacio', enlace: '' };

        var yt = idYoutube(base);
        if (yt) return { tipo: 'iframe', enlace: base, embed: 'https://www.youtube.com/embed/' + yt + '?rel=0' };
        if (/youtube\.com|youtu\.be/i.test(base)) return { tipo: 'enlace', enlace: base };

        var vimeo = idVimeo(base);
        if (vimeo) return { tipo: 'iframe', enlace: base, embed: 'https://player.vimeo.com/video/' + vimeo };

        var drive = idDrive(base);
        if (drive) return { tipo: 'iframe', enlace: base, embed: 'https://drive.google.com/file/d/' + drive + '/preview' };

        if (RE_JSDELIVR.test(base) || RE_ARCHIVO.test(base) || /\/videos\//i.test(base)) {
            return { tipo: 'archivo', enlace: base, fuentes: urlsDeReproduccion(base, tamano) };
        }
        return { tipo: 'enlace', enlace: base };
    }

    var ESTILO_MARCO = 'position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden;';

    /** HTML del reproductor + bloque con el enlace siempre visible debajo. */
    function construirHtml(url, opciones) {
        opciones = opciones || {};
        var id = esc(opciones.id || 'v' + Date.now());
        var info = analizar(url, opciones.tamano);
        var reproductor = '';

        if (info.tipo === 'archivo') {
            reproductor = '<div style="' + ESTILO_MARCO + '"><video id="videoPlayer-' + id + '" controls playsinline preload="metadata" ' +
                'style="position:absolute;inset:0;width:100%;height:100%;background:#000;"></video></div>' +
                '<div id="videoAviso-' + id + '" role="alert" style="display:none;margin-top:0.75rem;padding:0.75rem 1rem;border-radius:8px;background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;font-size:0.9rem;">' +
                '<i class="fas fa-triangle-exclamation"></i> No se pudo reproducir aquí. Usa el enlace de abajo para abrirlo en otra pestaña.</div>';
        } else if (info.tipo === 'iframe') {
            reproductor = '<div style="' + ESTILO_MARCO + '"><iframe src="' + esc(info.embed) + '" title="' + esc(opciones.titulo || 'Video') + '" ' +
                'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin" ' +
                'style="position:absolute;inset:0;width:100%;height:100%;border:0;"></iframe></div>';
        } else if (info.tipo === 'vacio') {
            reproductor = '<div style="padding:1rem;border-radius:8px;background:#fef2f2;color:#991b1b;"><i class="fas fa-circle-exclamation"></i> Este video no tiene un enlace configurado.</div>';
        }

        var enlace = '';
        var destino = info.tipo === 'archivo' ? info.fuentes[0] : info.enlace;
        if (destino) {
            var href = esc(destino);
            enlace = '<div class="video-enlace" style="margin-top:0.9rem;padding:0.85rem 1rem;border:1px solid #bfdbfe;border-radius:10px;background:#eff6ff;">' +
                '<div style="font-size:0.78rem;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1e3a8a;margin-bottom:0.35rem;"><i class="fas fa-link"></i> Enlace del video</div>' +
                '<a data-enlace-texto href="' + href + '" target="_blank" rel="noopener noreferrer" style="display:block;color:#1d4ed8;font-weight:600;font-size:0.9rem;word-break:break-all;text-decoration:underline;">' + href + '</a>' +
                '<div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.7rem;">' +
                '<a href="' + href + '" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:0.4rem;padding:0.5rem 0.9rem;border-radius:8px;background:#1d4ed8;color:#fff;font-size:0.85rem;font-weight:600;text-decoration:none;"><i class="fas fa-up-right-from-square"></i> Abrir en una pestaña nueva</a>' +
                '<button type="button" data-copiar-enlace="' + href + '" style="display:inline-flex;align-items:center;gap:0.4rem;padding:0.5rem 0.9rem;border-radius:8px;border:1px solid #93c5fd;background:#fff;color:#1d4ed8;font-size:0.85rem;font-weight:600;cursor:pointer;"><i class="far fa-copy"></i> <span>Copiar enlace</span></button>' +
                '</div></div>';
        }

        return reproductor + enlace;
    }

    /** Apunta el bloque del enlace a la fuente que realmente reproduce. */
    function actualizarEnlace(contenedor, url) {
        var bloque = contenedor.querySelector('.video-enlace');
        if (!bloque || !url) return;
        bloque.querySelectorAll('a').forEach(function (a) {
            a.setAttribute('href', url);
            if (a.hasAttribute('data-enlace-texto')) a.textContent = url;
        });
        var copiar = bloque.querySelector('[data-copiar-enlace]');
        if (copiar) copiar.setAttribute('data-copiar-enlace', url);
    }

    /**
     * Conecta el video de archivo (si lo hay) con su cadena de URLs y el botón de copiar.
     * Devuelve el elemento <video> o null.
     */
    function activar(contenedor, url, opciones) {
        if (!contenedor) return null;
        opciones = opciones || {};
        var id = String(opciones.id || '');
        var info = analizar(url, opciones.tamano);

        var copiar = contenedor.querySelector('[data-copiar-enlace]');
        if (copiar) {
            copiar.addEventListener('click', function () {
                var texto = copiar.getAttribute('data-copiar-enlace');
                var etiqueta = copiar.querySelector('span');
                var listo = function () { if (etiqueta) { etiqueta.textContent = 'Enlace copiado'; setTimeout(function () { etiqueta.textContent = 'Copiar enlace'; }, 2000); } };
                if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
                    global.navigator.clipboard.writeText(texto).then(listo, function () { global.prompt('Copia el enlace:', texto); });
                } else {
                    global.prompt('Copia el enlace:', texto);
                }
            });
        }

        if (info.tipo !== 'archivo') return null;
        var video = contenedor.querySelector('#videoPlayer-' + (global.CSS && global.CSS.escape ? global.CSS.escape(id) : id));
        if (!video) return null;
        var aviso = contenedor.querySelector('#videoAviso-' + (global.CSS && global.CSS.escape ? global.CSS.escape(id) : id));

        var intento = 0;
        var posicion = 0;
        var probar = function () {
            video.src = info.fuentes[intento];
            video.load();
            if (posicion > 0) {
                video.addEventListener('loadedmetadata', function restaurar() {
                    video.removeEventListener('loadedmetadata', restaurar);
                    try { video.currentTime = posicion; } catch (e) { /* sin metadatos aún */ }
                });
            }
        };
        video.addEventListener('timeupdate', function () { posicion = video.currentTime || 0; });
        video.addEventListener('error', function () {
            if (intento < info.fuentes.length - 1) {
                intento++;
                probar();
            } else if (aviso) {
                aviso.style.display = 'block';
            }
            if (typeof opciones.alError === 'function') opciones.alError(video.error, info.fuentes[intento]);
        });
        video.addEventListener('loadedmetadata', function () {
            if (aviso) aviso.style.display = 'none';
            actualizarEnlace(contenedor, info.fuentes[intento]);
        });

        probar();
        return video;
    }

    var api = {
        urlsDeReproduccion: urlsDeReproduccion,
        analizar: analizar,
        construirHtml: construirHtml,
        activar: activar,
        normalizarUrl: normalizarUrl,
        aRawGithub: aRawGithub,
        LIMITE_JSDELIVR: LIMITE_JSDELIVR
    };

    if (typeof module === 'object' && module.exports) module.exports = api;
    global.CharlotteVideo = api;
})(typeof window !== 'undefined' ? window : globalThis);
