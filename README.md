# 🎓 Charlotte - Plataforma Educativa

Plataforma educativa completa con Firebase backend, interfaces premium y sistema de gestión de contenido para cursos de Panadería y Belleza.

## ✨ Características

- **Panel Administrador**: Gestión completa de contenido educativo
- **Portal Estudiante**: Acceso intuitivo a materiales de estudio
- **Sistema de Evaluaciones**: Cuestionarios y evaluaciones con calificación automática
- **Gestión de Materiales**: PDFs, videos, documentos con metadatos
- **Interfaz Premium**: Diseño moderno con gradientes institucionales
- **Firebase Integration**: Base de datos en tiempo real
- **PWA**: Funcionalidad offline

## 🚀 Despliegue en Producción

### Netlify (Recomendado)

La aplicación está configurada para desplegarse automáticamente en Netlify:

1. **Importar proyecto** en [Netlify](https://netlify.com)
2. **Conectar repositorio**: `KevinAndres1999/charlotte`
3. **Configuración automática** desde `netlify.toml`
4. **Deploy automático** en cada push a `main`

### Despliegue Local

```bash
# Instalar dependencias
npm install

# Copiar .env.example a .env y configurar variables
cp .env.example .env

# Ejecutar servidor local
npm start
# o directamente
node server.js
```

## 📂 Estructura del Proyecto

```
├── index.html              # Página principal
├── admin.html              # Panel de administración
├── estudiante.html         # Portal del estudiante
├── login.html              # Página de login
├── registro.html           # Página de registro
├── styles.css              # Estilos globales
├── script.js               # Lógica del frontend
├── server.js               # Servidor Express + SQLite
├── sw.js                   # Service Worker (PWA)
├── pwa.js                  # Configuración PWA
├── manifest.json           # Manifiesto PWA
├── netlify.toml            # Configuración de Netlify
├── firebase.json           # Configuración de Firebase
├── firestore.rules         # Reglas de seguridad
├── .env.example            # Variables de entorno necesarias
├── components/             # Componentes reutilizables
└── cuestionarios y evaluaciones/  # Materiales de estudio
```

## 📚 Tecnologías

- **Frontend**: HTML5, CSS3, JavaScript ES6+
- **Backend**: Firebase Firestore + Express + SQLite
- **Hosting**: Netlify
- **Autenticación**: Firebase Auth
- **UI/UX**: Diseño responsive con gradientes premium

## 🎯 Funcionalidades

### Para Administradores
- ✅ Crear y gestionar clases, videos, actividades
- ✅ Construir cuestionarios y evaluaciones
- ✅ Subir materiales con metadatos (tipo, tamaño)
- ✅ Gestionar estudiantes y calificaciones
- ✅ Dashboard con estadísticas en tiempo real

### Para Estudiantes
- ✅ Acceder a contenido por programa
- ✅ Realizar evaluaciones con tiempo límite
- ✅ Descargar materiales de estudio
- ✅ Ver progreso y calificaciones
- ✅ Interfaz responsive y moderna

### Materiales

En administración, conecta Google Drive, selecciona el archivo en el formulario de Materiales y publica después de elegir programa, horarios y sedes. El navegador envía el archivo directamente al Drive conectado; Firestore guarda solamente la publicación y su asignación. No se necesita Firebase Storage para las nuevas cargas. Los archivos consumen la cuota de la cuenta de Google (normalmente 15 GB gratuitos compartidos con otros servicios de Google).

Los archivos nuevos permanecen **Restringidos** dentro de la carpeta privada creada por Charlotte. No compartas manualmente esa carpeta: la plataforma rechaza carpetas compartidas. Las funciones conceden permiso de lector por correo a estudiantes activos del programa, sede y horario asignados. Al eliminar una publicación desde administración también se elimina permanentemente su archivo de Drive; no se envía a la papelera.

En el portal del estudiante, los materiales de Drive se abren mediante su visor integrado. Cada estudiante debe iniciar sesión en Google con el mismo correo registrado en Charlotte; puede ser una cuenta de Google sin dirección Gmail. Si el navegador bloquea cookies de terceros o el visor no aparece, usa **Abrir archivo en otra pestaña**. Reenviar el enlace no concede acceso, pero un lector autorizado puede descargar, copiar o capturar el contenido.

La sincronización se intenta al publicar, puede ejecutarse con **Sincronizar permisos ahora** y se programa cada 15 minutos en producción mediante `drive-sync`. Procesa los cambios por lotes de hasta 20 permisos: con muchos alumnos puede requerir varias ejecuciones. Primero revoca permisos no autorizados de cada archivo y después añade lectores. Al retirar un alumno o cambiar su matrícula, el acceso anterior persiste hasta que una sincronización termine correctamente. Si falla Google, se agotan cuotas o caduca OAuth, la revocación también queda pendiente: revisa **Comprobar conexión**, los errores del botón de sincronización y los registros de Functions.

Si Google rechaza un destinatario (por ejemplo, un correo Outlook sin cuenta Google asociada), el error identifica ese correo y no bloquea los demás. Los intentos fallidos también consumen el límite del lote, y se rotan entre ejecuciones para continuar con los siguientes alumnos. El propietario del correo debe crear una cuenta de Google usando su dirección actual; no es necesario cambiarla por Gmail. No se envían invitaciones ni se cambia el archivo a público para sortear estos errores. El inicio de sesión de Google debe hacerse en otra pestaña: Google no permite mostrar su acceso dentro del visor integrado.

Los enlaces anteriores y los archivos antiguos de Firebase Storage siguen funcionando con sus permisos previos; no se migran ni se vuelven privados automáticamente. Los archivos antiguos de Storage pueden ser públicos: no los uses para contenido confidencial. Solo los archivos creados por esta integración se gestionan automáticamente.

#### Configuración de Google Drive

El panel de Materiales incluye **Conectar Google Drive**, **Comprobar conexión** y **Sincronizar permisos ahora**.

1. Habilita Google Drive API y configura Google Auth Platform en el proyecto del cliente OAuth.
2. Usa el permiso `https://www.googleapis.com/auth/drive.file`, sin permisos generales sobre todo Drive.
3. En el cliente web, configura el origen `https://cursoscharlotte.com` y la URI de redireccionamiento exacta `https://cursoscharlotte.com/.netlify/functions/drive-oauth`.
4. En Netlify, configura `DRIVE_OAUTH_CLIENT_SECRET` como variable privada para Functions. Las funciones también necesitan `FIREBASE_API_KEY` y `FIREBASE_PROJECT_ID`, igual que la guía de proyectos. No guardes el secreto en Git, HTML, Firestore ni en el navegador.
5. Despliega y entra con un administrador de Firebase cuyo correo esté verificado. Conecta la cuenta propietaria de Drive y acepta el permiso. Usa **Comprobar conexión** para verificar que se puede renovar la autorización.
6. Despliega también `firestore.rules`: solo administración puede cambiar la matrícula, el estado, el correo de los estudiantes y las publicaciones de materiales. Estas restricciones impiden que un estudiante se asigne acceso a otros grupos.

El cliente OAuth está fijado en la función `netlify/functions/drive-oauth.mjs`. La función usa la API moderna de Netlify para acceder al almacén privado con consistencia fuerte. El flujo usa estado de un solo uso, cookie HttpOnly y PKCE. El refresh token se cifra con una clave derivada del secreto OAuth y se guarda en un almacén privado y persistente de Netlify Blobs, no entre los archivos publicados. Cambiar el secreto requiere volver a conectar. Solo se permite renovar la cuenta propietaria original para no perder la gestión de sus archivos.

Las sesiones de carga se inician en el servidor con `Origin: https://cursoscharlotte.com`; ese origen debe coincidir con el navegador que envía el archivo. Antes de entregar la URL de carga, se comprueba el preflight CORS de Google para `PUT` y `Content-Type`. No se envían tokens OAuth al navegador ni se desactiva la seguridad CORS.

Mientras la aplicación OAuth externa esté en modo **Prueba**, Google suele expirar la autorización offline a los siete días para este permiso. Completa la preparación para producción en Google antes de depender de una sincronización desatendida; si se revoca o expira, habrá que reconectar. Netlify Blobs, Functions y Firestore están sujetos a las cuotas de sus planes; no son recursos ilimitados. Mientras existan materiales gestionados, cada revisión lee el padrón y las publicaciones; vigila las lecturas gratuitas de Firestore al crecer el número de estudiantes.

### Tareas y entregas con archivos privados

Se usan las secciones existentes **Actividades** y **Entregas**, con la misma cuenta de Drive conectada en Materiales. Al crear una actividad, administración puede adjuntar un archivo de hasta **25 MB**. El estudiante puede responder con texto, **un archivo de hasta 25 MB**, o ambos. Sin seleccionar un archivo nuevo, un reintento conserva el adjunto anterior.

Los archivos se guardan en una carpeta privada independiente, **Charlotte Tareas y Entregas (privadas)**. El enunciado se comparte solo con estudiantes activos asignados. Las respuestas son privadas: únicamente el autor y administración pueden abrirlas desde Charlotte; no se comparten con sus compañeros. Para subir archivos se requiere el correo verificado de Firebase; el botón **Verificar mi correo** permite enviar el enlace o actualizar la verificación. Para ver un archivo en Drive también se necesita una cuenta de Google asociada a ese correo. La carga no usa la cuota de Drive del estudiante, sino la de la cuenta conectada.

Desde **Respondidos**, el botón **Ver y calificar** abre el detalle completo de la entrega, incluidos el texto, los adjuntos actuales y los de intentos anteriores. Introduce la nota de 0 a 100 y el comentario y usa **Guardar calificación**. Volver regresa al listado de Respondidos, con las notas actualizadas. Cualquier respuesta con adjunto queda pendiente de revisión manual, aunque la actividad tenga rúbrica automática. Se conservan las notas y el historial de reintentos existentes. Una entrega calificada requiere que administración autorice otro intento.

El botón **Sincronizar permisos de tareas**, en el formulario de Actividades, y la función programada `drive-tareas-sync` revisan los permisos por lotes de hasta 20 operaciones, cada 15 minutos. Son independientes de la sincronización de Materiales. Las retiradas de acceso requieren una sincronización correcta y están sujetas a los mismos límites de Google, OAuth, Netlify y Firestore. No se borran automáticamente los archivos de entregas guardadas ni su historial al eliminar una actividad. Las cargas incompletas sin finalizar se limpian después de 24 horas; los archivos finalizados se conservan si no puede confirmarse si Firestore ya guardó la entrega.

Publica también `firestore.rules`: las entregas manuales solo pueden consultarse por su propietario o el personal docente autorizado; los estudiantes no pueden editar las asignaciones de actividades, entregas ajenas ni autorizarse reintentos. Despliega los scripts compartidos y ambas nuevas funciones junto con el sitio.

La validación de tareas usa las matrículas de `users` con rol o estado; los registros auxiliares que solo guardan puntos no invalidan una matrícula activa. Los duplicados con matrículas explícitamente inactivas siguen bloqueando el acceso y requieren revisión administrativa.

### Acceso a proyectos de cuentas antiguas

El identificador de Firebase Auth no siempre coincide con el documento de matrícula en `users`. Para estas cuentas, el acceso al proyecto y a su guía se verifica mediante `project_student_registry/{correo}`, mantenido exclusivamente por administración. Su `studentId` debe apuntar a un estudiante cuyo correo coincida con el correo verificado de Firebase. El estudiante solo puede consultar su propio registro, no modificarlo ni listar los de otros alumnos. Si falta ese registro, administración debe repararlo; no se asignan permisos a partir de la sesión del navegador ni de los registros de puntos.

### Calificaciones y ponderaciones

En administración, selecciona un programa en Calificaciones y usa los botones de cada módulo para configurar sus categorías y los pesos relativos de sus actividades. Las categorías suman 10 puntos; las actividades asignadas y ya disponibles sin calificar cuentan como cero. El promedio final incluye los cuatro módulos.

En actividades manuales, configura una rúbrica con una frase por línea. Cada frase completa encontrada en el texto aporta el mismo peso, sin distinguir mayúsculas ni tildes; esta coincidencia literal produce una nota provisional, no una evaluación semántica. En preguntas interactivas de escritura libre se configuran criterios equivalentes por pregunta. Las entregas con imágenes o sin criterios quedan pendientes de revisión en administración. Las notas históricas individuales no se recalifican automáticamente. En los reintentos se conserva la mejor nota automática, salvo que un nuevo intento con evaluación automática sustituye una nota revisada anterior; si el nuevo intento requiere evaluación manual, se conserva la nota anterior hasta su revisión.

Las notas manuales tienen prioridad. El botón **Auto** elimina la nota manual de actividades o evaluaciones de ese estudiante y vuelve a usar el cálculo automático. Al cambiar los pesos de las categorías, las notas manuales se muestran proporcionalmente respecto a su peso de origen, sin alterar los valores históricos guardados.

Las configuraciones nuevas se guardan en Firestore por programa y módulo. Para notas anteriores sin peso de origen, al guardar por primera vez se usa la configuración anterior del navegador administrador, si existe; de lo contrario se usa la distribución predeterminada (1, 2, 6, 1). Comprueba esa distribución antes de modificar pesos antiguos. Publica tanto el sitio como `firestore.rules` para habilitar esta función.

Las evaluaciones nuevas requieren un módulo. Las anteriores sin módulo deben asignarse desde Gestión de Evaluaciones; hasta entonces no se incluyen en el cálculo.

## 🔧 Configuración

1. **Firebase Setup**:
   - Crear proyecto en Firebase Console
   - Habilitar Firestore y Authentication
   - Configurar reglas de seguridad en `firestore.rules`

2. **Variables de Entorno**:
   - Copiar `.env.example` a `.env`
   - Configurar credenciales de Firebase
   - Configurar `JWT_SECRET` para el servidor

## 📞 Soporte

Para soporte técnico o preguntas sobre el despliegue, revisar la documentación en [DEPLOY-NETLIFY.md](deploy-netlify.md).

---

🚀 **¡Listo para revolucionar la educación!**
