// ============================================
// CLIENTE WEBRTC PARA VIDEOCONFERENCIAS
// ============================================

// Servidores ICE: se piden a una función de Netlify (incluye TURN). Si falla, se usa este respaldo
// con STUN de Google y el TURN público y gratuito de Open Relay.
const ICE_RESPALDO = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turns:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
  ]
};
let ICE_SERVERS = ICE_RESPALDO;
let ICE_ORIGIN = 'desconocido';

async function cargarServidoresIce() {
  try {
    const guardado = JSON.parse(sessionStorage.getItem('vcIce') || 'null');
    if (guardado && guardado.hasta > Date.now()) {
      ICE_SERVERS = { iceServers: guardado.iceServers };
      ICE_ORIGIN = guardado.origen || 'desconocido';
      return;
    }
    const token = await _authInfo.user.getIdToken();
    const respuesta = await fetch('/.netlify/functions/ice-servers', { headers: { Authorization: `Bearer ${token}` } });
    if (!respuesta.ok) throw new Error('HTTP ' + respuesta.status);
    const datos = await respuesta.json();
    if (!Array.isArray(datos.iceServers) || !datos.iceServers.length) throw new Error('respuesta vacía');
    ICE_SERVERS = { iceServers: datos.iceServers };
    ICE_ORIGIN = datos.origen || 'desconocido';
    sessionStorage.setItem('vcIce', JSON.stringify({ iceServers: datos.iceServers, origen: ICE_ORIGIN, hasta: Date.now() + ((datos.ttl || 600) * 500) }));
  } catch (err) {
    console.warn('No se pudieron pedir los servidores TURN; se usa el respaldo público:', err.message);
    ICE_SERVERS = ICE_RESPALDO;
  }
}

// Estado global
let socket = null;
let localStream = null;
let screenStream = null;
let currentRoomId = null;
let currentRoomData = null;
let currentUserName = null;
let currentUserId = null;
let peerConnections = new Map(); // socketId -> RTCPeerConnection
let participants = new Map(); // socketId -> { userName, isAdmin, isMuted }
let isAudioMuted = false;
let isVideoOff = false;
let isScreenSharing = false;
let currentPanel = null;
let currentLayout = 'grid';  // 'grid' | 'spotlight' | 'admin-only'
let pinnedVideoId = null;    // 'local' | socketId | null
let viewOptionsOpen = false;
let _saliendo = false;

// Race condition fix: esperar a que el stream local esté listo
let localStreamReady = false;
let _localStreamWaiters = [];

function waitForLocalStream() {
  if (localStreamReady) return Promise.resolve();
  return new Promise(resolve => _localStreamWaiters.push(resolve));
}

// Notificaciones: máximo 3 apiladas, con timers controlados
const _activeNotifications = [];

// Calidad de red: interval que corre cada 5s cuando hay peers
let _qualityInterval = null;

// Grabación
let mediaRecorder = null;
let _recordedChunks = [];
let isRecording = false;
let _recordingCanvas = null;
let _recordingAudioCtx = null;  // AudioContext para mezclar audio local + remoto

// Información del usuario (sesión de Firebase + perfil en Firestore)
let _authInfo = { user: null, uid: null, name: 'Usuario', email: null, role: null, isStaff: false, perfil: null };
let _db = null;

// Espera a que Firebase Auth restaure la sesión (hasta 8 s)
function esperarUsuarioFirebase() {
  return new Promise(resolve => {
    if (!window.firebase || !firebase.auth) return resolve(null);
    const actual = firebase.auth().currentUser;
    if (actual) return resolve(actual);
    const limite = setTimeout(() => resolve(null), 8000);
    const baja = firebase.auth().onAuthStateChanged(usuario => {
      clearTimeout(limite);
      baja();
      resolve(usuario);
    });
  });
}

function mostrarErrorPantalla(mensaje) {
  const caja = document.getElementById('errorContainer');
  if (caja) caja.innerHTML = `<div class="error-message"><i class="fas fa-circle-exclamation"></i> ${escapeHtml(mensaje)}</div>`;
  const lista = document.getElementById('roomsList');
  if (lista) lista.innerHTML = '';
}

// ============================================
// INICIALIZACIÓN
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
  const usuario = await esperarUsuarioFirebase();
  if (!usuario) {
    window.location.href = '/login.html';
    return;
  }

  _db = firebase.firestore();
  _authInfo.user = usuario;
  _authInfo.uid = usuario.uid;
  _authInfo.email = usuario.email || '';

  let perfilDoc;
  try {
    perfilDoc = await _db.collection('users').doc(usuario.uid).get();
  } catch (err) {
    console.error('No se pudo leer el perfil:', err);
    mostrarErrorPantalla('No se pudo cargar tu perfil. Revisa tu conexión e inténtalo de nuevo.');
    return;
  }
  if (!perfilDoc.exists) {
    mostrarErrorPantalla('Tu cuenta aún no está habilitada para las videoconferencias.');
    return;
  }

  const perfil = perfilDoc.data() || {};
  _authInfo.perfil = perfil;
  _authInfo.role = String(perfil.role || perfil.rol || 'student').toLowerCase();
  _authInfo.isStaff = VideoUtils.esPersonal(_authInfo.role);
  currentUserName = perfil.name || usuario.displayName || usuario.email || 'Usuario';
  currentUserId = usuario.email || usuario.uid;
  _authInfo.name = currentUserName;

  const salaUrl = new URLSearchParams(window.location.search).get('room');
  if (_authInfo.isStaff && !salaUrl) {
    document.getElementById('staffTabs').style.display = 'flex';
  }
  if (salaUrl) {
    await abrirLobby(salaUrl);
  } else {
    await loadRooms();
    iniciarActualizacionSalas();
  }
});

// Pestañas del personal: entrar a una clase o gestionar sus salas
let _gestionSalas = null;

function cambiarPestana(pestana) {
  document.querySelectorAll('#staffTabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === pestana));
  const gestion = document.getElementById('gestionSalas');
  const lista = document.getElementById('roomsList');
  const enGestion = pestana === 'gestion';
  gestion.style.display = enGestion ? 'block' : 'none';
  lista.style.display = enGestion ? 'none' : '';
  if (enGestion) {
    if (_gestionSalas) _gestionSalas.recargar();
    else _gestionSalas = VideoGestion.montar(gestion, { db: _db, firebase, auth: firebase.auth() });
  } else {
    loadRooms();
  }
}

// ============================================
// GESTIÓN DE SALAS
// ============================================

let _temporizadorSalas = null;

function iniciarActualizacionSalas() {
  clearInterval(_temporizadorSalas);
  _temporizadorSalas = setInterval(() => {
    if (document.getElementById('roomSelection').style.display !== 'none' && !document.hidden) loadRooms(true);
  }, 30000);
}

async function loadRooms(silencioso = false) {
  const roomsList = document.getElementById('roomsList');
  const errorContainer = document.getElementById('errorContainer');

  try {
    const instantanea = await _db.collection('videoRooms').where('active', '==', true).get();
    const salas = [];
    instantanea.forEach(doc => {
      const sala = { id: doc.id, ...doc.data() };
      if (VideoUtils.puedeVerSala(sala, _authInfo.perfil, _authInfo.isStaff) && !VideoUtils.esExpulsado(sala, _authInfo.uid)) salas.push(sala);
    });

    if (salas.length === 0) {
      errorContainer.innerHTML = '';
      roomsList.innerHTML = `
        <div class="empty-rooms">
          <i class="fas fa-video-slash"></i>
          <h3>No hay clases disponibles ahora</h3>
          <p>Cuando tu docente cree una sala para tu programa, aparecerá aquí.</p>
        </div>`;
      return;
    }

    const desde = firebase.firestore.Timestamp.fromMillis(Date.now() - VideoUtils.VIGENCIA_PRESENCIA_MS);
    const conteos = {};
    await Promise.all(salas.map(async sala => {
      try {
        const presentes = await _db.collection('videoRooms').doc(sala.id).collection('participants').where('lastSeen', '>=', desde).get();
        conteos[sala.id] = presentes.size;
      } catch (err) {
        conteos[sala.id] = 0;
      }
    }));

    errorContainer.innerHTML = '';
    roomsList.innerHTML = VideoUtils.ordenarSalas(salas, conteos).map(sala => {
      const estado = VideoUtils.estadoSala(sala, conteos[sala.id] || 0);
      const lleno = (conteos[sala.id] || 0) >= (sala.maxParticipants || 30);
      const detalles = [sala.programa, ...(sala.sedes || []), ...(sala.horarios || [])].filter(Boolean);
      return `
        <article class="room-card${estado.codigo === 'vivo' ? ' is-live' : ''}">
          <div class="room-card-top">
            <span class="room-status" style="--estado:${estado.color}"><i class="fas fa-circle"></i> ${escapeHtml(estado.etiqueta)}</span>
            <span class="room-count${lleno ? ' is-full' : ''}"><i class="fas fa-users"></i> ${conteos[sala.id] || 0}/${sala.maxParticipants || 30}</span>
          </div>
          <h3>${escapeHtml(sala.name)}</h3>
          <p>${escapeHtml(sala.description) || 'Sin descripción'}</p>
          ${sala.createdByName ? `<p class="room-teacher"><i class="fas fa-chalkboard-user"></i> ${escapeHtml(sala.createdByName)}</p>` : ''}
          <div class="room-tags">${detalles.map(d => `<span>${escapeHtml(d)}</span>`).join('')}</div>
          <button type="button" class="room-join" ${lleno ? 'disabled' : ''} onclick="abrirLobby('${escapeHtml(sala.id)}')">
            <i class="fas ${lleno ? 'fa-ban' : 'fa-door-open'}"></i> ${lleno ? 'Sala llena' : 'Entrar a la clase'}
          </button>
        </article>`;
    }).join('');
  } catch (err) {
    console.error('Error cargando salas:', err);
    if (!silencioso) {
      errorContainer.innerHTML = '<div class="error-message"><i class="fas fa-circle-exclamation"></i> No se pudieron cargar las salas. Revisa tu conexión e inténtalo de nuevo.</div>';
    }
  }
}

function escapeHtml(text) {
  return VideoUtils.escapeHtml(text);
}

// ============================================
// LOBBY: VISTA PREVIA Y DISPOSITIVOS
// ============================================

let previewStream = null;
const lobbyEstado = { mic: true, cam: true, tieneMic: false, tieneCam: false };

function mostrarPantalla(id) {
  ['roomSelection', 'lobby', 'videoConference'].forEach(p => {
    const el = document.getElementById(p);
    if (el) el.style.display = p === id ? (p === 'videoConference' ? 'flex' : 'block') : 'none';
  });
}

// Pide cámara y micrófono con alternativas: ambos → solo audio → solo video → ninguno
async function obtenerMedios(dispositivos = {}) {
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (dispositivos.audioId) audio.deviceId = { exact: dispositivos.audioId };
  const video = {
    width: { ideal: dispositivos.staff ? 1280 : 640 },
    height: { ideal: dispositivos.staff ? 720 : 360 },
    frameRate: { ideal: dispositivos.staff ? 24 : 15, max: dispositivos.staff ? 30 : 20 }
  };
  if (dispositivos.videoId) video.deviceId = { exact: dispositivos.videoId };
  const intentos = [{ audio, video }, { audio, video: false }, { audio: false, video }];
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return new MediaStream();
  for (const restricciones of intentos) {
    try {
      return await pedirMediosConLimite(restricciones);
    } catch (err) {
      console.warn('Medios no disponibles con', Object.keys(restricciones).filter(k => restricciones[k]), err.name);
      // Si el aviso de permisos sigue sin responderse, no se insiste con más intentos
      if (err.name === 'TimeoutError') break;
    }
  }
  return new MediaStream();
}

// Un aviso de permisos sin contestar no debe dejar a nadie fuera de la clase
function pedirMediosConLimite(restricciones, limiteMs = 20000) {
  return new Promise((resolve, reject) => {
    let vencido = false;
    const reloj = setTimeout(() => {
      vencido = true;
      const error = new Error('Tiempo de espera agotado esperando permisos');
      error.name = 'TimeoutError';
      reject(error);
    }, limiteMs);
    navigator.mediaDevices.getUserMedia(restricciones).then(stream => {
      clearTimeout(reloj);
      if (vencido) detenerStream(stream); else resolve(stream);
    }, error => {
      clearTimeout(reloj);
      if (!vencido) reject(error);
    });
  });
}

function detenerStream(stream) {
  if (stream) stream.getTracks().forEach(track => track.stop());
}

async function llenarDispositivos() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const lista = await navigator.mediaDevices.enumerateDevices();
  const rellenar = (idSelect, tipo, actual) => {
    const select = document.getElementById(idSelect);
    if (!select) return;
    const items = lista.filter(d => d.kind === tipo);
    select.innerHTML = items.length
      ? items.map((d, i) => `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || (tipo === 'videoinput' ? 'Cámara ' : 'Micrófono ') + (i + 1))}</option>`).join('')
      : '<option value="">No se detectó ninguno</option>';
    if (actual) select.value = actual;
    select.disabled = items.length === 0;
  };
  rellenar('lobbyCamSelect', 'videoinput', previewStream?.getVideoTracks()[0]?.getSettings().deviceId);
  rellenar('lobbyMicSelect', 'audioinput', previewStream?.getAudioTracks()[0]?.getSettings().deviceId);
}

