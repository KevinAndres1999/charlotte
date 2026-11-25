// ============================================
// MÓDULO DE VIDEOCONFERENCIA (panel de administración)
// Monta el gestor de salas compartido (js/video/gestion-salas.js).
// Las salas viven en Firestore; no hay servidor de videollamadas que mantener.
// ============================================

let gestion = null;

function montar() {
  const contenedor = document.getElementById('roomsContainer');
  if (!contenedor || !window.VideoGestion || !window.db) return;
  if (gestion) gestion.destruir();
  gestion = window.VideoGestion.montar(contenedor, { db: window.db, firebase: window.firebase, auth: window.auth });
}

export async function init() {
  // Compatibilidad con llamadas existentes desde admin.html
  window.videoRooms = {
    loadRooms: () => (gestion ? gestion.recargar() : montar()),
    showCreateModal: () => {
      if (!gestion) montar();
      if (gestion) gestion.nueva();
    }
  };

  const seccion = document.getElementById('videoconferencia');
  if (!seccion) return;

  const alActivar = () => {
    if (!seccion.classList.contains('active')) return;
    if (gestion) gestion.recargar(); else montar();
  };
  new MutationObserver(alActivar).observe(seccion, { attributes: true, attributeFilter: ['class'] });
  alActivar();
}

export default { init };
