const fs = require('fs');
const path = require('path');
const { injectMetaPixel } = require('./meta-pixel.js');

const root = path.resolve(__dirname, '..');
const destination = path.join(root, 'dist');
const marker = path.join(destination, '.charlotte-static-build');
const publicDirectories = [
    'components', 'css', 'js', 'img', 'fotos', 'galeria graduados',
    'Trabajos belleza', 'Trabajos panadería', 'videos', 'cuestionarios y evaluaciones'
];
const publicExtensions = new Set([
    '.html', '.css', '.js', '.mjs', '.png', '.jpg', '.jpeg', '.gif', '.webp',
    '.avif', '.svg', '.ico', '.mp4', '.webm', '.mp3', '.ogg', '.wav',
    '.pdf', '.docx', '.woff', '.woff2', '.ttf', '.eot', '.xml', '.txt'
]);
const rootScripts = new Set(['script.js', 'load-components.js', 'pwa.js', 'sw.js', 'public-site.js', 'programa.js', 'galeria.js', 'galeria-data.js']);
const files = new Map();

function collect(relativeDirectory) {
    const directory = path.join(root, relativeDirectory);
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
        const relative = path.join(relativeDirectory, entry.name);
        if (entry.isDirectory()) collect(relative);
        else if (entry.isFile() && publicExtensions.has(path.extname(entry.name).toLowerCase())) {
            files.set(relative, path.join(root, relative));
        }
    }
}

for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile() || entry.isSymbolicLink()) continue;
    const extension = path.extname(entry.name).toLowerCase();
    if (entry.name === 'manifest.json' || (publicExtensions.has(extension) &&
        (extension !== '.js' && extension !== '.mjs' && extension !== '.txt' || rootScripts.has(entry.name) || entry.name === 'robots.txt'))) {
        files.set(entry.name, path.join(root, entry.name));
    }
}
publicDirectories.forEach(collect);

if (fs.existsSync(destination) && !fs.existsSync(marker)) {
    throw new Error('La carpeta dist ya existe y no pertenece al generador. No se modificarán sus archivos.');
}

function verifyExisting(relativeDirectory) {
    const directory = path.join(destination, relativeDirectory);
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const relative = path.join(relativeDirectory, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Enlace no permitido en dist: ${relative}`);
        if (entry.isDirectory()) verifyExisting(relative);
        else if (relative !== '.charlotte-static-build' && !files.has(relative)) {
            throw new Error(`Archivo no autorizado en dist: ${relative}. Retíralo manualmente antes de publicar.`);
        }
    }
}

verifyExisting('');
fs.mkdirSync(destination, { recursive: true });
fs.writeFileSync(marker, 'Generated static site\n');
for (const [relative, source] of files) {
    const target = path.join(destination, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (path.extname(relative).toLowerCase() === '.html') {
        fs.writeFileSync(target, injectMetaPixel(relative, fs.readFileSync(source, 'utf8')));
    } else {
        fs.copyFileSync(source, target);
    }
}
console.log(`Sitio público preparado: ${files.size} archivos.`);