let _vistaPreviaPendiente = null;

async function iniciarVistaPrevia(dispositivos) {
  const tarea = _iniciarVistaPrevia(dispositivos);
  _vistaPreviaPendiente = tarea;
  const limpiar = () => { if (_vistaPreviaPendiente === tarea) _vistaPreviaPendiente = null; };
  tarea.then(limpiar, limpiar);
  return tarea;
}

async function _iniciarVistaPrevia(dispositivos) {
  detenerStream(previewStream);
  previewStream = await obtenerMedios(dispositivos);
  lobbyEstado.tieneCam = previewStream.getVideoTracks().length > 0;
  lobbyEstado.tieneMic = previewStream.getAudioTracks().length > 0;
  const video = document.getElementById('lobbyVideo');
  if (video) video.srcObject = previewStream;
  actualizarLobbyControles();
  await llenarDispositivos();
  const aviso = document.getElementById('lobbyAviso');
  if (aviso) {
    const faltan = [];
    if (!lobbyEstado.tieneCam) faltan.push('la cámara');
    if (!lobbyEstado.tieneMic) faltan.push('el micrófono');
    aviso.style.display = faltan.length ? 'flex' : 'none';
    aviso.querySelector('span').textContent = faltan.length
      ? `No pudimos usar ${faltan.join(' ni ')}. Revisa los permisos del navegador; igual puedes entrar y ver la clase.`
      : '';
  }
}

function actualizarLobbyControles() {
  const cam = document.getElementById('lobbyCamBtn');
  const mic = document.getElementById('lobbyMicBtn');
  if (cam) {
    cam.disabled = !lobbyEstado.tieneCam;
    cam.classList.toggle('off', !lobbyEstado.cam || !lobbyEstado.tieneCam);
    cam.innerHTML = `<i class="fas ${lobbyEstado.cam && lobbyEstado.tieneCam ? 'fa-video' : 'fa-video-slash'}"></i>`;
    cam.title = lobbyEstado.cam ? 'Apagar cámara' : 'Encender cámara';
  }
  if (mic) {
    mic.disabled = !lobbyEstado.tieneMic;
    mic.classList.toggle('off', !lobbyEstado.mic || !lobbyEstado.tieneMic);
    mic.innerHTML = `<i class="fas ${lobbyEstado.mic && lobbyEstado.tieneMic ? 'fa-microphone' : 'fa-microphone-slash'}"></i>`;
    mic.title = lobbyEstado.mic ? 'Silenciar micrófono' : 'Activar micrófono';
  }
  if (previewStream) {
    previewStream.getVideoTracks().forEach(t => { t.enabled = lobbyEstado.cam; });
    previewStream.getAudioTracks().forEach(t => { t.enabled = lobbyEstado.mic; });
  }
  const marco = document.getElementById('lobbyPreviewFrame');
  if (marco) marco.classList.toggle('cam-off', !lobbyEstado.cam || !lobbyEstado.tieneCam);
}

function lobbyToggleCam() { lobbyEstado.cam = !lobbyEstado.cam; actualizarLobbyControles(); }
function lobbyToggleMic() { lobbyEstado.mic = !lobbyEstado.mic; actualizarLobbyControles(); }

async function lobbyCambiarDispositivo() {
  await iniciarVistaPrevia({
    staff: _authInfo.isStaff,
    videoId: document.getElementById('lobbyCamSelect')?.value || undefined,
    audioId: document.getElementById('lobbyMicSelect')?.value || undefined
  });
}

async function abrirLobby(roomId) {
  let doc;
  try {
    doc = await _db.collection('videoRooms').doc(roomId).get();
  } catch (err) {
    mostrarErrorPantalla('No se pudo abrir la sala. Revisa tu conexión e inténtalo de nuevo.');
    return;
  }
  const sala = doc.exists ? { id: doc.id, ...doc.data() } : null;
  if (!sala || sala.active === false || sala.status === 'ended') {
    mostrarPantalla('roomSelection');
    mostrarErrorPantalla('Esta clase ya terminó o la sala no existe.');
    return;
  }
  if (VideoUtils.esExpulsado(sala, _authInfo.uid)) {
    mostrarPantalla('roomSelection');
    mostrarErrorPantalla('No puedes volver a entrar a esta sala.');
    return;
  }
  if (!VideoUtils.puedeVerSala(sala, _authInfo.perfil, _authInfo.isStaff)) {
    mostrarPantalla('roomSelection');
    mostrarErrorPantalla('Esta sala es para otro programa, sede u horario.');
    return;
  }

  currentRoomId = roomId;
  currentRoomData = sala;
  const estado = VideoUtils.estadoSala(sala, 0);
  document.getElementById('lobbyTitle').textContent = sala.name;
  document.getElementById('lobbyMeta').textContent = [sala.description, sala.createdByName ? 'Docente: ' + sala.createdByName : '', estado.codigo === 'proxima' || estado.codigo === 'hoy' ? estado.etiqueta : ''].filter(Boolean).join(' · ');
  document.getElementById('lobbyName').textContent = currentUserName;
  lobbyEstado.mic = true;
  lobbyEstado.cam = true;
  mostrarPantalla('lobby');
  await iniciarVistaPrevia({ staff: _authInfo.isStaff });
}

function lobbyVolver() {
  detenerStream(previewStream);
  previewStream = null;
  currentRoomId = null;
  currentRoomData = null;
  if (new URLSearchParams(window.location.search).get('room')) {
    window.location.href = 'videoconferencia.html';
    return;
  }
  mostrarPantalla('roomSelection');
  loadRooms();
}

