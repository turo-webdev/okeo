# Walkthrough autenticado y rendimiento

Validación iniciada el 3 de diciembre de 2026 sobre el código publicado `ec78bd8`.

## Acceso comprobado

- Sesión existente de Safari en el workspace «okeo ai», confirmada con el Inbox y controles autenticados visibles. No se solicitaron ni exportaron contraseñas, cookies o tokens.
- Lecturas y navegación disponibles. Guardado se validará con registros claramente identificados como QA, sin enviar mensajes ni publicar campañas.
- No se ha confirmado un entorno con volumen representativo ni sesiones separadas de viewer/agent.

## Método de medición

El script [authenticated-read-benchmark.js](/Users/turom1/Developer/okeo/scripts/browser/authenticated-read-benchmark.js) se ejecuta en la consola de la sesión existente. Hace únicamente GET, un request a la vez, con HTTP cache no-store y 100 ms entre muestras. Registra una primera lectura por separado y 30 muestras posteriores por caso.

- p50/p95: rango más próximo sobre muestras exitosas; los errores se contabilizan aparte.
- Duración: desde fetch hasta recibir el cuerpo; espera a headers registrada por separado. Incluye red/autorización/servidor; excluye renderizado DOM e interacción humana.
- No-store no garantiza un Worker o una base de datos fríos. Los resultados describen este navegador, sesión, red y volumen de datos; no son un SLA ni una prueba de carga concurrente.
- Se exportan tiempos, tamaños, códigos HTTP y conteos. No se exportan cuerpos, IDs de registros ni credenciales.

## Walkthrough

| Área | Escenario | Estado | Evidencia / pendiente |
| --- | --- | --- | --- |
| Acceso | Abrir workspace con sesión existente | ✅ | Inbox autenticado visible en Safari |
| Inbox | Lista, hilo y contexto visibles | Parcial | Lista de cuatro conversaciones, historial, oportunidad y contexto cargados; faltan el recorrido completo y búsqueda |
| Comunidad | Comentarios/reseñas, estados y vacíos | Pendiente | Revisar filtros y límites del dataset |
| Content | Calendario, rango, medios y borradores | Pendiente | Guardado solo con registros QA |
| Ads | Campañas, Resultados, configuración y detalle | Pendiente | Sin lanzamiento de anuncios |
| IA | Ajustes, conocimiento y ROI | Pendiente | Separar datos históricos y consumo actual |
| Permisos | Owner/admin frente a agent/viewer | Parcial | Sesión actual; SQL automatizado previo cubre roles |
| Rendimiento | Lecturas API/SSR autenticadas | Parcial / bloqueado por conexión | 90 muestras verificadas sin errores; la corrida completa no se pudo recuperar |

Los resultados de navegación se registran por separado de los percentiles de respuestas. Una respuesta HTTP200 no demuestra que la pantalla haya terminado de renderizar ni que funcione un proveedor externo.

## Checkpoint de la ejecución

La API respondió HTTP200 con la sesión existente; se comprobaron cuatro conversaciones, una publicación y una fuente de conocimiento. Se recuperaron tres resúmenes de 30 muestras exitosas cada uno, conservados en [authenticated-read-results.partial.json](/Users/turom1/Developer/okeo/docs/authenticated-read-results.partial.json).

Los percentiles son **provisionales**: la pestaña estuvo en segundo plano durante parte de la corrida y el script inicial solo registraba visibilidad al terminar cada caso. La cola del navegador, el equipo y la red pueden influir. No se atribuye la cola lenta observada al servidor ni se usan estos números como p95 definitivo de UX.

El control de Safari dejó de responder; la alternativa de navegador y los resets de la conexión tampoco permitieron recuperar el recorrido. No se confirmó el cierre de la corrida completa. No se crearon registros QA, guardaron notas, enviaron mensajes ni publicaron contenidos/anuncios durante esta validación. El script tiene un máximo finito de lecturas y no contiene mutaciones.

**Para retomar:** restablecer el control del navegador de Codex, conservar la sesión existente de Okeo, recuperar `window.okeoReadBenchmark` si esa pestaña sigue abierta y repetir una corrida con visibilidad controlada. No hace falta compartir credenciales. Para volumen representativo se necesita un workspace con los datos de prueba correspondientes; la cuenta observada es pequeña y no acredita ese escenario. Las variantes de rol necesitan sesiones de prueba de agent/viewer si se quieren verificar también en UI.
