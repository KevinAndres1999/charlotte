$content = Get-Content 'responder-evaluacion.html' -Raw

$content = $content -replace 'Responder Cuestionario \| Charlotte', 'Responder Evaluación | Charlotte'
$content = $content -replace 'fa-question-circle', 'fa-clipboard-check'
$content = $content -replace 'Responder Cuestionario', 'Responder Evaluación'
$content = $content -replace 'Cargando cuestionario...', 'Cargando evaluación...'
$content = $content -replace 'ID de cuestionario no proporcionado', 'ID de evaluación no proporcionado'
$content = $content -replace 'Cuestionario no encontrado', 'Evaluación no encontrada'
$content = $content -replace 'Error al cargar el cuestionario', 'Error al cargar la evaluación'
$content = $content -replace 'Este cuestionario ha expirado', 'Esta evaluación ha expirado'
$content = $content -replace 'Información del Cuestionario', 'Información de la Evaluación'
$content = $content -replace 'responder-cuestionario.html', 'responder-evaluacion.html'
$content = $content -replace 'respuestasCuestionarios', 'respuestasEvaluaciones'
$content = $content -replace 'cuestionarioId', 'evaluacionId'
$content = $content -replace 'cuestionarioInfo', 'evaluacionInfo'
$content = $content -replace [regex]::Escape("collection(db, 'cuestionarios'"), "collection(db, 'evaluaciones'"
$content = $content -replace [regex]::Escape("addDoc(collection(db, 'respuestasCuestionarios'"), "addDoc(collection(db, 'respuestasEvaluaciones'"
$content = $content -replace [regex]::Escape("setDoc(doc(db, 'respuestasCuestionarios'"), "setDoc(doc(db, 'respuestasEvaluaciones'"
$content = $content -replace 'otorgarPuntosCuestionario', 'otorgarPuntosEvaluacion'
$content = $content -replace 'puntosCuestionario', 'puntosEvaluacion'
$content = $content -replace 'confirmarEnvioCuestionario', 'confirmarEnvioEvaluacion'
$content = $content -replace 'window.confirmarEnvioCuestionario', 'window.confirmarEnvioEvaluacion'
$content = $content -replace 'cuestionario como calificado', 'evaluación como calificada'
$content = $content -replace 'Revisión de tu desempeño en el cuestionario', 'Revisión de tu desempeño en la evaluación'
$content = $content -replace 'el cuestionario', 'la evaluación'
$content = $content -replace 'del cuestionario', 'de la evaluación'
$content = $content -replace 'tu cuestionario', 'tu evaluación'
$content = $content -replace 'reintentosCuestionario', 'reintentosEvaluacion'
$content = $content -replace 'responder al cuestionario', 'responder a la evaluación'
$content = $content -replace 'Resolver cuestionario', 'Resolver evaluación'
$content = $content -replace 'puntosPorCuestionario', 'puntosPorEvaluacion'
$content = $content -replace 'volverAlCuestionario', 'volverAlEvaluacion'

Set-Content -Path 'responder-evaluacion.html' -Value $content -NoNewline
Write-Host 'Done replacing'
