'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const V = require(path.join(__dirname, '..', 'js', 'video-player.js'));
const JSD = 'https://cdn.jsdelivr.net/gh/KevinAndres1999/charlotte-videos@main/videos/1781814449906_limpieza.mp4';
const RAW = 'https://raw.githubusercontent.com/KevinAndres1999/charlotte-videos/main/videos/1781814449906_limpieza.mp4';

test('los videos de más de 20 MB usan primero raw.githubusercontent y conservan jsDelivr de respaldo', () => {
    assert.deepEqual(V.urlsDeReproduccion(JSD, 30531374), [RAW, JSD]);
    assert.deepEqual(V.urlsDeReproduccion(JSD, 19182618), [JSD, RAW]);
    assert.deepEqual(V.urlsDeReproduccion(JSD), [JSD, RAW]);
    assert.deepEqual(V.urlsDeReproduccion('https://ejemplo.com/clase.mp4', 99999999), ['https://ejemplo.com/clase.mp4']);
    assert.deepEqual(V.urlsDeReproduccion('   '), []);
});

test('reconoce YouTube, Vimeo, Drive, archivos y enlaces desconocidos', () => {
    assert.equal(V.analizar('https://www.youtube.com/watch?v=4Ua6EydwHj8&t=10s').embed, 'https://www.youtube.com/embed/4Ua6EydwHj8?rel=0');
    assert.equal(V.analizar('https://youtu.be/4Ua6EydwHj8').tipo, 'iframe');
    assert.equal(V.analizar('https://www.youtube.com/shorts/4Ua6EydwHj8').tipo, 'iframe');
    assert.equal(V.analizar('https://www.youtube.com/playlist?list=PL1').tipo, 'enlace');
    assert.equal(V.analizar('https://vimeo.com/123456789').embed, 'https://player.vimeo.com/video/123456789');
    assert.equal(V.analizar('https://drive.google.com/file/d/1AbC-dEf_9/view?usp=sharing').embed, 'https://drive.google.com/file/d/1AbC-dEf_9/preview');
    assert.equal(V.analizar(JSD, 1).tipo, 'archivo');
    assert.equal(V.analizar('https://sitio.com/a/video.webm?x=1').tipo, 'archivo');
    assert.equal(V.analizar('https://sitio.com/pagina').tipo, 'enlace');
    assert.equal(V.analizar('youtube.com/watch?v=4Ua6EydwHj8').tipo, 'iframe');
    assert.equal(V.analizar('').tipo, 'vacio');
});

test('siempre muestra el enlace debajo del video, con botones, y escapa el contenido', () => {
    const archivo = V.construirHtml(JSD, { id: 'a1', tamano: 30531374 });
    assert.match(archivo, /<video id="videoPlayer-a1"/);
    assert.match(archivo, /Enlace del video/);
    // el enlace visible es el que sí funciona para videos grandes (jsDelivr devolvería 403)
    assert.match(archivo, new RegExp(`<a data-enlace-texto href="${RAW.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*target="_blank"`));
    assert.doesNotMatch(archivo, /cdn\.jsdelivr\.net/);
    assert.match(archivo, /Abrir en una pestaña nueva/);
    assert.match(archivo, /data-copiar-enlace/);
    assert.ok(archivo.indexOf('<video') < archivo.indexOf('Enlace del video'));

    const youtube = V.construirHtml('https://youtu.be/4Ua6EydwHj8', { id: 'y1' });
    assert.match(youtube, /<iframe src="https:\/\/www\.youtube\.com\/embed\/4Ua6EydwHj8/);
    assert.match(youtube, /Enlace del video/);

    const externo = V.construirHtml('https://sitio.com/pagina', { id: 'e1' });
    assert.doesNotMatch(externo, /<video|<iframe/);
    assert.match(externo, /Abrir en una pestaña nueva/);

    const malicioso = V.construirHtml('https://x.com/"><script>alert(1)</script>.mp4', { id: 'm1' });
    assert.doesNotMatch(malicioso, /<script>/);

    assert.match(V.construirHtml('', { id: 'v1' }), /no tiene un enlace configurado/);
    assert.doesNotMatch(V.construirHtml('', { id: 'v1' }), /Enlace del video/);
});

function crearContenedor(id) {
    const video = {
        eventos: {}, src: '', cargas: 0, currentTime: 0, error: { code: 4 },
        addEventListener(tipo, fn) { (this.eventos[tipo] = this.eventos[tipo] || []).push(fn); },
        removeEventListener() {},
        load() { this.cargas++; },
        emitir(tipo) { (this.eventos[tipo] || []).forEach(fn => fn()); }
    };
    const aviso = { style: { display: 'none' } };
    return {
        video, aviso,
        querySelector(selector) {
            if (selector === `#videoPlayer-${id}`) return video;
            if (selector === `#videoAviso-${id}`) return aviso;
            return null;
        }
    };
}

test('si falla la primera fuente prueba la siguiente y, si fallan todas, muestra el aviso', () => {
    const c = crearContenedor('x');
    const errores = [];
    const video = V.activar(c, JSD, { id: 'x', tamano: 1000, alError: (e, fuente) => errores.push(fuente) });
    assert.equal(video, c.video);
    assert.equal(c.video.src, JSD);

    c.video.emitir('error');
    assert.equal(c.video.src, RAW);
    assert.equal(c.aviso.style.display, 'none');

    c.video.emitir('error');
    assert.equal(c.aviso.style.display, 'block');
    assert.equal(errores.length, 2);

    c.video.emitir('loadedmetadata');
    assert.equal(c.aviso.style.display, 'none');
});

test('los videos grandes empiezan por raw y no se reproducen dos veces', () => {
    const c = crearContenedor('g');
    V.activar(c, JSD, { id: 'g', tamano: 30531374 });
    assert.equal(c.video.src, RAW);
    assert.equal(c.video.cargas, 1);
});

test('los enlaces incrustados no crean un video de archivo', () => {
    assert.equal(V.activar(crearContenedor('i'), 'https://youtu.be/4Ua6EydwHj8', { id: 'i' }), null);
    assert.equal(V.activar(null, JSD, { id: 'i' }), null);
});
