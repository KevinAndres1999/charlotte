# Videoconferencias - ECE Charlotte

Las clases en vivo funcionan **sin servidor propio**: todo corre en Firebase (Firestore) y Netlify, ambos con plan gratuito.

## Cómo funciona

| Pieza | Dónde vive | Para qué |
| --- | --- | --- |
| Video y audio | WebRTC directo entre navegadores (malla) | Cada participante envía su cámara a los demás |
| Señalización, presencia, chat, moderación, asistencia | Firestore, colección `videoRooms` | Reemplaza al antiguo servidor Socket.io de Render |
| Credenciales TURN | `netlify/functions/ice-servers.js` | Permite conectar a quien está detrás de redes restrictivas |
| Permisos | `firestore.rules` (bloque `videoRooms`) | Solo ven y entran las personas del programa, sede y horario de la sala |

Archivos principales: `videoconferencia.html`, `js/webrtc-client.js`, `js/video/signaling.js`, `js/video/gestion-salas.js`, `js/video/video-utils.js`.

## Quién hace qué

- **Admin / docente**: crea salas (programa, sedes, horarios, fecha, capacidad 2-30), copia el enlace, finaliza, reabre, borra y descarga la asistencia (CSV). Desde el panel admin o desde `videoconferencia.html` > "Gestionar mis salas". Los docentes tienen un botón "Videoconferencia" en su portal.
- **Estudiante**: ve en su portal las salas de su programa, sede y horario; entra por un lobby donde elige cámara y micrófono.
- Solo el personal puede silenciar, expulsar, grabar (se avisa a todos) y terminar la clase.

## Configurar TURN (recomendado)

Sin TURN algunas redes (datos móviles, firewalls) no conectan. La función usa, en este orden:

1. **Metered** (gratis, 20 GB/mes): crea una cuenta en metered.ca y define en Netlify las variables `METERED_DOMAIN` y `METERED_API_KEY`.
2. Tu propio servidor: `TURN_URLS` (separadas por coma), `TURN_USERNAME`, `TURN_CREDENTIAL`.
3. Respaldo público (Open Relay): funciona sin configurar, pero su cupo es compartido.

```powershell
netlify env:set METERED_DOMAIN tu-app.metered.live
netlify env:set METERED_API_KEY tu_clave
netlify deploy --prod
```

## Límites

- Malla WebRTC: con más de 8 personas con cámara la calidad baja; la capacidad recomendada es 12. Para clases más grandes habría que usar un SFU (LiveKit, Jitsi).
- Firestore gratuito: ~50 000 lecturas/día. La presencia late cada 45 s y las señales se borran tras leerse.
- La asistencia la reporta el navegador de cada participante (no es a prueba de manipulación).

## Pruebas

```powershell
node --test tests/video-signaling.test.cjs tests/video-utils.test.cjs tests/ice-servers.test.cjs
node scripts/probar-reglas-video.cjs   # valida firestore.rules con el motor de Google (requiere cuenta de servicio)
```

## Servidor Express (`server.js`)

Ya no gestiona videoconferencias (se quitaron Socket.io y `/api/rooms`). Render no es necesario para esta función.
