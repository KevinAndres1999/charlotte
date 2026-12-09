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

En administración, selecciona el archivo en el formulario de Materiales y publica después de elegir programa, horarios y sedes. El archivo se guarda en Firebase Storage y los datos en Firestore; los enlaces publicados anteriormente siguen disponibles. Al eliminar un material subido se elimina también su archivo.

En el portal del estudiante, los PDF, videos e imágenes subidos se pueden visualizar en la plataforma. Los demás archivos se abren o descargan desde su tarjeta; si el navegador no muestra una vista previa, se puede abrir el archivo en otra pestaña.

Firebase Storage debe estar habilitado y las reglas de `storage.rules` desplegadas. Las reglas actuales permiten la lectura pública de los archivos de materiales y la escritura a cualquier usuario autenticado; los enlaces de descarga pueden compartirse. No subas contenido confidencial con esta configuración.

#### Preparación de OAuth de Google Drive

El panel de Materiales incluye **Conectar Google Drive** y **Comprobar conexión**. Esta etapa guarda la autorización del propietario en el servidor; todavía no cambia la subida de archivos de Firebase Storage a Drive ni sincroniza permisos de estudiantes.

1. Habilita Google Drive API y configura Google Auth Platform en el proyecto del cliente OAuth.
2. Usa el permiso `https://www.googleapis.com/auth/drive.file`, sin permisos generales sobre todo Drive.
3. En el cliente web, configura el origen `https://cursoscharlotte.com` y la URI de redireccionamiento exacta `https://cursoscharlotte.com/.netlify/functions/drive-oauth`.
4. En Netlify, configura `DRIVE_OAUTH_CLIENT_SECRET` como variable privada para Functions. Las funciones también necesitan `FIREBASE_API_KEY` y `FIREBASE_PROJECT_ID`, igual que la guía de proyectos. No guardes el secreto en Git, HTML, Firestore ni en el navegador.
5. Despliega y entra con un administrador de Firebase cuyo correo esté verificado. Conecta la cuenta propietaria de Drive y acepta el permiso. Usa **Comprobar conexión** para verificar que se puede renovar la autorización.

El cliente OAuth está fijado en la función `netlify/functions/drive-oauth.mjs`. La función usa la API moderna de Netlify para acceder al almacén privado con consistencia fuerte. El flujo usa estado de un solo uso, cookie HttpOnly y PKCE. El refresh token se cifra con una clave derivada del secreto OAuth y se guarda en un almacén privado y persistente de Netlify Blobs, no entre los archivos publicados. Cambiar el secreto requiere volver a conectar. Solo se permite renovar la cuenta propietaria original para no perder la gestión de sus archivos.

Mientras la aplicación OAuth externa esté en modo **Prueba**, Google suele expirar la autorización offline a los siete días para este permiso. Completa la preparación para producción en Google antes de depender de una sincronización desatendida; si se revoca o expira, habrá que reconectar. Netlify Blobs y Functions están sujetos a las cuotas del plan de Netlify.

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
