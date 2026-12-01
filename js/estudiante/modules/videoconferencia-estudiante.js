// ============================================
// MÓDULO DE VIDEOCONFERENCIA PARA ESTUDIANTES
// Lista las clases en vivo de su programa, sede y horario (Firestore) y abre la sala.
// ============================================

import { collection, query, where, getDocs, Timestamp } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';

let db = null;
let auth = null;
let autoRefreshInterval = null;
let cargando = false;

export default { init };

export async function init(database, authentication) {
  db = database || window.db;
  auth = authentication || window.auth;
  window.studentVideoRooms = { loadRooms, joinRoom };

  const videoSection = document.getElementById('videoconferencia');
  if (!videoSection) return;

  const observer = new MutationObserver(() => {
    if (videoSection.classList.contains('active')) {
      loadRooms();
      startAutoRefresh();
    } else {
      stopAutoRefresh();
    }
  });
  observer.observe(videoSection, { attributes: true, attributeFilter: ['class'] });

  if (videoSection.classList.contains('active')) {
    loadRooms();
    startAutoRefresh();
  }
}

function startAutoRefresh() {
  stopAutoRefresh();
  autoRefreshInterval = setInterval(() => {
    if (!document.hidden) loadRooms(true);
  }, 30000);
}

function stopAutoRefresh() {
  if (autoRefreshInterval) {
    clearInterval(autoRefreshInterval);
    autoRefreshInterval = null;
  }
}

function perfilActual() {
  try {
    return JSON.parse(sessionStorage.getItem('currentUser') || 'null');
  } catch (e) {
    return null;
  }
}

async function loadRooms(silent = false) {
  const container = document.getElementById('studentRoomsContainer');
  if (!container || cargando) return;

  const perfil = perfilActual();
  if (!perfil) {
    container.innerHTML = estado('fa-lock', 'Inicia sesión de nuevo', 'No encontramos tu sesión. Cierra sesión y vuelve a entrar.');
    return;
  }

  cargando = true;
  if (!silent) container.innerHTML = estado('fa-spinner fa-spin', 'Cargando clases...', '');

  try {
    const instantanea = await getDocs(query(collection(db, 'videoRooms'), where('active', '==', true)));
    const uid = auth && auth.currentUser ? auth.currentUser.uid : null;
    const salas = [];
    instantanea.forEach(doc => {
      const sala = { id: doc.id, ...doc.data() };
      if (window.VideoUtils.puedeVerSala(sala, perfil, false) && !window.VideoUtils.esExpulsado(sala, uid)) salas.push(sala);
    });

    const desde = Timestamp.fromMillis(Date.now() - window.VideoUtils.VIGENCIA_PRESENCIA_MS);
    const conteos = {};
    await Promise.all(salas.map(async sala => {
      try {
        const presentes = await getDocs(query(collection(db, 'videoRooms', sala.id, 'participants'), where('lastSeen', '>=', desde)));
        conteos[sala.id] = presentes.size;
      } catch (e) {
        conteos[sala.id] = 0;
      }
    }));

    displayRooms(window.VideoUtils.ordenarSalas(salas, conteos), conteos);
  } catch (err) {
    console.error('❌ Error cargando clases en vivo:', err);
    if (!silent) container.innerHTML = estado('fa-circle-exclamation', 'No se pudieron cargar las clases', 'Revisa tu conexión e inténtalo de nuevo.');
  } finally {
    cargando = false;
  }
}

function estado(icono, titulo, texto) {
  return `<div class="vce-estado"><i class="fas ${icono}"></i><h4>${titulo}</h4>${texto ? `<p>${texto}</p>` : ''}</div>`;
}

function displayRooms(rooms, conteos) {
  const container = document.getElementById('studentRoomsContainer');
  if (!container) return;
  const esc = window.VideoUtils.escapeHtml;

  if (rooms.length === 0) {
    container.innerHTML = estado('fa-video-slash', 'No hay clases en vivo ahora',
      'Cuando tu docente cree una sala para tu programa, sede y horario aparecerá aquí. Se actualiza sola cada 30 segundos.');
    return;
  }

  container.innerHTML = `<div class="vce-grid">${rooms.map(room => {
    const enSala = conteos[room.id] || 0;
    const lleno = enSala >= (room.maxParticipants || 30);
    const info = window.VideoUtils.estadoSala(room, enSala);
    return `
      <article class="vce-card${info.codigo === 'vivo' ? ' vce-vivo' : ''}">
        <div class="vce-top">
          <span class="vce-estado-etiqueta" style="--estado:${info.color}"><i class="fas fa-circle"></i> ${esc(info.etiqueta)}</span>
          <span class="vce-cuenta${lleno ? ' vce-lleno' : ''}"><i class="fas fa-users"></i> ${enSala}/${room.maxParticipants || 30}</span>
        </div>
        <h4>${esc(room.name)}</h4>
        <p>${esc(room.description) || 'Sin descripción'}</p>
        ${room.createdByName ? `<p class="vce-docente"><i class="fas fa-chalkboard-user"></i> ${esc(room.createdByName)}</p>` : ''}
        <button type="button" class="vce-entrar" ${lleno ? 'disabled' : ''} onclick="window.studentVideoRooms.joinRoom('${esc(room.id)}')">
          <i class="fas ${lleno ? 'fa-ban' : 'fa-door-open'}"></i> ${lleno ? 'Sala llena' : info.codigo === 'vivo' ? 'Unirme a la clase' : 'Entrar a la sala'}
        </button>
      </article>`;
  }).join('')}</div>`;
}

function joinRoom(roomId) {
  const roomUrl = `${window.location.origin}/videoconferencia.html?room=${encodeURIComponent(roomId)}`;
  const isMobile = /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  if (isMobile) {
    window.location.href = roomUrl;
  } else {
    window.open(roomUrl, '_blank', 'width=1200,height=800');
  }
}
