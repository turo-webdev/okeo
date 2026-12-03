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
| Rendimiento | Lecturas API/SSR autenticadas | Corrida recuperada / provisional | 330 muestras: 329 exitosas y un fallo en medios; falta repetición controlada |

Los resultados de navegación se registran por separado de los percentiles de respuestas. Una respuesta HTTP200 no demuestra que la pantalla haya terminado de renderizar ni que funcione un proveedor externo.

## Corrida recuperada al reintentar

Se recuperaron los once resúmenes y el registro de finalización de Safari: **330 muestras, 329 exitosas y un fallo en Content · medios SSR**. La corrida terminó sin cancelación entre las 16:15 y las 16:21 Ciudad de México del 3 de diciembre. Son 330 muestras posteriores a las lecturas iniciales y de descubrimiento; estas últimas no integran los percentiles. Evidencia en [authenticated-read-results.recovered.json](/Users/turom1/Developer/okeo/docs/authenticated-read-results.recovered.json).

| Lectura | p50 ms | p95 ms | Éxitos / muestras |
| --- | ---: | ---: | ---: |
| Inbox · mensajes | 379 | 1,987 | 30/30 |
| Inbox · comentarios abiertos | 386 | 5,239 | 30/30 |
| Inbox · reseñas | 258 | 826 | 30/30 |
| Inbox · hilo seleccionado | 455 | 669 | 30/30 |
| Contactos | 287 | 461 | 30/30 |
| Pipeline | 327 | 644 | 30/30 |
| IA · ROI | 334 | 1,512 | 30/30 |
| Ads · configuración | 351 | 677 | 30/30 |
| Ads · respuesta SSR | 390 | 957 | 30/30 |
| Content · calendario SSR | 478 | 1,592 | 30/30 |
| Content · medios SSR | 607 | 2,604 | 29/30 |

Los percentiles son **provisionales**: la pestaña estuvo en segundo plano durante parte de la corrida y el script inicial solo registraba visibilidad al terminar cada caso. No se recuperaron las filas individuales ni el código/causa del fallo de medios. No se atribuye la cola lenta al servidor ni se usan estos números como p95 definitivo de UX. El workspace observado tiene cuatro conversaciones, una publicación, una fuente de conocimiento y cero comentarios/reseñas en los conteos consultados.

## Acceso necesario para continuar

El reintento recuperó lectura de accesibilidad y la pantalla autenticada de Ajustes en Safari. Sus acciones siguen fallando con `noWindowsAvailable`; esto es un problema de control, no de contraseña o sesión. El navegador integrado sí respondió a la navegación y abrió el formulario de correo autorizado de Okeo, pero tiene una sesión independiente y muestra login.

Se necesita iniciar sesión una vez en la pestaña de Okeo del navegador integrado para continuar el walkthrough. No hace falta compartir contraseñas ni enlaces de acceso en el chat. Con esa sesión se retomará el recorrido funcional; la repetición de latencia debe controlar visibilidad y registrar errores por muestra. El volumen representativo y las variantes agent/viewer siguen requiriendo datos/sesiones de prueba adecuados.

No se crearon registros QA, guardaron notas, enviaron mensajes ni publicaron contenidos/anuncios. Los cambios de este reintento son documentación y evidencia: no requieren un nuevo despliegue.
