# Walkthrough autenticado y rendimiento

Validación iniciada el 3 de diciembre de 2026 sobre `ec78bd8`; recorrido retomado con `5590b03` y estabilizado con `2877e63`. Los percentiles anteriores siguen correspondiendo a `ec78bd8`.

## Acceso comprobado

- Sesión existente de Safari en el workspace «okeo ai», confirmada con el Inbox y controles autenticados visibles. No se solicitaron ni exportaron contraseñas, cookies o tokens.
- Lecturas y navegación disponibles. Guardado se validará con registros claramente identificados como QA, sin enviar mensajes ni publicar campañas.
- Sesión del navegador integrado confirmada; rol Owner visible en el menú del workspace. No se ha confirmado un entorno con volumen representativo ni sesiones separadas de viewer/agent.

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
| Inbox | Lista, hilo y contexto visibles | Parcial | Lista, historial y contexto visibles; hidratación y salida hacia Pipeline verificadas después de la corrección. Faltan búsqueda Inbox y mutaciones QA |
| Comunidad | Comentarios/reseñas, estados y vacíos | Pendiente | Revisar filtros y límites del dataset |
| Contactos/Pipeline | Buscar y abrir ficha / visualizar etapas | ✅ lectura | Búsqueda reduce cuatro contactos a uno; ficha y oportunidad enlazada cargan; Pipeline muestra tres oportunidades |
| Ajustes | Abrir perfil autenticado | ✅ lectura | Mi perfil visible; sin guardar cambios |
| Content | Calendario, rango, medios y borradores | Parcial | Mes, semana y cambio de periodo verificados; borradores vacíos. Borradores→Medios verificado por navegación normal en `2877e63`, con cinco medios visibles. Falta guardado QA |
| Ads | Campañas, Resultados, configuración y detalle | Parcial | Campañas y Resultados vacíos visibles; CAPI, mapeo y fuentes de venta cargados. Cero campañas para validar detalle; sin lanzamientos |
| IA | Ajustes, conocimiento y ROI | Parcial | Equipo IA, modo, fuente de conocimiento, eventos y automatizaciones visibles. Falta ROI y persistencia QA |
| Permisos | Owner/admin frente a agent/viewer | Parcial | Owner confirmado en UI; SQL automatizado previo cubre roles. Faltan sesiones de agent/viewer |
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

## Corrección del error al entrar — publicada

La sesión por correo quedó activa en el navegador integrado. El Inbox renderizaba y después mostraba 500 al hidratar: el navegador registró `app:` como protocolo jerárquico y rechazó `app:view:...` al pasar por `new URL()` dentro de `depends()`. El contraste se hizo en ese navegador; `okeo:workspace/...` conserva su forma y no arroja error. Se centralizaron los identificadores por workspace y se alinearon los de Content, Ads y layout entre `depends()` e `invalidate()`.

También se mostró Google en la pantalla beta mediante un renderer compartido. El flujo OAuth identifica la cuenta antes del control beta del callback; las cuentas fuera de la lista siguen rechazándose y cerrando sesión. Se verificó la presencia de Google en el HTML público de login. No se completó otro inicio de sesión real con Google: la sesión de este recorrido fue por correo. La dirección configurada contiene punto: `okeo.ai94@gmail.com`; la allowlist actual compara literalmente.

- Código `5590b03`, respaldado en `origin/main`.
- Cloudflare `1a170082-d988-4951-b77b-4c3749eb5d35`, tag `5590b03`, 100 % del tráfico, 3 de diciembre a las 17:24:06 Ciudad de México.
- 282 pruebas / 46 archivos, tipos/Svelte/Worker sin errores ni advertencias y build aprobado.
- Health200 con nueve checks en true, landing200 y login público200 verificados a las 17:27:20 Ciudad de México.
- Después de recargar: Inbox estable; navegación a Pipeline, Contactos, búsqueda, ficha, Content, IA y Ajustes verificada. Perfil abierto al terminar. No hubo nuevos errores de URL en la consola consultada; los anteriores pertenecen a antes de publicar.

## Pendientes y límites del recorrido

El acceso ya no está bloqueado por login. Las esperas Borradores→Medios y salidas desde Content/Ads se reprodujeron en `5590b03`. Después de cortar el ciclo de resuscripción/invalidación en `2877e63`, se completaron por navegación normal: Resultados→Content→Borradores→Medios→Ads→Resultados→Asistente IA. No se usó apertura directa para acreditar estas transiciones. Esto verifica esta sesión/dataset; no representa una distribución de latencias ni todos los roles.

La repetición de latencia debe controlar visibilidad y registrar errores por muestra. El volumen representativo y las variantes agent/viewer siguen requiriendo datos/sesiones de prueba adecuados. Faltan persistencia QA, búsqueda/filtros de comunidad y ROI en UI. No se crearon registros QA, guardaron notas, enviaron mensajes ni publicaron contenidos/anuncios.

## Estabilidad de la UI — corte posterior

`2877e63`, Cloudflare `abd3aa9b-3eea-417e-b227-108bae58d962`, al 100 % desde las 17:51:51 Ciudad de México. 286 pruebas / 47 archivos, check y build aprobados; health200/9checks y landing200.

Antes: el panel CAPI perdía una etiqueta QA sin guardar. Después: mantuvo ese mismo texto entre observaciones; se limpió sin guardar. El panel ya no reinicia su carga por reemplazar los datos del padre. Suscripciones de Ads/Content/Pipeline dependen de una identidad estable, con cleanup al cambiar o perder acceso al workspace. Inbox conserva el hilo durante refresh y muestra errores de actualización sin sustituir todo el chat. Pruebas de runtime cliente cubren 30 reemplazos de datos sin resuscripción, cleanup y aislamiento del payload. No se envió un mensaje real para comprobar este comportamiento.

## Cambio entre conversaciones — corte posterior

`4308c83`, Cloudflare `195065e7-033a-44f1-8374-95179dee3b45`, 100 % desde el 3 de diciembre 22:05:20 Ciudad de México. 294 pruebas / 48 archivos, check y build aprobados.

En una pestaña temporal autenticada se comprobó Rebe→Fer→Rebe. En el primer hilo sin datos, encabezado y editor quedaron visibles mientras solo los mensajes mostraban carga. Al volver a un hilo visitado no apareció el indicador de carga; el texto QA de Rebe se restauró únicamente en Rebe, nunca en Fer. Segunda vuelta sin carga en ambos hilos y cero errores de consola. Borrador QA limpiado sin enviar, pestaña cerrada. Caché local de ocho hilos / frescura 15 s, precarga por intención y actualizaciones en segundo plano; salida del módulo o cambio de identidad limpia el estado.

Esto comprueba el comportamiento solicitado; no mide p50/p95 ni sustituye la entrega real de mensajes. Se mantienen las validaciones pendientes de rendimiento controlado, roles alternos y proveedores.
