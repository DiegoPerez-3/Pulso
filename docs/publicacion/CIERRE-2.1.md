# Pulso · Primera apertura

**26 de diciembre de 2026 · [Etapa 2](../HOJA-DE-RUTA.md#etapa-2) · Punto 2.1**

Podés empezar sin cuenta, elegir herramientas y guardar una tarea desde la bienvenida. El recorrido se ofrece una sola vez en un espacio nuevo. Si lo interrumpís, al volver se abre el mismo paso con tus cambios. Si lo omitís, entrás a Inicio con proyectos, checklists, agenda y avisos.

![Personal, Profesional y Ambos con los íconos aprobados](demo-bienvenida-uso.png)

## Las cuatro pantallas

| Paso | Qué podés hacer |
| --- | --- |
| [1 · Bienvenida](demo-bienvenida-inicio.png) | Escribir un nombre opcional de hasta 40 caracteres, continuar, omitir o restaurar una copia. |
| 2 · Cómo querés usar Pulso | Personal empieza con lo básico. Profesional y Ambos sugieren Clientes. Ambos también explica cómo separar las cuentas personales de las del trabajo. Al volver, las decisiones manuales tienen prioridad sobre las sugerencias. Solo se guardan las preferencias efectivas. |
| [3 · Herramientas](demo-bienvenida-herramientas.png) | Elegir Finanzas, Clientes, Cobros y servicios, Dominios, Asistente Pulso y Agentes locales. Si faltan Clientes o Finanzas al pedir cobros, se propone habilitarlos. Ocultar una dependencia avisa que también ocultará los cobros. Cancelar conserva la selección. |
| [4 · Empezá a organizarte](demo-bienvenida-empezar.png) | Guardar una tarea con Enter, abrir los formularios de checklist o proyecto, restaurar una copia o ir a Inicio. Se pide confirmación antes de descartar una tarea escrita. Cancelar un formulario no crea registros vacíos. |

La primera tarea se guarda en **Bandeja de entrada**. Para encontrarla al volver, abrí **Inicio → Retomar → Bandeja de entrada**. La captura funciona por separado del asistente, incluso si elegiste habilitarlo.

Desde **Perfil → Personalización → Revisar bienvenida** podés repasar los tres pasos de configuración con los valores actuales. **Usar selección** vuelve al formulario. **Listo** guarda los cambios. Cancelar o pulsar Escape vuelve al nivel anterior sin descartar lo que ya habías escrito en Personalización.

## Diseño y movimiento

- Los íconos de uso y los flotantes comparten la misma regla de borde, degradado y sombra. La inclinación se limita a los flotantes. El cambio general de iconografía queda para una tarea posterior.
- El dispositivo de Pulso se mantiene visible al pasar entre pantallas. El título, la explicación y los controles entran en 160, 180 y 200 ms con la curva de navegación y un recorrido de 6 px. Volver invierte la dirección. El movimiento reducido presenta el estado final.
- Las filas mantienen esquinas rectas y 16 px interiores a cada lado en escritorio. En [ventanas bajas](demo-bienvenida-baja.png) se desplaza el contenido entre el progreso y las acciones. Con [ancho reducido](demo-bienvenida-estrecha.png) la marca pasa arriba.

## Cómo se protege el espacio

- **Apertura.** [WelcomeEntry](../../src/WelcomeEntry.tsx) espera la validación del espacio y del perfil antes de montar la aplicación principal. Las ventanas de asistencia quedan fuera del recorrido. Un fallo de lectura ofrece reintentar y conserva los datos.
- **Actualización.** [La migración en SQLite](../../src-tauri/src/profile.rs) reconoce los perfiles anteriores por la ausencia de la columna de confirmación `welcome_id`. Si quedaron pendientes durante la etapa 1 pasan a omitidos una sola vez, incluso en un espacio vacío. Mantienen el nombre y las herramientas. Los perfiles realmente nuevos empiezan en `pending`. Omitir guarda `skipped` y terminar guarda `completed`.
- **Borrador.** [El borrador local](../../src/welcomeDraft.ts) guarda el paso, la sugerencia, las selecciones y el texto en este equipo. Solo se recupera con la misma generación y revisión. Si el almacenamiento no está disponible, se avisa. Las preferencias se aplican al salir. Completar, omitir y restaurar descartan el borrador anterior.
- **Guardado.** [La primera tarea](../../src/quickTask.ts) usa la captura de Inicio. La transacción de [almacenamiento](../../src-tauri/src/storage.rs) confirma juntos perfil, estado y documento, verifica la revisión del perfil, el espacio de origen y el documento previo. Un identificador estable permite repetir una confirmación si se pierde la respuesta. Una modificación concurrente bloquea la escritura obsoleta.
- **Asistencia.** Chat y agentes pertenecen al equipo y se confirman por separado. Si falla esa escritura se puede reintentar solo la asistencia o seguir y revisarla en Ajustes. Habilitar el chat deja la conexión de la cuenta, Google, el acceso a carpetas y el dictado para decisiones independientes.
- **Restauración.** La bienvenida y Datos comparten la inspección y el resumen de registros. En Windows se elige el archivo y se confirma el reemplazo. Una copia válida cambia la generación y respeta las opciones del espacio recuperado. Una copia rechazada o una cancelación mantienen el paso y el borrador. La demo web ofrece una simulación con datos ficticios.

## Verificación

Los [pasos reproducibles](../VERIFICACION.md) usan la demo de 5174 y el ejecutable de Pulso Pruebas con perfiles temporales de SQLite y WebView2. Las capturas usan datos ficticios. No se generó instalador ni se actualizó la aplicación personal.

- **Demo web.** Pasaron los recorridos de bienvenida, perfil, Inicio, checklists, asistente, Ajustes y Finanzas. Se compararon el borde, el fondo y la sombra de cada ícono con su equivalente flotante. Se probaron teclado, Escape en diálogos anidados, movimiento reducido, errores de escritura, dos ventanas y tamaños de 1360 × 800 a 360 × 520.
- **Windows.** Se cerró el proceso con una tarea escrita y se reabrió en el mismo paso. Se bloqueó la escritura de las preferencias de asistencia en el directorio de pruebas. El reintento guardó la opción sin duplicar la tarea. Se comprobó el selector de archivos, la cancelación, el rechazo de un archivo inválido y la recuperación de copias actual y anterior. Un perfil vacío del esquema anterior abrió Inicio directamente.
- **Compilación y Rust.** Pasaron las compilaciones web normal y de demo, la compilación de Pulso Pruebas sin empaquetar, el formato de Rust y 155 pruebas. Se excluyeron dos comprobaciones del motor de voz y quedó ignorada la prueba de red de descubrimiento de OpenID.

### Tiempo hasta ver guardada la tarea

| Recorrido automatizado en Windows | Arranque del proceso hasta la pantalla disponible | Desde la bienvenida hasta la confirmación | Al reiniciar |
| --- | ---: | ---: | --- |
| Completar con las opciones iniciales | 2,58 s | 0,88 s | Una tarea en Retomar → Bandeja de entrada |
| Omitir y usar la captura de Inicio | 1,70 s | 1,05 s | Una tarea en Retomar → Bandeja de entrada |

Mediciones de una ejecución automatizada de la demo sin optimizar. El arranque incluye la conexión del controlador de pruebas. El recorrido usa escritura automática y excluye lectura y decisión humanas. La instalación limpia y la observación de personas nuevas corresponden a 2.6 y 2.7.

**Sigue [2.2](../HOJA-DE-RUTA.md#etapa-2)**. Revisar las pantallas sin datos y diferenciar los estados de búsqueda, carga, permisos y error.