async function confirmarEntrada() {
  const boton = document.getElementById('lobbyJoinBtn');
  const restaurar = () => { if (boton) { boton.disabled = false; boton.innerHTML = '<i class="fas fa-door-open"></i> Unirme ahora'; } };
  if (boton) { boton.disabled = true; boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Conectando...'; }

  // Todas las personas cuentan para el aforo, incluido el docente.
  if (currentRoomData) {
    try {
      const desde = firebase.firestore.Timestamp.fromMillis(Date.now() - VideoUtils.VIGENCIA_PRESENCIA_MS);
      const presentes = await _db.collection('videoRooms').doc(currentRoomId).collection('participants').where('lastSeen', '>=', desde).get();
      if (presentes.size >= (currentRoomData.maxParticipants || 30)) {
        restaurar();
        alert('La sala está llena. Inténtalo de nuevo en unos minutos.');
        return;
      }
    } catch (err) {
      console.warn('No se pudo comprobar la capacidad:', err.code);
    }
  }

  await cargarServidoresIce();
  if (ICE_ORIGIN !== 'metered' && ICE_ORIGIN !== 'propio') {
    showNotification('La sala usará TURN público; para 30 participantes se recomienda el TURN privado.', 6000);
  }
  await joinRoom(currentRoomId, currentRoomData ? currentRoomData.name : 'Sala');
  restaurar();
}

// ============================================
// SEÑALIZACIÓN (Firestore)
// ============================================

function initializeSocket() {
  socket = CharlotteSignaling.crear({
    db: _db,
    roomId: currentRoomId,
    usuario: { uid: _authInfo.uid, name: currentUserName, email: _authInfo.email, isStaff: _authInfo.isStaff }
  });

  socket.on('connect', () => {
    console.log('Conectado a la sala');
  });

  socket.on('disconnect', () => {
    console.log('Desconectado de la sala');
  });

  socket.on('room-joined', async ({ roomId, participants: existingParticipants }) => {
    console.log('Unido a la sala:', roomId, 'Participantes:', existingParticipants);

    // Poblar el Map de participantes con los que ya están en la sala
    existingParticipants.forEach(p => {
      participants.set(p.socketId, { userName: p.userName, isAdmin: p.isAdmin || false, isMuted: p.audio === false, handRaised: !!p.hand });
      if (p.recording) _recordingBy.add(p.socketId);
      if (p.screen) pantallaCompartida(p.socketId, true);
    });
    actualizarAvisoGrabacion();

    // Mostrar interfaz de videoconferencia
    mostrarPantalla('videoConference');
    iniciarVistaAjustada();
    mostrarControles();
    document.getElementById('roomName').textContent = currentRoomData ? currentRoomData.name : 'Sala de videoconferencia';
    configurarControlesPorRol();
    updateParticipantCount();

    // Iniciar stream local
    await startLocalStream();

    // Conectar con participantes existentes
    for (const participant of existingParticipants) {
      if (debeConectarCon(participant.isAdmin)) await createPeerConnection(participant.socketId, true);
    }
    updateParticipantsList();
  });

  socket.on('user-joined', async ({ socketId, userName, isAdmin, audio, hand, screen }) => {
    console.log('Nuevo usuario:', userName, socketId);
    participants.set(socketId, { userName, isAdmin: !!isAdmin, isMuted: audio === false, handRaised: !!hand });
    if (screen) pantallaCompartida(socketId, true);
    if (debeConectarCon(isAdmin)) await createPeerConnection(socketId, false);
    updateParticipantCount();
    updateParticipantsList();
    showNotification(`${userName} se unió a la sala`);
    if (navigator.vibrate) navigator.vibrate(50);
  });

  socket.on('user-left', ({ socketId, userName }) => {
    console.log('Usuario salió:', userName, socketId);
    participants.delete(socketId);
    _recordingBy.delete(socketId);
    actualizarAvisoGrabacion();
    removePeerConnection(socketId);
    updateParticipantCount();
    updateParticipantsList();
    showNotification(`${userName || 'Un participante'} salió de la sala`);
  });

  // Negociación "perfecta": tolera ofertas simultáneas, reinicios de ICE y nuevas pistas (p. ej. pantalla)
  socket.on('offer', async ({ from, offer }) => {
    const pc = (await obtenerPeer(from)) || (await createPeerConnection(from, false));
    const estado = _negociacion.get(from);
    if (!pc || !estado) return;
    const listoParaOferta = !estado.creandoOferta && (pc.signalingState === 'stable' || estado.aplicandoRespuesta);
    estado.ignorarOferta = !estado.cortes && !listoParaOferta;
    if (estado.ignorarOferta) return;
    try {
      await pc.setRemoteDescription(offer);
      await vaciarCandidatosPendientes(from, pc);
      await pc.setLocalDescription();
      socket.emit('answer', { to: from, answer: pc.localDescription.toJSON() });
    } catch (err) {
      console.warn('No se pudo procesar la oferta de', from, err);
    }
  });

  socket.on('answer', async ({ from, answer }) => {
    const pc = await obtenerPeer(from);
    const estado = _negociacion.get(from);
    if (!pc || !estado) return;
    try {
      estado.aplicandoRespuesta = true;
      await pc.setRemoteDescription(answer);
      await vaciarCandidatosPendientes(from, pc);
    } catch (err) {
      console.warn('No se pudo procesar la respuesta de', from, err);
    } finally {
      estado.aplicandoRespuesta = false;
    }
  });

  socket.on('ice-candidate', async ({ from, candidate }) => {
    if (!candidate) return;
    const pc = await obtenerPeer(from);
    if (!pc) return;
    if (!pc.remoteDescription) {
      if (!_candidatosPendientes.has(from)) _candidatosPendientes.set(from, []);
      _candidatosPendientes.get(from).push(candidate);
      return;
    }
    try {
      await pc.addIceCandidate(candidate);
    } catch (err) {
      const estado = _negociacion.get(from);
      if (!estado || !estado.ignorarOferta) console.warn('Candidato ICE rechazado:', err.message);
    }
  });

  socket.on('chat-message', ({ userName, message, timestamp }) => {
    addChatMessage(userName, message, timestamp);
  });

  socket.on('user-media-state', ({ socketId, audio, video }) => {
    const datos = participants.get(socketId);
    if (datos) datos.isMuted = audio === false;
    updateUserMediaState(socketId, audio, video);
    updateParticipantsList();
  });

  socket.on('room-closed', ({ message }) => {
    alert(message);
    leaveRoom();
  });
  
  // ===== EVENTOS DE MEJORAS =====
  
  // Mano levantada
  socket.on('hand-raised', ({ socketId, userName, raised }) => {
    const datos = participants.get(socketId);
    if (datos) datos.handRaised = raised;
    showHandRaisedNotification(userName, raised);
    updateParticipantsList();
  });
  
  // Reacciones
  socket.on('reaction', ({ socketId, userName, reaction }) => {
    showReactionNotification(userName, reaction);
  });
  
  // Modo solo escuchar
  socket.on('listen-only-mode', ({ socketId, userName, enabled }) => {
    updateUserListenOnlyMode(socketId, enabled);
    showNotification(`${userName} está en modo solo escuchar`);
  });

  // Compartir pantalla: quien comparte pasa al centro y se ve completo (sin recortar)
  socket.on('user-screen-share-started', ({ socketId }) => {
    const datos = participants.get(socketId);
    showNotification(`${datos ? datos.userName : 'Un participante'} está compartiendo su pantalla`);
    pantallaCompartida(socketId, true);
  });

  socket.on('user-screen-share-stopped', ({ socketId }) => {
    pantallaCompartida(socketId, false);
  });

  // Aviso de grabación para todos los participantes
  socket.on('recording-state', ({ socketId, userName, recording }) => {
    if (recording) _recordingBy.add(socketId); else _recordingBy.delete(socketId);
    actualizarAvisoGrabacion();
    showNotification(recording ? `🔴 ${userName} inició la grabación de la clase` : '⏹️ Se detuvo la grabación');
  });
  
  // Control del docente: silenciar participante (solo a este participante)
  socket.on('mute-participant', ({ reason }) => {
    isAudioMuted = true;
    if (localStream) {
      localStream.getAudioTracks().forEach(track => track.enabled = false);
    }
    const muteBtn = document.getElementById('muteBtn');
    if (muteBtn) {
      muteBtn.classList.add('muted');
      muteBtn.querySelector('i').className = 'fas fa-microphone-slash';
    }
    const localAudioIcon = document.getElementById('local-audio-icon');
    if (localAudioIcon) localAudioIcon.className = 'fas fa-microphone-slash audio-muted';
    socket.emit('media-state-change', { roomId: currentRoomId, audio: false, video: !isVideoOff });
    showNotification(`🔇 Te silenciaron: ${reason || 'por el docente'}`);
  });
  
  // Control del docente: expulsar participante
  socket.on('kick-participant', ({ reason }) => {
    if (_saliendo) return;
    alert(`Fuiste retirado de la sala: ${reason || 'por el docente'}`);
    leaveRoom();
  });

  // Error de la sala (sin permiso, sala llena, sin conexión...)
  socket.on('error', ({ message }) => {
    showNotification('Error: ' + message);
    if (!socket.connected) {
      alert(message);
      lobbyVolver();
    }
  });
}

// ============================================
// WEBRTC - PEER CONNECTIONS
// ============================================

const _negociacion = new Map();        // socketId -> { polite, creandoOferta, ignorarOferta, aplicandoRespuesta, cortes }
const _candidatosPendientes = new Map(); // socketId -> candidatos recibidos antes de la descripción remota
const _peersEnCreacion = new Map();    // socketId -> Promise<RTCPeerConnection>
const _recordingBy = new Set();

// Aula centralizada en navegador: los alumnos se conectan al personal, pero no entre sí.
// Evita que una sala de 30 personas cree 435 conexiones bidireccionales.
function debeConectarCon(esPersonalRemoto) {
  return _authInfo.isStaff || esPersonalRemoto === true;
}

function topeBitrateVideo() {
  if (isScreenSharing) return 1500000;
  if (!_authInfo.isStaff) return 280000;
  const receptores = peerConnections.size;
  return receptores >= 20 ? 450000 : receptores >= 8 ? 600000 : 900000;
}

function obtenerPeer(socketId) {
  return Promise.resolve(peerConnections.get(socketId) || _peersEnCreacion.get(socketId) || null);
}

async function vaciarCandidatosPendientes(socketId, pc) {
  const lista = _candidatosPendientes.get(socketId) || [];
  _candidatosPendientes.delete(socketId);
  for (const candidato of lista) {
    try { await pc.addIceCandidate(candidato); } catch (err) { console.warn('Candidato ICE descartado:', err.message); }
  }
}

function createPeerConnection(socketId, isInitiator) {
  if (peerConnections.has(socketId)) return Promise.resolve(peerConnections.get(socketId));
  if (_peersEnCreacion.has(socketId)) return _peersEnCreacion.get(socketId);
  const promesa = _crearPeer(socketId, isInitiator).finally(() => _peersEnCreacion.delete(socketId));
  _peersEnCreacion.set(socketId, promesa);
  return promesa;
}

// Pista de video que se envía a los demás: la pantalla si se está compartiendo, si no la cámara
function pistaDeVideoSaliente() {
  if (isScreenSharing && screenStream) return screenStream.getVideoTracks()[0] || null;
  return localStream ? localStream.getVideoTracks()[0] || null : null;
}

async function _crearPeer(socketId, isInitiator) {
  console.log('Creando conexión peer:', socketId, 'Iniciador:', isInitiator);

  // Esperar que el stream local esté disponible (fix race condition)
  await waitForLocalStream();

  const pc = new RTCPeerConnection(ICE_SERVERS);
  peerConnections.set(socketId, pc);
  // Quién cede ante ofertas simultáneas se decide por los ids de sesión: siempre uno de cada par,
  // incluso si los dos entran a la vez y ambos se creen "iniciadores"
  const cede = String(socket.id) < String(socketId);
  const estado = { polite: cede, creandoOferta: false, ignorarOferta: false, aplicandoRespuesta: false, cortes: cede, intentosIce: 0 };
  _negociacion.set(socketId, estado);

  pc.onnegotiationneeded = () => {
    if (!isInitiator && !pc.remoteDescription) return;
    crearOfertaLocal(socketId, pc, estado);
  };

  // Agregar pistas locales; si falta cámara o micrófono, igual se reciben los del otro participante
  const audio = localStream ? localStream.getAudioTracks()[0] : null;
  const video = pistaDeVideoSaliente();
  if (audio) pc.addTrack(audio, localStream); else pc.addTransceiver('audio', { direction: 'recvonly' });
  if (video) pc.addTrack(video, localStream); else pc.addTransceiver('video', { direction: 'recvonly' });
  await ajustarBitrateEmisor(pc);
  peerConnections.forEach((conexion) => {
    if (conexion !== pc) ajustarBitrateEmisor(conexion);
  });

  // Manejar ICE candidates
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('ice-candidate', {
        to: socketId,
        candidate: event.candidate
      });
    }
  };

  // Manejar tracks remotos
  pc.ontrack = (event) => {
    console.log('Track remoto recibido de:', socketId);
    const remoteStream = event.streams[0] || new MediaStream([event.track]);
    addRemoteVideo(socketId, remoteStream);
  };

  // Quien entra envía la primera oferta; después cualquiera puede renegociar (pantalla, reinicio de ICE)
  // Recuperación ante caídas de red: se reinicia ICE antes de dar por perdida la conexión
  let temporizadorCaida = null;
  const recuperar = () => {
    clearTimeout(temporizadorCaida);
    temporizadorCaida = setTimeout(() => {
      if (pc.connectionState === 'connected' || pc.connectionState === 'closed') return;
      if (estado.intentosIce < 3 && participants.has(socketId)) {
        estado.intentosIce++;
        console.log('Reiniciando ICE con', socketId, 'intento', estado.intentosIce);
        pc.restartIce();
        recuperar();
      } else {
        removePeerConnection(socketId);
        showNotification('Se perdió la conexión con un participante');
      }
    }, 6000);
  };

  pc.onconnectionstatechange = () => {
    const state = pc.connectionState;
    console.log('Estado de conexión con', socketId, ':', state);
    if (state === 'closed') {
      clearTimeout(temporizadorCaida);
    } else if (state === 'disconnected' || state === 'failed') {
      recuperar();
    } else if (state === 'connected') {
      clearTimeout(temporizadorCaida);
      estado.intentosIce = 0;
      // Iniciar monitoreo de calidad si no estaba activo
      if (!_qualityInterval) _startQualityMonitoring();
    }
  };

  // No depender de que todos los navegadores emitan negotiationneeded después de addTrack.
  // El participante que ya estaba inicia; si más tarde ambos entran a la vez, la política
  // de colisión evita que dos ofertas contradictorias queden pendientes.
  if (isInitiator) await crearOfertaLocal(socketId, pc, estado);

  return pc;
}

async function crearOfertaLocal(socketId, pc, estado) {
  if (estado.creandoOferta || pc.signalingState !== 'stable' || pc.connectionState === 'closed') return;
  try {
    estado.creandoOferta = true;
    const oferta = await pc.createOffer();
    await pc.setLocalDescription(oferta);
    socket.emit('offer', {
      to: socketId,
      offer: pc.localDescription && typeof pc.localDescription.toJSON === 'function'
        ? pc.localDescription.toJSON()
        : pc.localDescription
    });
  } catch (err) {
    console.warn('No se pudo crear la oferta para', socketId, err);
  } finally {
    estado.creandoOferta = false;
  }
}

function removePeerConnection(socketId) {
  const pc = peerConnections.get(socketId);
  if (pc) {
    pc.onconnectionstatechange = null;
    pc.onnegotiationneeded = null;
    pc.close();
    peerConnections.delete(socketId);
  }
  _negociacion.delete(socketId);
  _candidatosPendientes.delete(socketId);
  _pantallasCompartidas.delete(socketId);
  if (!_pantallasCompartidas.size) _antesDePantalla = null;
  if (_pinPendiente === socketId) _pinPendiente = null;
  detenerAnalisisVoz(socketId);
  // Si el video que se va era el enfocado, volver a modo cuadrícula
  if (currentLayout !== 'grid' && pinnedVideoId === socketId) {
    setLayoutMode('grid');
  }
  removeRemoteVideo(socketId);
}

// ============================================
// STREAM LOCAL
// ============================================

async function startLocalStream() {
  // Se reutiliza la vista previa del lobby (ya con los permisos y dispositivos elegidos)
  if (!localStream) {
    if (_vistaPreviaPendiente) await _vistaPreviaPendiente.catch(() => {});
    localStream = previewStream || await obtenerMedios({ staff: _authInfo.isStaff });
    previewStream = null;
  }

  isAudioMuted = localStream.getAudioTracks().length > 0 && !localStream.getAudioTracks()[0].enabled;
  isVideoOff = localStream.getVideoTracks().length > 0 && !localStream.getVideoTracks()[0].enabled;

  // Marcar stream como listo y resolver esperas pendientes (fix race condition)
  localStreamReady = true;
  _localStreamWaiters.forEach(resolve => resolve());
  _localStreamWaiters = [];

  // Agregar video local a la interfaz
  addLocalVideo(localStream);
  sincronizarBotonesMedios();
  socket.emit('media-state-change', { roomId: currentRoomId, audio: !isAudioMuted, video: !isVideoOff });

  // Iniciar detección de nivel de audio (indicador de quien habla)
  if (localStream.getAudioTracks().length) setupAudioLevelDetection(localStream);
}

function sincronizarBotonesMedios() {
  const muteBtn = document.getElementById('muteBtn');
  const videoBtn = document.getElementById('videoBtn');
  const tieneMic = localStream && localStream.getAudioTracks().length > 0;
  const tieneCam = localStream && localStream.getVideoTracks().length > 0;
  if (muteBtn) {
    muteBtn.disabled = !tieneMic;
    muteBtn.classList.toggle('muted', isAudioMuted || !tieneMic);
    muteBtn.querySelector('i').className = (isAudioMuted || !tieneMic) ? 'fas fa-microphone-slash' : 'fas fa-microphone';
  }
  if (videoBtn) {
    videoBtn.disabled = !tieneCam;
    videoBtn.classList.toggle('off', isVideoOff || !tieneCam);
    videoBtn.querySelector('i').className = (isVideoOff || !tieneCam) ? 'fas fa-video-slash' : 'fas fa-video';
  }
  const icono = document.getElementById('local-audio-icon');
  if (icono) icono.className = (isAudioMuted || !tieneMic) ? 'fas fa-microphone-slash audio-muted' : 'fas fa-microphone';
}

