'use strict';

const PIXEL_ID = '1162111246720745';
const INTERNAL_PAGES = new Set([
    'admin.html',
    'analisis-plataforma.html',
    'docente.html',
    'docentes.html',
    'estudiante.html',
    'firebase-test.html',
    'responder-cuestionario.html',
    'responder-evaluacion.html',
    'test_parse.html',
    'videoconferencia.html'
]);

const snippet = `<!-- Meta Pixel Code -->
<script>
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${PIXEL_ID}');
fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
src="https://www.facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1"
/></noscript>
<!-- End Meta Pixel Code -->`;

function isPublicRootPage(relativePath) {
    const normalized = String(relativePath || '').replace(/\\/g, '/');
    if (!normalized.endsWith('.html') || normalized.includes('/')) return false;
    return !INTERNAL_PAGES.has(normalized) && !normalized.startsWith('google');
}

function injectMetaPixel(relativePath, html) {
    if (!isPublicRootPage(relativePath) || html.includes(`fbq('init', '${PIXEL_ID}')`)) return html;
    return html.replace(/<\/head>/i, `${snippet}\n</head>`);
}

module.exports = { PIXEL_ID, injectMetaPixel, isPublicRootPage };
