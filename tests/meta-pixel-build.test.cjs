'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { PIXEL_ID, injectMetaPixel, isPublicRootPage } = require('../scripts/meta-pixel.js');

test('identifica páginas públicas y excluye paneles privados y componentes', () => {
    assert.equal(isPublicRootPage('index.html'), true);
    assert.equal(isPublicRootPage('panaderia.html'), true);
    assert.equal(isPublicRootPage('login.html'), true);
    assert.equal(isPublicRootPage('admin.html'), false);
    assert.equal(isPublicRootPage('estudiante.html'), false);
    assert.equal(isPublicRootPage('components/header.html'), false);
    assert.equal(isPublicRootPage('google-verification.html'), false);
});

test('inyecta una sola vez el Pixel de Meta con respaldo noscript', () => {
    const html = '<!doctype html><html><head><title>Prueba</title></head><body></body></html>';
    const once = injectMetaPixel('index.html', html);
    const twice = injectMetaPixel('index.html', once);

    assert.equal((twice.match(/fbq\('init'/g) || []).length, 1);
    assert.equal((twice.match(/fbq\('track', 'PageView'\)/g) || []).length, 1);
    assert.ok(twice.includes(`tr?id=${PIXEL_ID}&ev=PageView&noscript=1`));
    assert.ok(twice.indexOf(snippetMarker()) < twice.indexOf('</head>'));
});

test('no altera páginas privadas ni archivos ya publicados sin head', () => {
    const privatePage = '<html><head></head><body>Privado</body></html>';
    assert.equal(injectMetaPixel('admin.html', privatePage), privatePage);
    assert.equal(injectMetaPixel('index.html', '<html><body>Sin head</body></html>'), '<html><body>Sin head</body></html>');
});

test('el build público contiene el Pixel y el panel administrativo no', () => {
    const dist = path.join(__dirname, '..', 'dist');
    const publicPage = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    const adminPage = fs.readFileSync(path.join(dist, 'admin.html'), 'utf8');

    assert.ok(publicPage.includes(`fbq('init', '${PIXEL_ID}')`));
    assert.ok(!adminPage.includes(`fbq('init', '${PIXEL_ID}')`));
});

function snippetMarker() {
    return '<!-- Meta Pixel Code -->';
}