// El docente ve controles de moderación; los estudiantes no ven grabar ni terminar
function configurarControlesPorRol() {
  const grabar = document.getElementById('recordBtn');
  const terminar = document.getElementById('endBtn');
  if (grabar) grabar.style.display = _authInfo.isStaff ? '' : 'none';
  if (terminar) terminar.style.display = _authInfo.isStaff ? '' : 'none';
}

function actualizarAvisoGrabacion() {
  const aviso = document.getElementById('recordingBanner');
  if (aviso) aviso.style.display = (_recordingBy.size > 0 || isRecording) ? 'flex' : 'none';
}

async function endClass() {
  if (!_authInfo.isStaff) return;
  if (!confirm('¿Terminar la clase para todos? Los participantes serán desconectados.')) return;
  await Promise.race([socket.emit('end-class', {}), new Promise(r => setTimeout(r, 3000))]);
  leaveRoom();
}

// ============================================
// UI - VIDEOS
// ============================================

function addLocalVideo(stream) {
  const videosGrid = document.getElementById('videosGrid');
  
  const wrapper = document.createElement('div');
  wrapper.id = 'local-video-wrapper';
  wrapper.className = 'video-wrapper local-video';
  
  const video = document.createElement('video');
  video.srcObject = stream;
  video.autoplay = true;
  video.muted = true; // Siempre silenciar el video local
  video.playsInline = true;
  
  const label = document.createElement('div');
  label.className = 'video-label';
  label.innerHTML = `
    <i class="fas fa-microphone" id="local-audio-icon"></i>
    <span>${escapeHtml(currentUserName)} (Tú)</span>
  `;
  
  // Botón para enfocar (spotlight)
  const pinOverlay = document.createElement('div');
  pinOverlay.className = 'video-pin-overlay';
  pinOverlay.innerHTML = '<button class="video-pin-btn-overlay" onclick="event.stopPropagation(); pinVideoById(\'local\')" title="Enfocar este video"><i class="fas fa-thumbtack"></i> Enfocar</button>';
  
  wrapper.appendChild(video);
  wrapper.appendChild(label);
  wrapper.appendChild(pinOverlay);
  
  // Doble toque para enfocar en móvil
  let lastTap = 0;
  wrapper.addEventListener('touchend', () => {
    const now = Date.now();
    if (now - lastTap < 300) pinVideoById('local');
    lastTap = now;
  });
  
  videosGrid.insertBefore(wrapper, videosGrid.firstChild);
}

function addRemoteVideo(socketId, stream) {
  const videosGrid = document.getElementById('videosGrid');
  const thumbnailsStrip = document.getElementById('thumbnailsStrip');
  
  // Obtener nombre del participante del Map
  const participantData = participants.get(socketId);
  const displayName = participantData ? participantData.userName : 'Participante';
  
  // Verificar si ya existe
  let wrapper = document.getElementById(`video-${socketId}`);
  if (!wrapper) {
    wrapper = document.createElement('div');
    wrapper.id = `video-${socketId}`;
    wrapper.className = 'video-wrapper';
    
    const video = document.createElement('video');
    video.srcObject = stream;
    video.autoplay = true;
    video.playsInline = true;
    
    const label = document.createElement('div');
    label.className = 'video-label';
    label.innerHTML = `
      <i class="fas fa-microphone" id="audio-icon-${socketId}"></i>
      <span>${escapeHtml(displayName)}</span>
    `;

    // Indicador de calidad de red
    const qualityBadge = document.createElement('div');
    qualityBadge.className = 'connection-quality';
    qualityBadge.style.cssText = 'position:absolute;top:8px;right:8px;background:rgba(0,0,0,0.6);color:white;padding:3px 7px;border-radius:5px;font-size:11px;display:flex;align-items:center;gap:4px;';
    qualityBadge.innerHTML = '<i class="fas fa-signal" style="color:#4CAF50;"></i>';
    
    // Botón para enfocar
    const pinOverlay = document.createElement('div');
    pinOverlay.className = 'video-pin-overlay';
    pinOverlay.innerHTML = `<button class="video-pin-btn-overlay" onclick="event.stopPropagation(); pinVideoById('${socketId}')" title="Enfocar este video"><i class="fas fa-thumbtack"></i> Enfocar</button>`;
    
    wrapper.appendChild(video);
    wrapper.appendChild(label);
    wrapper.appendChild(qualityBadge);
    wrapper.appendChild(pinOverlay);
    iniciarAnalisisVoz(socketId, stream);
    
    // Doble toque para enfocar en móvil
    let lastTap = 0;
    wrapper.addEventListener('touchend', () => {
      const now = Date.now();
      if (now - lastTap < 300) pinVideoById(socketId);
      lastTap = now;
    });
    
    // Colocar en el contenedor correcto según el modo actual
    if (currentLayout === 'spotlight' && thumbnailsStrip) {
      wrapper.onclick = () => switchSpotlightTo(wrapper.id);
      thumbnailsStrip.appendChild(wrapper);
    } else {
      videosGrid.appendChild(wrapper);
    }

    video.addEventListener('resize', evaluarSugerenciaGiro);
    if (_pantallasCompartidas.has(socketId)) wrapper.classList.add('screen-share');
    if (_pinPendiente === socketId) {
      _pinPendiente = null;
      pinVideoDePantalla(socketId);
    }
  } else {
    // Actualizar stream si ya existe
    const video = wrapper.querySelector('video');
    video.srcObject = stream;
    // Actualizar nombre si ahora lo tenemos
    const nameSpan = wrapper.querySelector('.video-label span:last-child');
    if (nameSpan && displayName !== 'Participante') nameSpan.textContent = displayName;
  }
}

function removeRemoteVideo(socketId) {
  const wrapper = document.getElementById(`video-${socketId}`);
  if (wrapper) {
    wrapper.remove();
  }
}

function updateUserMediaState(socketId, audio, video) {
  const audioIcon = document.getElementById(`audio-icon-${socketId}`);
  if (audioIcon) {
    if (audio) {
      audioIcon.className = 'fas fa-microphone';
      audioIcon.style.color = '';
    } else {
      audioIcon.className = 'fas fa-microphone-slash audio-muted';
    }
  }
}

// ============================================
// CONTROLES
// ============================================

async function joinRoom(roomId, roomName) {
  currentRoomId = roomId;
  document.getElementById('roomName').textContent = roomName;

  // Nueva señalización para esta sala (si quedó una anterior, se cierra)
  if (socket) { try { socket.disconnect(); } catch (e) { /* ya cerrada */ } }
  _saliendo = false;
  initializeSocket();
  await socket.emit('join-room', {});
}

function toggleMute() {
  if (!localStream) return;

  const audioTrack = localStream.getAudioTracks()[0];
  if (audioTrack) {
    audioTrack.enabled = !audioTrack.enabled;
    isAudioMuted = !audioTrack.enabled;
    sincronizarBotonesMedios();

    // Notificar a otros participantes
    socket.emit('media-state-change', {
      roomId: currentRoomId,
      audio: !isAudioMuted,
      video: !isVideoOff
    });
  }
}

function toggleVideo() {
  if (!localStream) return;

  const videoTrack = localStream.getVideoTracks()[0];
  if (videoTrack) {
    videoTrack.enabled = !videoTrack.enabled;
    isVideoOff = !videoTrack.enabled;
    sincronizarBotonesMedios();

    // Notificar a otros participantes
    socket.emit('media-state-change', {
      roomId: currentRoomId,
      audio: !isAudioMuted,
      video: !isVideoOff
    });
  }
}

// Reemplaza (o agrega) la pista de video enviada a cada participante. Si el otro lado no tenía
// emisor de video, se activa uno nuevo y la negociación se hace sola (onnegotiationneeded).
async function enviarPistaDeVideo(pista) {
  await Promise.all([...peerConnections.values()].map(async pc => {
    const transceptor = pc.getTransceivers().find(t => t.receiver.track && t.receiver.track.kind === 'video' && t.currentDirection !== 'stopped');
    try {
      if (transceptor) {
        if (pista && transceptor.direction === 'recvonly') transceptor.direction = 'sendrecv';
        await transceptor.sender.replaceTrack(pista);
      } else if (pista) {
        pc.addTrack(pista, screenStream || localStream);
      }
    } catch (err) {
      console.warn('No se pudo cambiar la pista de video:', err.message);
    }
  }));
}

async function toggleScreenShare() {
  if (!isScreenSharing) {
    if (!navigator.mediaDevices.getDisplayMedia) {
      showNotification('Tu dispositivo no permite compartir pantalla');
      return;
    }
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: 'always',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 15, max: 30 }
        },
        audio: false
      });

      const screenTrack = screenStream.getVideoTracks()[0];
      // 'detail' prioriza la nitidez del texto sobre la fluidez
      if ('contentHint' in screenTrack) screenTrack.contentHint = 'detail';
      isScreenSharing = true;
      await enviarPistaDeVideo(screenTrack);
      ajustarEnvioPantalla(true);

      // Actualizar video local
      const localVideo = document.querySelector('#local-video-wrapper video');
      if (localVideo) {
        localVideo.srcObject = screenStream;
      }
      marcarPantalla('local', true);

      // Manejar cuando el usuario deja de compartir
      screenTrack.onended = () => {
        stopScreenShare();
      };

      const btn = document.getElementById('screenBtn');
      btn.classList.add('sharing');
      btn.querySelector('i').className = 'fas fa-stop';

      socket.emit('screen-share-started', { roomId: currentRoomId });

    } catch (err) {
      isScreenSharing = false;
      console.error('Error compartiendo pantalla:', err);
    }
  } else {
    stopScreenShare();
  }
}

function stopScreenShare() {
  if (!isScreenSharing && !screenStream) return;
  if (screenStream) {
    screenStream.getTracks().forEach(track => { track.onended = null; track.stop(); });
    screenStream = null;
  }
  isScreenSharing = false;

  // Restaurar la cámara (o dejar de enviar video si no hay cámara)
  enviarPistaDeVideo(localStream ? localStream.getVideoTracks()[0] || null : null).then(() => ajustarEnvioPantalla(false));
  marcarPantalla('local', false);

  // Restaurar video local
  const localVideo = document.querySelector('#local-video-wrapper video');
  if (localVideo && localStream) {
    localVideo.srcObject = localStream;
  }

  const btn = document.getElementById('screenBtn');
  btn.classList.remove('sharing');
  btn.querySelector('i').className = 'fas fa-desktop';

  socket.emit('screen-share-stopped', { roomId: currentRoomId });
}

function toggleChat() {
  const panel = document.getElementById('sidePanel');
  const chatPanel = document.getElementById('chatPanel');
  const participantsPanel = document.getElementById('participantsPanel');
  
  if (currentPanel === 'chat' && panel.classList.contains('open')) {
    closePanel();
  } else {
    panel.classList.add('open');
    chatPanel.style.display = 'flex';
    participantsPanel.style.display = 'none';
    document.getElementById('panelTitle').textContent = 'Chat';
    currentPanel = 'chat';
  }
}

function toggleParticipants() {
  const panel = document.getElementById('sidePanel');
  const chatPanel = document.getElementById('chatPanel');
  const participantsPanel = document.getElementById('participantsPanel');
  
  if (currentPanel === 'participants' && panel.classList.contains('open')) {
    closePanel();
  } else {
    panel.classList.add('open');
    chatPanel.style.display = 'none';
    participantsPanel.style.display = 'block';
    document.getElementById('panelTitle').textContent = 'Participantes';
    currentPanel = 'participants';
    updateParticipantsList();
  }
}

function closePanel() {
  document.getElementById('sidePanel').classList.remove('open');
  currentPanel = null;
}

// Libera cámara, micrófono, conexiones y presencia. No redirige (se usa también al cerrar la pestaña).
function limpiarSala() {
  if (isRecording) {
    try { _stopRecording(); } catch (e) { /* ya detenida */ }
  }
  detenerStream(localStream);
  localStream = null;
  localStreamReady = false;
  detenerStream(previewStream);
  previewStream = null;
  detenerStream(screenStream);
  screenStream = null;

  // Cerrar todas las conexiones peer
  peerConnections.forEach(pc => { pc.onconnectionstatechange = null; pc.onnegotiationneeded = null; pc.close(); });
  peerConnections.clear();
  _negociacion.clear();
  _candidatosPendientes.clear();
  clearInterval(_qualityInterval);
  _qualityInterval = null;
  clearTimeout(_temporizadorControles);
  ocultarSugerenciaGiro();
  detenerTodoElAnalisisDeVoz();

  // Quitar la presencia de la sala
  if (socket) {
    return socket.disconnect();
  }
  return Promise.resolve();
}

async function leaveRoom() {
  if (_saliendo) return;
  _saliendo = true;
  await limpiarSala();

  // Volver a la lista de salas
  window.location.href = 'videoconferencia.html';
}

// ============================================
// LEVANTAR MANO
// ============================================

let isHandRaised = false;

function toggleRaiseHand() {
  isHandRaised = !isHandRaised;
  
  const btn = document.getElementById('raiseHandBtn');
  if (isHandRaised) {
    btn.style.background = '#FF5722';
    btn.style.color = '#fff';
  } else {
    btn.style.background = '#FFC107';
    btn.style.color = '';
  }
  
  // Feedback háptico en móvil
  if (navigator.vibrate) navigator.vibrate(isHandRaised ? [50, 30, 50] : 30);
  
  // Mostrar indicador visual en nuestro propio video
  const localWrapper = document.getElementById('local-video-wrapper');
  if (localWrapper) {
    let handIndicator = localWrapper.querySelector('.hand-indicator');
    if (!handIndicator) {
      handIndicator = document.createElement('div');
      handIndicator.className = 'hand-indicator';
      handIndicator.innerHTML = '<i class="fas fa-hand-paper"></i>';
      handIndicator.style.cssText = 'position: absolute; top: 10px; right: 10px; background: #FF5722; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; z-index: 10;';
      localWrapper.appendChild(handIndicator);
    }
    handIndicator.style.display = isHandRaised ? 'flex' : 'none';
  }
  
  // Notificar a otros participantes
  if (socket && currentRoomId) {
    socket.emit('hand-raised', {
      roomId: currentRoomId,
      raised: isHandRaised,
      userName: currentUserName
    });
  }
  
  showNotification(isHandRaised ? 'Mano levantada ✋' : 'Mano bajada');
}

function showHandRaisedNotification(userName, raised) {
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed;
    top: 80px;
    right: 20px;
    background: ${raised ? '#FF5722' : '#4CAF50'};
    color: white;
    padding: 10px 20px;
    border-radius: 25px;
    box-shadow: 0 4px 15px rgba(0,0,0,0.3);
    z-index: 1000;
    animation: slideIn 0.3s ease;
  `;
  notification.innerHTML = `<i class="fas fa-hand-paper"></i> ${userName} ${raised ? 'levantó la mano' : 'bajó la mano'}`;
  document.body.appendChild(notification);
  
  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease';
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

function updateParticipantHandStatus(socketId, raised) {
  // Actualizar en el Map
  if (participants.has(socketId)) {
    participants.get(socketId).handRaised = raised;
  }

  // Actualizar indicador visual en el video
  const videoWrapper = document.getElementById(`video-${socketId}`);
  if (!videoWrapper) return;
  
  let handIndicator = videoWrapper.querySelector('.hand-indicator');
  if (!handIndicator && raised) {
    handIndicator = document.createElement('div');
    handIndicator.className = 'hand-indicator';
    handIndicator.innerHTML = '✋';
    handIndicator.style.cssText = 'position: absolute; top: 10px; right: 10px; background: #FF5722; color: white; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; z-index: 10; font-size: 18px;';
    videoWrapper.appendChild(handIndicator);
  } else if (handIndicator) {
    handIndicator.style.display = raised ? 'flex' : 'none';
  }

  // Actualizar lista de participantes si está abierta
  if (currentPanel === 'participants') {
    updateParticipantsList();
  }
}

// ============================================
// REACCIONES RÁPIDAS
// ============================================

function sendReaction(reaction) {
  // Feedback háptico en móvil
  if (navigator.vibrate) navigator.vibrate(40);

  // Mostrar reacción localmente primero (instantáneo)
  showReactionNotification(currentUserName, reaction);
  
  // También mostrar en nuestro video
  const localWrapper = document.getElementById('local-video-wrapper');
  if (localWrapper) {
    const reactionEl = document.createElement('div');
    reactionEl.textContent = reaction;
    reactionEl.style.cssText = 'position: absolute; bottom: 50px; left: 50%; transform: translateX(-50%); font-size: 36px; animation: floatUp 2s ease forwards; pointer-events: none; z-index: 10;';
    localWrapper.appendChild(reactionEl);
    setTimeout(() => reactionEl.remove(), 2000);
  }
  
  // Enviar al servidor
  if (socket && currentRoomId) {
    socket.emit('reaction', {
      roomId: currentRoomId,
      reaction: reaction,
      userName: currentUserName
    });
  }
  
  // Ocultar panel de reacciones
  document.getElementById('reactionsPanel').style.display = 'none';
}

function showReactionNotification(userName, reaction) {
  // Mostrar notificación flotante
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-size: 72px;
    z-index: 1000;
    animation: floatUp 2s ease forwards;
    pointer-events: none;
    text-shadow: 0 2px 10px rgba(0,0,0,0.5);
  `;
  notification.textContent = reaction;
  document.body.appendChild(notification);
  
  setTimeout(() => notification.remove(), 2000);
}

function toggleReactionsPanel() {
  const panel = document.getElementById('reactionsPanel');
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

// ============================================
// MODO SOLO ESCUCHAR
// ============================================

let isListenOnlyMode = false;

async function toggleListenOnlyMode() {
  isListenOnlyMode = !isListenOnlyMode;
  
  const btn = document.getElementById('listenOnlyBtn');
  
  if (isListenOnlyMode) {
    // Desactivar cámara y micrófono
    if (localStream) {
      localStream.getVideoTracks().forEach(track => track.enabled = false);
      localStream.getAudioTracks().forEach(track => track.enabled = false);
    }
    
    if (btn) {
      btn.classList.add('active');
      btn.style.background = '#2196F3';
    }
    
    showNotification('Modo solo escuchar activado');
  } else {
    // Reactivar cámara y micrófono
    if (localStream) {
      localStream.getVideoTracks().forEach(track => track.enabled = true);
      localStream.getAudioTracks().forEach(track => track.enabled = true);
    }
    
    if (btn) {
      btn.classList.remove('active');
      btn.style.background = '';
    }
    
    showNotification('Modo solo escuchar desactivado');
  }
  
  // Notificar cambio
  if (socket && currentRoomId) {
    socket.emit('listen-only-mode', {
      roomId: currentRoomId,
      enabled: isListenOnlyMode,
      userName: currentUserName
    });
  }
}

// ============================================
// INDICADOR DE CALIDAD DE CONEXIÓN
// ============================================

function showConnectionQuality(pc, socketId) {
  if (!pc) return;
  
  pc.getStats().then(stats => {
    let quality = 'good';
    let ping = 0;
    let packetLoss = 0;
    
    stats.forEach(report => {
      if (report.type === 'candidate-pair' && report.state === 'succeeded') {
        ping = report.currentRoundTripTime ? Math.round(report.currentRoundTripTime * 1000) : 0;
      }
      if (report.type === 'inbound-rtp' && report.kind === 'video') {
        packetLoss = report.packetsLost || 0;
      }
    });
    
    // Determinar calidad
    if (ping > 300 || packetLoss > 10) {
      quality = 'poor';
    } else if (ping > 150 || packetLoss > 5) {
      quality = 'fair';
    }
    
    // Actualizar indicador visual
    const videoWrapper = document.getElementById(`video-${socketId}`);
    if (videoWrapper) {
      const qualityIndicator = videoWrapper.querySelector('.connection-quality');
      if (qualityIndicator) {
        qualityIndicator.className = `connection-quality ${quality}`;
        qualityIndicator.innerHTML = getQualityIcon(quality);
      }
    }
  });
}

function getQualityIcon(quality) {
  const icons = {
    good: '<i class="fas fa-signal" style="color: #4CAF50;"></i>',
    fair: '<i class="fas fa-signal" style="color: #FFC107;"></i>',
    poor: '<i class="fas fa-signal" style="color: #F44336;"></i>'
  };
  return icons[quality] || icons.good;
}

// ============================================
// NOTIFICACIONES
// ============================================

function showNotification(message, duration = 3000) {
  // Límite: máximo 3 notificaciones al mismo tiempo (eliminar la más antigua)
  if (_activeNotifications.length >= 3) {
    const oldest = _activeNotifications.shift();
    clearTimeout(oldest._timeout);
    oldest.remove();
  }

  const isMobile = window.innerWidth <= 768;
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed;
    ${isMobile ? 'bottom: 100px; top: auto;' : 'top: 20px;'}
    left: 50%;
    transform: translateX(-50%);
    background: rgba(0,0,0,0.82);
    color: white;
    padding: 10px 20px;
    border-radius: 25px;
    z-index: 9999;
    font-size: 14px;
    white-space: nowrap;
    max-width: 90vw;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
    animation: slideDown 0.3s ease;
  `;
  notification.textContent = message;
  document.body.appendChild(notification);
  _activeNotifications.push(notification);

  notification._timeout = setTimeout(() => {
    notification.style.opacity = '0';
    notification.style.transition = 'opacity 0.3s ease';
    setTimeout(() => {
      notification.remove();
      const idx = _activeNotifications.indexOf(notification);
      if (idx !== -1) _activeNotifications.splice(idx, 1);
    }, 300);
  }, duration);
}

function updateUserListenOnlyMode(socketId, enabled) {
  const videoWrapper = document.getElementById(`video-${socketId}`);
  if (videoWrapper) {
    if (enabled) {
      videoWrapper.style.opacity = '0.7';
      videoWrapper.style.borderColor = '#2196F3';
    } else {
      videoWrapper.style.opacity = '1';
      videoWrapper.style.borderColor = '';
    }
  }
}

// Añadir animaciones CSS
const style = document.createElement('style');
style.textContent = `
  @keyframes slideIn {
    from { transform: translateX(100%); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  }
  @keyframes slideOut {
    from { transform: translateX(0); opacity: 1; }
    to { transform: translateX(100%); opacity: 0; }
  }
  @keyframes slideDown {
    from { transform: translate(-50%, -100%); opacity: 0; }
    to { transform: translate(-50%, 0); opacity: 1; }
  }
  @keyframes slideUp {
    from { transform: translate(-50%, 0); opacity: 1; }
    to { transform: translate(-50%, -100%); opacity: 0; }
  }
  @keyframes floatUp {
    0% { transform: translateY(0) scale(1); opacity: 1; }
    100% { transform: translateY(-100px) scale(1.5); opacity: 0; }
  }
`;
document.head.appendChild(style);

// ============================================
// CHAT
// ============================================

function sendChatMessage() {
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  
  if (message && currentRoomId) {
    socket.emit('chat-message', {
      roomId: currentRoomId,
      message
    });
    input.value = '';
  }
}

function addChatMessage(userName, message, timestamp) {
  const chatMessages = document.getElementById('chatMessages');
  
  const messageDiv = document.createElement('div');
  messageDiv.className = 'chat-message';
  
  const time = new Date(timestamp).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit'
  });
  
  messageDiv.innerHTML = `
    <div class="sender">${escapeHtml(userName)}</div>
    <div class="text">${escapeHtml(message)}</div>
    <div class="time">${time}</div>
  `;
  
  chatMessages.appendChild(messageDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// ============================================
// PARTICIPANTES
// ============================================

function updateParticipantCount() {
  const count = participants.size + 1; // +1 por el usuario local
  document.getElementById('participantCount').textContent = count;
}

function updateParticipantsList() {
  const list = document.getElementById('participantsList');
  if (!list) return;

  // Solo el personal (docente/admin) puede moderar
  const puedeModerar = _authInfo.isStaff;
  const totalCount = participants.size + 1;

  let html = `
    <div style="color: #666; font-size: 13px; margin-bottom: 10px;">
      <i class="fas fa-users"></i> ${totalCount} participante(s)
    </div>
    <div class="participant-item" style="background: #f0fdf4; border-left: 3px solid #22c55e;" data-socket-id="local">
      <i class="fas fa-user" style="color: #22c55e;"></i>
      <strong style="flex:1;">${escapeHtml(currentUserName)} (Tú)</strong>
      ${_authInfo.isStaff ? '<span style="background:#3b82f6;color:white;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">DOCENTE</span>' : ''}
    </div>
  `;

  if (participants.size === 0) {
    html += `<p style="text-align:center;color:#94a3b8;font-size:13px;margin-top:15px;">Esperando otros participantes...</p>`;
  }

  participants.forEach((datos, socketId) => {
    const userName = datos.userName || 'Participante';
    const isMuted = datos.isMuted;
    const hasHandRaised = datos.handRaised;
    const conectado = peerConnections.get(socketId)?.connectionState === 'connected';

    html += `
      <div class="participant-item" data-socket-id="${escapeHtml(socketId)}" style="margin-top:8px;">
        <i class="fas fa-user" style="color:${conectado ? '#667eea' : '#cbd5e1'};" title="${conectado ? 'Conectado' : 'Conectando...'}"></i>
        <span style="flex:1;">${escapeHtml(userName)}</span>
        ${datos.isAdmin ? '<span style="background:#3b82f6;color:white;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">DOCENTE</span>' : ''}
        ${hasHandRaised ? '<span title="Mano levantada" style="color:#FF5722;">✋</span>' : ''}
        ${isMuted ? '<span title="Silenciado" style="color:#ef4444;"><i class="fas fa-microphone-slash"></i></span>' : ''}
        ${puedeModerar && !datos.isAdmin ? `
          <div style="display:flex;gap:5px;margin-top:5px;">
            <button onclick="muteParticipant('${escapeHtml(socketId)}')" title="Silenciar" 
              style="background:#FFC107;color:white;border:none;padding:4px 8px;border-radius:5px;cursor:pointer;font-size:12px;">
              <i class="fas fa-microphone-slash"></i>
            </button>
            <button onclick="kickParticipant('${escapeHtml(socketId)}')" title="Expulsar"
              style="background:#f44336;color:white;border:none;padding:4px 8px;border-radius:5px;cursor:pointer;font-size:12px;">
              <i class="fas fa-sign-out-alt"></i>
            </button>
          </div>
        ` : ''}
      </div>
    `;
  });
  
  list.innerHTML = html;
}

// Función para silenciar un participante (solo personal; las reglas de Firestore también lo exigen)
function muteParticipant(socketId) {
  if (!socket || !currentRoomId || !_authInfo.isStaff) return;
  socket.emit('mute-participant', {
    roomId: currentRoomId,
    socketId: socketId,
    reason: 'El docente silenció tu micrófono'
  });
  showNotification('Participante silenciado');
}


// Función para expulsar un participante (solo personal)
function kickParticipant(socketId) {
  if (!socket || !currentRoomId || !_authInfo.isStaff) return;
  
  if (confirm('¿Estás seguro de que quieres expulsar a este participante? No podrá volver a entrar a esta sala.')) {
    socket.emit('kick-participant', {
      roomId: currentRoomId,
      socketId: socketId,
      reason: 'Fuiste retirado de la clase por el docente'
    });
    
    showNotification('Participante expulsado');
  }
}

// ============================================
// MANEJO DE ERRORES
// ============================================

// Al cerrar o recargar la pestaña se libera la cámara y se quita la presencia de la sala
window.addEventListener('pagehide', () => {
  if (currentRoomId && socket && socket.connected) {
    _saliendo = true;
    limpiarSala();
  }
});

// ============================================
// OPCIONES DE VISTA / MENÚ
// ============================================

function toggleViewOptions() {
  const menu = document.getElementById('viewOptionsMenu');
  const btn  = document.getElementById('viewOptionsBtn');
  if (!menu || !btn) return;

  viewOptionsOpen = !viewOptionsOpen;
  menu.style.display = viewOptionsOpen ? 'block' : 'none';
  btn.classList.toggle('active', viewOptionsOpen);

  if (viewOptionsOpen) {
    // Mostrar opción de rotación si el navegador la soporta
    const rotOpt = document.getElementById('rotationOption');
    if (rotOpt && 'orientation' in screen) rotOpt.style.display = 'flex';

    // Cerrar al hacer clic fuera
    setTimeout(() => {
      document.addEventListener('click', _closeViewOptionsOutside, { once: true });
    }, 0);
  }
}

function _closeViewOptionsOutside(e) {
  const menu = document.getElementById('viewOptionsMenu');
  const btn  = document.getElementById('viewOptionsBtn');
  if (menu && !menu.contains(e.target) && e.target !== btn && !btn?.contains(e.target)) {
    menu.style.display = 'none';
    viewOptionsOpen = false;
    if (btn) btn.classList.remove('active');
  }
}

// ============================================
// LAYOUT (cuadrícula / spotlight / solo-admin)
// ============================================

function setLayoutMode(mode, forcedTargetId = null) {
  currentLayout = mode;

  // Actualizar ítem activo en el menú
  document.querySelectorAll('#viewOptionsMenu .view-option[data-mode]').forEach(opt => {
    opt.classList.toggle('active-option', opt.dataset.mode === mode);
  });

  if (mode === 'grid') {
    exitSpotlightMode();
    return;
  }

  // Resolver qué video mostrar en primer plano
  let targetId = forcedTargetId;
  if (!targetId) {
    const adminEntry = [...participants.entries()].find(([, d]) => d.isAdmin);
    if (mode === 'admin-only') {
      if (adminEntry) {
        targetId = adminEntry[0];
      } else {
        // ¿Soy yo el docente?
        try {
          if (_authInfo.isStaff) targetId = 'local';
        } catch (e) {}
      }
      if (!targetId) {
        showNotification('No hay ningún docente en la sala ahora');
        currentLayout = 'grid';
        document.querySelectorAll('#viewOptionsMenu .view-option[data-mode]').forEach(opt => {
          opt.classList.toggle('active-option', opt.dataset.mode === 'grid');
        });
        return;
      }
    } else {
      // spotlight: admin → primer peer → local
      const firstPeer = peerConnections.size > 0 ? [...peerConnections.keys()][0] : null;
      targetId = adminEntry ? adminEntry[0] : (firstPeer || 'local');
    }
  }

  enterSpotlightMode(targetId, mode === 'admin-only');
}

function enterSpotlightMode(targetVideoId, hideOthers) {
  const videosGrid    = document.getElementById('videosGrid');
  const spotlightArea = document.getElementById('spotlightArea');
  const thumbnailsStrip = document.getElementById('thumbnailsStrip');
  if (!videosGrid || !spotlightArea || !thumbnailsStrip) return;

  const wrapperId = targetVideoId === 'local' ? 'local-video-wrapper' : `video-${targetVideoId}`;
  const pinnedWrapper = document.getElementById(wrapperId);
  if (!pinnedWrapper) {
    showNotification('Video no disponible en este momento');
    currentLayout = 'grid';
    return;
  }

  pinnedVideoId = targetVideoId;

  // Mover todos los wrappers: pinned → spotlightArea, resto → thumbnailsStrip (o dejar en grid si hideOthers)
  const wrappers = Array.from(videosGrid.querySelectorAll('.video-wrapper'));
  wrappers.forEach(wrapper => {
    if (wrapper === pinnedWrapper) {
      wrapper.onclick = null;
      spotlightArea.appendChild(wrapper);
    } else if (!hideOthers) {
      wrapper.onclick = () => switchSpotlightTo(wrapper.id);
      thumbnailsStrip.appendChild(wrapper);
    }
    // hideOthers: los no-pinned permanecen en videosGrid (oculto)
  });

  videosGrid.style.display = 'none';
  spotlightArea.style.display = 'block';
  thumbnailsStrip.style.display = hideOthers ? 'none' : 'flex';
}

function exitSpotlightMode() {
  const videosGrid    = document.getElementById('videosGrid');
  const spotlightArea = document.getElementById('spotlightArea');
  const thumbnailsStrip = document.getElementById('thumbnailsStrip');
  if (!videosGrid || !spotlightArea || !thumbnailsStrip) return;

  // Devolver todos los wrappers al grid
  [spotlightArea, thumbnailsStrip].forEach(container => {
    Array.from(container.children).forEach(child => {
      if (child.classList.contains('video-wrapper')) {
        child.onclick = null;
        videosGrid.appendChild(child);
      }
    });
  });

  videosGrid.style.display = '';
  spotlightArea.style.display = 'none';
  thumbnailsStrip.style.display = 'none';
  pinnedVideoId = null;
  currentLayout = 'grid';

  // Sincronizar menú
  document.querySelectorAll('#viewOptionsMenu .view-option[data-mode]').forEach(opt => {
    opt.classList.toggle('active-option', opt.dataset.mode === 'grid');
  });
}

function switchSpotlightTo(wrapperId) {
  const spotlightArea   = document.getElementById('spotlightArea');
  const thumbnailsStrip = document.getElementById('thumbnailsStrip');
  if (!spotlightArea || !thumbnailsStrip) return;

  const clickedWrapper    = document.getElementById(wrapperId);
  const currentSpotlighted = spotlightArea.querySelector('.video-wrapper');
  if (!clickedWrapper || !currentSpotlighted || currentSpotlighted === clickedWrapper) return;

  // Actual pinned → thumbnails
  currentSpotlighted.onclick = () => switchSpotlightTo(currentSpotlighted.id);
  thumbnailsStrip.appendChild(currentSpotlighted);

  // Clicked → spotlight
  clickedWrapper.onclick = null;
  spotlightArea.appendChild(clickedWrapper);

  pinnedVideoId = wrapperId === 'local-video-wrapper' ? 'local' : wrapperId.replace('video-', '');
}

// Enfocar un video por ID (llamado desde los botones "Enfocar" y doble-toque)
function pinVideoById(videoId) {
  if (currentLayout === 'grid') {
    setLayoutMode('spotlight', videoId);
  } else {
    const wrapperId = videoId === 'local' ? 'local-video-wrapper' : `video-${videoId}`;
    switchSpotlightTo(wrapperId);
  }
}

// ============================================
// CUADRÍCULA AJUSTADA (mosaicos casi cuadrados, sin recortes de pantalla)
// ============================================

// Calcula columnas y tamaño de cada mosaico para que todos quepan en la pantalla del dispositivo
function ajustarCuadricula() {
  const grid = document.getElementById('videosGrid');
  if (!grid || grid.style.display === 'none') return;
  const total = grid.children.length;
  const ancho = grid.clientWidth, alto = grid.clientHeight;
  if (!total || !ancho || !alto) return;

  const margen = 8;
  const util = { w: ancho - margen * 2, h: alto - margen * 2 };
  const relacion = ancho >= alto ? 4 / 3 : 1;
  let mejor = { w: 0, h: 0, cols: 1 };
  for (let cols = 1; cols <= total; cols++) {
    const filas = Math.ceil(total / cols);
    const maxW = (util.w - margen * (cols - 1)) / cols;
    const maxH = (util.h - margen * (filas - 1)) / filas;
    const w = Math.min(maxW, maxH * relacion);
    if (w > mejor.w) mejor = { w, h: w / relacion, cols };
  }

  // Si no caben con un tamaño razonable, se mantiene el mínimo y la lista se desplaza
  const MINIMO = 120;
  if (mejor.w < MINIMO) {
    const w = Math.min(MINIMO, util.w);
    mejor = { w, h: w / relacion, cols: Math.max(1, Math.floor((util.w + margen) / (w + margen))) };
  }
  grid.style.setProperty('--cols', mejor.cols);
  grid.style.setProperty('--tile-w', `${Math.floor(mejor.w)}px`);
  grid.style.setProperty('--tile-h', `${Math.floor(mejor.h)}px`);
}

let _vistaAjustada = false;

function iniciarVistaAjustada() {
  if (_vistaAjustada) return;
  const grid = document.getElementById('videosGrid');
  const sala = document.getElementById('videoConference');
  if (!grid || !sala) return;
  _vistaAjustada = true;

  if (window.ResizeObserver) new ResizeObserver(ajustarCuadricula).observe(grid);
  new MutationObserver(ajustarCuadricula).observe(grid, { childList: true });
  window.addEventListener('resize', () => { ajustarCuadricula(); evaluarSugerenciaGiro(); });
  window.addEventListener('orientationchange', () => setTimeout(() => { ajustarCuadricula(); evaluarSugerenciaGiro(); }, 300));

  // Cualquier toque, movimiento o tecla muestra los controles; se ocultan tras 3 s sin uso
  ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'].forEach(evento => {
    sala.addEventListener(evento, mostrarControles, { passive: true });
  });
  ['.top-bar', '.bottom-controls'].forEach(selector => {
    const barra = sala.querySelector(selector);
    if (!barra) return;
    barra.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') _controlesBajoCursor = true; });
    barra.addEventListener('pointerleave', () => { _controlesBajoCursor = false; mostrarControles(); });
  });
  ajustarCuadricula();
}

// ============================================
// CONTROLES QUE SE OCULTAN SOLOS
// ============================================

const OCULTAR_CONTROLES_MS = 3000;
let _temporizadorControles = null;
let _controlesBajoCursor = false;

function controlesEnUso() {
  const panel = document.getElementById('sidePanel');
  const reacciones = document.getElementById('reactionsPanel');
  const flotante = document.querySelector('.participants-floating.show');
  const activo = document.activeElement;
  return _controlesBajoCursor || viewOptionsOpen ||
    (panel && panel.classList.contains('open')) ||
    (reacciones && reacciones.style.display !== 'none' && reacciones.style.display !== '') ||
    !!flotante ||
    (activo && /^(INPUT|TEXTAREA|SELECT)$/.test(activo.tagName));
}

function mostrarControles() {
  const sala = document.getElementById('videoConference');
  if (!sala) return;
  sala.classList.remove('chrome-hidden');
  clearTimeout(_temporizadorControles);
  _temporizadorControles = setTimeout(ocultarControles, OCULTAR_CONTROLES_MS);
}

function ocultarControles() {
  const sala = document.getElementById('videoConference');
  if (!sala || sala.style.display === 'none') return;
  if (controlesEnUso()) {
    _temporizadorControles = setTimeout(ocultarControles, OCULTAR_CONTROLES_MS);
    return;
  }
  sala.classList.add('chrome-hidden');
}

// ============================================
// PANTALLA COMPARTIDA
// ============================================

const _pantallasCompartidas = new Set(); // 'local' | socketId
let _pinPendiente = null;                // quien comparte pero aún no tiene video en pantalla
let _antesDePantalla = null;             // vista que había antes de enfocar la pantalla compartida

function envolturaDe(id) {
  return document.getElementById(id === 'local' ? 'local-video-wrapper' : `video-${id}`);
}

function marcarPantalla(id, activa) {
  if (activa) _pantallasCompartidas.add(id); else _pantallasCompartidas.delete(id);
  const envoltura = envolturaDe(id);
  if (envoltura) envoltura.classList.toggle('screen-share', activa);
}

// Pasa al centro a quien comparte; si ya hay una vista enfocada, la reemplaza
function pinVideoDePantalla(id) {
  if (!_antesDePantalla) _antesDePantalla = { layout: currentLayout, pinned: pinnedVideoId };
  if (currentLayout !== 'grid') exitSpotlightMode();
  setLayoutMode('spotlight', id);
  _giroDescartado = false;
  evaluarSugerenciaGiro();
}

function pantallaCompartida(socketId, activa) {
  marcarPantalla(socketId, activa);
  if (activa) {
    if (envolturaDe(socketId)) pinVideoDePantalla(socketId);
    else _pinPendiente = socketId;
    return;
  }
  if (_pinPendiente === socketId) _pinPendiente = null;
  if (pinnedVideoId !== socketId || !_antesDePantalla) {
    if (!_pantallasCompartidas.size) _antesDePantalla = null;
    evaluarSugerenciaGiro();
    return;
  }
  const antes = _antesDePantalla;
  _antesDePantalla = null;
  if (antes.layout === 'grid') exitSpotlightMode();
  else {
    exitSpotlightMode();
    setLayoutMode(antes.layout, antes.layout === 'spotlight' ? antes.pinned : null);
  }
  evaluarSugerenciaGiro();
}

// Al compartir, se prioriza la nitidez y un ancho de banda mayor para que el texto sea legible
async function ajustarEnvioPantalla(esPantalla) {
  await Promise.all([...peerConnections.values()].map(async pc => {
    const emisor = pc.getSenders().find(s => s.track && s.track.kind === 'video');
    if (!emisor) return;
    try {
      const parametros = emisor.getParameters();
      if (!parametros.encodings || !parametros.encodings.length) parametros.encodings = [{}];
      parametros.encodings[0].maxBitrate = esPantalla ? 1500000 : topeBitrateVideo();
      parametros.degradationPreference = esPantalla ? 'maintain-resolution' : 'balanced';
      await emisor.setParameters(parametros);
    } catch (err) {
      console.warn('No se pudo ajustar la calidad de envío:', err.message);
    }
  }));
}

async function ajustarBitrateEmisor(pc) {
  const emisor = pc.getSenders().find(s => s.track && s.track.kind === 'video');
  if (!emisor || !emisor.getParameters) return;
  const parametros = emisor.getParameters();
  if (!parametros.encodings || !parametros.encodings.length) parametros.encodings = [{}];
  parametros.encodings[0].maxBitrate = topeBitrateVideo();
  parametros.degradationPreference = 'balanced';
  try {
    await emisor.setParameters(parametros);
  } catch (err) {
    console.warn('No se pudo fijar el bitrate inicial:', err.message);
  }
}

// ============================================
// SUGERENCIA: GIRAR EL CELULAR PARA PANTALLAS MUY ANCHAS
// ============================================

let _giroDescartado = false;
let _temporizadorGiro = null;

function ocultarSugerenciaGiro() {
  clearTimeout(_temporizadorGiro);
  _temporizadorGiro = null;
  const aviso = document.getElementById('rotateHint');
  if (aviso) aviso.style.display = 'none';
}

function cerrarSugerenciaGiro() {
  _giroDescartado = true;
  ocultarSugerenciaGiro();
}

function evaluarSugerenciaGiro() {
  const aviso = document.getElementById('rotateHint');
  if (!aviso) return;
  const vertical = window.innerHeight > window.innerWidth;
  if (!vertical) {
    _giroDescartado = false;
    ocultarSugerenciaGiro();
    return;
  }
  const tactil = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const enfocada = pinnedVideoId && pinnedVideoId !== 'local' && _pantallasCompartidas.has(pinnedVideoId) ? envolturaDe(pinnedVideoId) : null;
  const video = enfocada ? enfocada.querySelector('video') : null;
  const ancha = !!video && video.videoWidth > 0 && video.videoWidth / video.videoHeight >= 1.4;
  if (!tactil || !ancha) {
    ocultarSugerenciaGiro();
    return;
  }
  if (_giroDescartado || aviso.style.display === 'flex') return;
  aviso.style.display = 'flex';
  _temporizadorGiro = setTimeout(() => { _giroDescartado = true; ocultarSugerenciaGiro(); }, 9000);
}

// En Android se puede bloquear en horizontal desde pantalla completa; en iPhone hay que girarlo a mano
async function girarAHorizontal() {
  cerrarSugerenciaGiro();
  try {
    const sala = document.getElementById('videoConference');
    if (!document.fullscreenElement) await sala.requestFullscreen();
    await screen.orientation.lock('landscape');
  } catch (err) {
    showNotification('Gira tu celular de lado para ver la pantalla completa');
  }
}

// ============================================
// PANTALLA COMPLETA
// ============================================

function toggleFullscreen() {
  const videoConference = document.getElementById('videoConference');
  const icon = document.getElementById('fullscreenIcon');
  const text = document.getElementById('fullscreenText');

  const isFullNow = document.fullscreenElement || document.webkitFullscreenElement;

  if (!isFullNow) {
    const reqFS = videoConference.requestFullscreen || videoConference.webkitRequestFullscreen;
    if (reqFS) {
      reqFS.call(videoConference).catch(() => {
        // Fallback iOS (no soporta Fullscreen API)
        _applyPseudoFullscreen(true);
      });
    } else {
      _applyPseudoFullscreen(true);
    }
  } else {
    const exitFS = document.exitFullscreen || document.webkitExitFullscreen;
    if (exitFS) exitFS.call(document);
    _applyPseudoFullscreen(false);
  }
}

function _applyPseudoFullscreen(active) {
  const videoConference = document.getElementById('videoConference');
  const icon = document.getElementById('fullscreenIcon');
  const text = document.getElementById('fullscreenText');
  if (!videoConference) return;
  videoConference.classList.toggle('pseudo-fullscreen', active);
  document.body.style.overflow = active ? 'hidden' : '';
  if (icon) icon.className = active ? 'fas fa-compress' : 'fas fa-expand';
  if (text) text.textContent = active ? 'Salir de pantalla completa' : 'Pantalla completa';
}

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    _applyPseudoFullscreen(false);
  } else {
    const icon = document.getElementById('fullscreenIcon');
    const text = document.getElementById('fullscreenText');
    if (icon) icon.className = 'fas fa-compress';
    if (text) text.textContent = 'Salir de pantalla completa';
  }
});

// ============================================
// ROTACIÓN DE PANTALLA (móvil)
// ============================================

async function toggleRotation() {
  const rotText = document.getElementById('rotationText');
  const rotIcon = document.getElementById('rotationIcon');
  try {
    const currentType = screen.orientation ? screen.orientation.type : '';
    if (currentType.includes('portrait') || currentType === '') {
      await screen.orientation.lock('landscape');
      if (rotText) rotText.textContent = 'Girar a vertical';
      if (rotIcon) rotIcon.className = 'fas fa-mobile-alt';
      showNotification('📱 Pantalla bloqueada en horizontal');
    } else {
      await screen.orientation.lock('portrait');
      if (rotText) rotText.textContent = 'Girar a horizontal';
      if (rotIcon) rotIcon.className = 'fas fa-sync-alt';
      showNotification('📱 Pantalla bloqueada en vertical');
    }
  } catch (err) {
    showNotification('💡 Gira el dispositivo manualmente y bloquea la rotación desde ajustes');
  }
}

// ============================================
// INDICADOR DE QUIÉN HABLA (Audio Level)
// ============================================

let _audioContext = null;
let _localSpeaking = false;

function setupAudioLevelDetection(stream) {
  try {
    _audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = _audioContext.createAnalyser();
    analyser.fftSize = 256;
    const source = _audioContext.createMediaStreamSource(stream);
    source.connect(analyser);
    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    function detectLevel() {
      if (!localStream) return; // Stream cerrado, detener
      analyser.getByteFrequencyData(dataArray);
      const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
      const speaking = avg > 18; // umbral calibrado

      if (speaking !== _localSpeaking) {
        _localSpeaking = speaking;
        // Borde verde en nuestro propio video
        const wrapper = document.getElementById('local-video-wrapper');
        if (wrapper) {
          wrapper.style.boxShadow = speaking ? '0 0 0 3px #4CAF50, 0 4px 15px rgba(76,175,80,0.4)' : '';
          wrapper.style.transition = 'box-shadow 0.15s ease';
        }
      }
      requestAnimationFrame(detectLevel);
    }
    detectLevel();
  } catch (err) {
    console.warn('Audio level detection no disponible:', err);
  }
}

// Indicador de quién habla en los demás participantes: se calcula aquí con el audio recibido,
// así no se envía ningún dato extra por la red.
const _analisisVoz = new Map(); // socketId -> { analizador, datos, hablando }
let _contextoVoz = null;
let _temporizadorVoz = null;

function iniciarAnalisisVoz(socketId, stream) {
  if (_analisisVoz.has(socketId) || !stream || stream.getAudioTracks().length === 0) return;
  try {
    _contextoVoz = _contextoVoz || new (window.AudioContext || window.webkitAudioContext)();
    const analizador = _contextoVoz.createAnalyser();
    analizador.fftSize = 256;
    _contextoVoz.createMediaStreamSource(stream).connect(analizador);
    _analisisVoz.set(socketId, { analizador, datos: new Uint8Array(analizador.frequencyBinCount), hablando: false });
    if (!_temporizadorVoz) {
      _temporizadorVoz = setInterval(() => {
        _analisisVoz.forEach((info, id) => {
          info.analizador.getByteFrequencyData(info.datos);
          const promedio = info.datos.reduce((a, b) => a + b, 0) / info.datos.length;
          const hablando = promedio > 18;
          if (hablando === info.hablando) return;
          info.hablando = hablando;
          const marco = document.getElementById(`video-${id}`);
          if (marco) {
            marco.style.boxShadow = hablando ? '0 0 0 3px #4CAF50, 0 4px 15px rgba(76,175,80,0.4)' : '';
            marco.style.transition = 'box-shadow 0.2s ease';
          }
        });
      }, 250);
    }
  } catch (err) {
    console.warn('No se pudo analizar la voz de', socketId, err.message);
  }
}

function detenerAnalisisVoz(socketId) {
  _analisisVoz.delete(socketId);
  if (_analisisVoz.size === 0 && _temporizadorVoz) {
    clearInterval(_temporizadorVoz);
    _temporizadorVoz = null;
  }
}

function detenerTodoElAnalisisDeVoz() {
  _analisisVoz.clear();
  clearInterval(_temporizadorVoz);
  _temporizadorVoz = null;
  if (_contextoVoz) { _contextoVoz.close().catch(() => {}); _contextoVoz = null; }
  if (_audioContext) { _audioContext.close().catch(() => {}); _audioContext = null; }
}

// ============================================
// MONITOREO DE CALIDAD DE RED
// ============================================

function _startQualityMonitoring() {
  if (_qualityInterval) return; // ya activo
  _qualityInterval = setInterval(async () => {
    for (const [socketId, pc] of peerConnections) {
      if (pc.connectionState !== 'connected') continue;
      try {
        const stats = await pc.getStats();
        let ping = 0, packetLoss = 0, quality = 'good';

        stats.forEach(report => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            ping = report.currentRoundTripTime ? Math.round(report.currentRoundTripTime * 1000) : 0;
          }
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            packetLoss = report.packetsLost || 0;
          }
        });

        if (ping > 300 || packetLoss > 10) quality = 'poor';
        else if (ping > 150 || packetLoss > 5) quality = 'fair';

        // Actualizar badge visual en el video
        const wrapper = document.getElementById(`video-${socketId}`);
        if (wrapper) {
          const badge = wrapper.querySelector('.connection-quality');
          if (badge) {
            const colors = { good: '#4CAF50', fair: '#FFC107', poor: '#F44336' };
            badge.innerHTML = `<i class="fas fa-signal" style="color:${colors[quality]};"></i>`;
            badge.title = `Ping: ${ping}ms | Pérdida: ${packetLoss} paquetes`;
          }
        }

        // Adaptar calidad de video según red (solo si bitrate disponible)
        await _adjustVideoQuality(pc, socketId, ping);
      } catch (e) { /* pc cerrado */ }
    }

    // Detener si no hay conexiones
    if (peerConnections.size === 0) {
      clearInterval(_qualityInterval);
      _qualityInterval = null;
    }
  }, 5000); // cada 5 segundos
}

// ============================================
// CALIDAD DE VIDEO ADAPTATIVA
// ============================================

async function _adjustVideoQuality(pc, socketId, pingMs) {
  try {
    const videoSender = pc.getSenders().find(s => s.track?.kind === 'video');
    if (!videoSender) return;
    const params = videoSender.getParameters();
    if (!params.encodings || params.encodings.length === 0) return;

    const enc = params.encodings[0];
    if (pingMs > 400) {
      // Red muy lenta: 180p, 150kbps
      enc.maxBitrate = 150000;
      enc.scaleResolutionDownBy = 4;
    } else if (pingMs > 200) {
      // Red media: 360p, 400kbps
      enc.maxBitrate = 400000;
      enc.scaleResolutionDownBy = 2;
    } else {
      enc.maxBitrate = Math.min(topeBitrateVideo(), 900000);
      enc.scaleResolutionDownBy = _authInfo.isStaff && peerConnections.size >= 20 ? 1.35 : 1;
    }
    await videoSender.setParameters(params);
  } catch (e) { /* no soportado en este navegador */ }
}

// ============================================
// GRABACIÓN DE CLASES
// ============================================

async function toggleRecording() {
  if (!_authInfo.isStaff) {
    showNotification('Solo el docente puede grabar la clase');
    return;
  }
  if (!isRecording) {
    await _startRecording();
  } else {
    _stopRecording();
  }
}

async function _startRecording() {
  try {
    // Verificar soporte del navegador
    const testCanvas = document.createElement('canvas');
    if (typeof testCanvas.captureStream !== 'function') {
      showNotification('❌ Tu navegador no soporta grabación. Usa Chrome, Edge o Firefox.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      showNotification('❌ MediaRecorder no disponible en este navegador.');
      return;
    }

    // Crear canvas principal de grabación
    _recordingCanvas = document.createElement('canvas');
    _recordingCanvas.width = 1920;
    _recordingCanvas.height = 1080;
    const ctx = _recordingCanvas.getContext('2d');
    const canvasStream = _recordingCanvas.captureStream(20);

    // --- Mezclar audio local + remoto con AudioContext ---
    _recordingAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const audioDest = _recordingAudioCtx.createMediaStreamDestination();

    // Audio local
    if (localStream && localStream.getAudioTracks().length > 0) {
      try {
        const localSrc = _recordingAudioCtx.createMediaStreamSource(localStream);
        localSrc.connect(audioDest);
      } catch (e) { console.warn('Audio local no disponible para grabación', e); }
    }

    // Audio remoto: se mezcla el de todos los participantes, incluidos los que entren durante la grabación
    const _audiosGrabados = new Set();
    const conectarAudiosGrabacion = () => {
      if (!_recordingAudioCtx) return;
      document.querySelectorAll('#videosGrid video, #spotlightArea video, #thumbnailsStrip video').forEach(videoEl => {
        const flujo = videoEl.srcObject;
        if (!flujo || flujo === localStream || flujo === screenStream || _audiosGrabados.has(flujo.id)) return;
        if (flujo.getAudioTracks().length === 0) return;
        try {
          _recordingAudioCtx.createMediaStreamSource(flujo).connect(audioDest);
          _audiosGrabados.add(flujo.id);
        } catch (e) { /* ignorar elementos sin audio */ }
      });
    };
    conectarAudiosGrabacion();
    const relojAudios = setInterval(() => { if (isRecording) conectarAudiosGrabacion(); else clearInterval(relojAudios); }, 1000);

    // Añadir audio mezclado al stream del canvas
    audioDest.stream.getAudioTracks().forEach(track => canvasStream.addTrack(track));

    // IMPORTANTE: establecer isRecording = true ANTES de llamar drawFrame()
    // Si se hace después, drawFrame() sale inmediatamente por el guard "if (!isRecording) return"
    isRecording = true;

    // La grabación muestra a quien da la clase en pantalla completa (su cámara o la pantalla que comparte);
    // quienes hablan aparecen como recuadros flotantes mientras lo hacen.
    const ultimaVoz = new Map(); // id -> última vez que se le oyó hablar
    const MAX_FLOTANTES = 3;

    function dibujarAjustado(video, x, y, w, h) {
      const vw = video.videoWidth || w, vh = video.videoHeight || h;
      const escala = Math.min(w / vw, h / vh);
      const dw = vw * escala, dh = vh * escala;
      ctx.drawImage(video, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    }

    function etiqueta(texto, x, y, tam) {
      ctx.font = `600 ${tam}px sans-serif`;
      const ancho = ctx.measureText(texto).width + tam;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x, y - tam * 1.5, ancho, tam * 1.5);
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(texto, x + tam / 2, y - tam * 0.75);
    }

    function candidatosGrabacion() {
      const lista = [];
      const local = document.querySelector('#local-video-wrapper video');
      if (local) lista.push({ id: 'local', video: local, nombre: currentUserName, personal: _authInfo.isStaff, pantalla: isScreenSharing });
      peerConnections.forEach((pc, id) => {
        const video = document.querySelector(`#video-${id} video`);
        const datos = participants.get(id) || {};
        if (video) lista.push({ id, video, nombre: datos.userName || 'Participante', personal: !!datos.isAdmin, pantalla: _pantallasCompartidas.has(id) });
      });
      return lista;
    }

    function elegirPrincipal(lista) {
      return lista.find(c => c.pantalla && c.personal) ||
        lista.find(c => c.pantalla) ||
        lista.find(c => c.personal && c.id === pinnedVideoId) ||
        lista.find(c => c.personal && c.id !== 'local') ||
        lista.find(c => c.personal) ||
        lista.find(c => c.id === pinnedVideoId) ||
        lista[0] || null;
    }

    function hablando(id) {
      if (id === 'local') return _localSpeaking && !isAudioMuted;
      const info = _analisisVoz.get(id);
      return !!(info && info.hablando);
    }

    // Se detiene el bucle con setInterval (no requestAnimationFrame) para que siga grabando con la pestaña en segundo plano
    function drawFrame() {
      if (!isRecording) return;
      const W = _recordingCanvas.width, H = _recordingCanvas.height;
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, W, H);

      const lista = candidatosGrabacion();
      const principal = elegirPrincipal(lista);
      if (principal) {
        const listo = principal.video.readyState >= 2 && principal.video.videoWidth > 0;
        if (listo) {
          try { dibujarAjustado(principal.video, 0, 0, W, H); } catch (e) { /* frame no disponible */ }
        } else {
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '600 48px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(principal.nombre, W / 2, H / 2);
          ctx.textAlign = 'left';
        }
        if (!principal.pantalla) etiqueta(principal.nombre, 24, H - 24, 26);

        const ahora = Date.now();
        lista.forEach(c => { if (c !== principal && hablando(c.id)) ultimaVoz.set(c.id, ahora); });
        const activos = lista
          .filter(c => c !== principal && ahora - (ultimaVoz.get(c.id) || 0) < 1500 && c.video.readyState >= 2 && c.video.videoWidth > 0)
          .sort((a, b) => ultimaVoz.get(b.id) - ultimaVoz.get(a.id))
          .slice(0, MAX_FLOTANTES);
        const fw = Math.round(W * 0.17), fh = Math.round(fw * 9 / 16), margen = 20;
        activos.forEach((c, i) => {
          const x = W - margen - fw, y = H - margen - (i + 1) * fh - i * 12;
          ctx.save();
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(x, y, fw, fh, 12) : ctx.rect(x, y, fw, fh);
          ctx.clip();
          ctx.fillStyle = '#000';
          ctx.fillRect(x, y, fw, fh);
          try { dibujarAjustado(c.video, x, y, fw, fh); } catch (e) { /* sin frame */ }
          ctx.restore();
          ctx.strokeStyle = '#4CAF50';
          ctx.lineWidth = 4;
          ctx.strokeRect(x, y, fw, fh);
          etiqueta(c.nombre, x, y + fh, 16);
        });
      }
    }
    const relojDibujo = setInterval(() => { if (isRecording) drawFrame(); else clearInterval(relojDibujo); }, 1000 / 20);
    drawFrame();

    // Seleccionar el mejor codec disponible
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      .find(t => MediaRecorder.isTypeSupported(t)) || '';

    _recordedChunks = [];
    mediaRecorder = new MediaRecorder(canvasStream, mimeType ? { mimeType, videoBitsPerSecond: 4000000 } : { videoBitsPerSecond: 4000000 });
    mediaRecorder.ondataavailable = e => { if (e.data && e.data.size > 0) _recordedChunks.push(e.data); };
    mediaRecorder.onerror = (e) => {
      console.error('Error en MediaRecorder:', e);
      showNotification('❌ Error durante la grabación: ' + (e.error?.message || e));
      _stopRecording();
    };
    mediaRecorder.onstop = () => {
      // Limpiar AudioContext
      if (_recordingAudioCtx) {
        _recordingAudioCtx.close().catch(() => {});
        _recordingAudioCtx = null;
      }

      if (_recordedChunks.length === 0) {
        showNotification('⚠️ La grabación estaba vacía, no se guardó nada.');
        return;
      }

      const blob = new Blob(_recordedChunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `clase-${new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Revocar DESPUÉS de un tiempo prudencial para que el navegador inicie la descarga
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showNotification('✅ Grabación guardada en tu dispositivo');
    };

    mediaRecorder.start(1000); // chunk cada segundo

    // Todos los participantes ven el aviso de grabación
    socket.emit('recording-state', { recording: true });
    actualizarAvisoGrabacion();

    const btn = document.getElementById('recordBtn');
    if (btn) {
      btn.style.background = '#f44336';
      btn.title = 'Detener grabación';
      btn.innerHTML = '<i class="fas fa-stop"></i>';
    }
    showNotification('🔴 Grabación iniciada');
    if (navigator.vibrate) navigator.vibrate([50, 30, 50]);
  } catch (err) {
    isRecording = false; // Resetear el flag si algo falló al iniciar
    if (_recordingAudioCtx) { _recordingAudioCtx.close().catch(() => {}); _recordingAudioCtx = null; }
    console.error('Error iniciando grabación:', err);
    showNotification('❌ No se pudo iniciar la grabación: ' + (err.message || err));
  }
}

function _stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  isRecording = false;
  _recordingCanvas = null;
  // _recordingAudioCtx se cierra en el onstop del MediaRecorder
  if (socket && socket.connected) socket.emit('recording-state', { recording: false });
  actualizarAvisoGrabacion();

  const btn = document.getElementById('recordBtn');
  if (btn) {
    btn.style.background = '#757575';
    btn.title = 'Grabar clase';
    btn.innerHTML = '<i class="fas fa-circle"></i>';
  }
  showNotification('⏹️ Grabación detenida. Descargando archivo...');
}
