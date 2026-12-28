# Pulso · Trabajar sin IA

**27 de diciembre de 2026 · [Etapa 2, punto 2.4](../HOJA-DE-RUTA.md#etapa-2)**

Podés anotar una tarea, guardar una nota, agendar un turno y corregir un gasto sin abrir una cuenta. Al volver a Pulso, la lupa de la barra flotante, **Perfil → Buscar o anotar** y **Ctrl + K** abren la misma búsqueda.

![Búsqueda de una mudanza en apuntes y movimientos de otro mes](demo-local-busqueda.png)

[Inicio](demo-local-inicio.png) · [Escribir una nota](demo-local-nota.png) · [Editar un gasto](demo-local-gasto.png) · [Ventana de 390 px](demo-local-estrecha.png) · [Consulta interrumpida](demo-local-interrupcion.png)

## Recorridos

- **Inicio.** Hoy conserva las prioridades, los atrasos y el horizonte de siete días. Si está despejado, muestra «Sin vencimientos para hoy» y la próxima fecha de aviso conocida, cuando esté disponible. Retomar cuenta las tareas abiertas sin fecha, incluidas las que están en secciones. Desde el detalle se abre el bloque original.
- **Notas.** En Inicio elegí Nota o usá Anotar rápido. Enter agrega una línea y Ctrl + Enter guarda un párrafo editable en la checklist elegida. Si es la primera captura, se crea la Bandeja de entrada con su primer bloque al confirmar. Al guardar una tarea o una nota, Abrir lleva al bloque.
- **Avisos.** La búsqueda incluye título y nota, incluso fuera del mes. Cada serie tiene una fila. Dos series con igual título conservan sus identidades. Al completar una tarea, la búsqueda de su aviso pausado lleva al bloque y mantiene la pausa.
- **Finanzas.** En el espacio activo se buscan cuentas y movimientos de cualquier mes por texto, cuenta o categoría. Los resultados llevan al historial de la cuenta o al detalle del movimiento. Volver recupera la vista anterior. Gasto e Ingreso guardan importes en centavos según la cuenta y la moneda elegidas. Para aplicar un cobro a una deuda, usá la acción de cobro correspondiente.
- **Sin coincidencias.** Podés partir de lo que escribiste para crear una tarea, nota o aviso. Si hay un borrador, elegí conservarlo o reemplazarlo. Una lectura incompleta se indica con su opción de recuperación.
- **Datos y copias.** El perfil explica el guardado local y permite revisar las copias de seguridad. La bienvenida explica el uso sin cuenta ni conexión.

## Cuenta, borradores y límites

Con el asistente desactivado, Inicio muestra el campo local. Si se habilita y falta conectar ChatGPT o autorizar el plan, la acción secundaria lleva a Integraciones. Con chat disponible, Anotar una tarea y Volver al chat permiten alternar entre los campos sin copiar texto. La elección de asistencia del equipo se mantiene.

Si el envío falla antes de recibir confirmación, se puede revisar el borrador. Cuando una consulta ya aceptada se interrumpe, la recuperación reutiliza la revisión del mensaje original, con su contexto, adjuntos recuperables y advertencias por acciones ya guardadas. Volver al chat no envía una consulta. Los borradores pertenecen a su sesión y los cambios de cuenta conservan las protecciones del asistente.

Los borradores de captura rápida se conservan durante el cambio de tipo dentro de la paleta. Confirmar guarda el registro. Cancelar cierra la captura. Ocultar Finanzas retira sus accesos, resultados y tipos de registro. La búsqueda no incluye las conversaciones ni consulta servicios externos.

## Decisiones de implementación

- [Paleta](../../src/CommandPalette.tsx) y [búsqueda local](../../src/paletteSearch.ts). Se reutilizan los bloques del espacio y el historial completo que ya recibe Finanzas desde SQLite. El índice de avisos y movimientos se calcula al buscar y se reutiliza entre pulsaciones mientras sus datos sigan vigentes. Se muestran hasta 16 coincidencias. No se agregó una segunda consulta a la base ni una migración.
- [Guardado de bloques](../../src/quickTask.ts) y [apertura de destinos](../../src/App.tsx). Se mantienen los identificadores de la captura y los controles de revisión y reintento existentes. El detalle financiero usa los mismos movimientos que la pantalla de Finanzas.
- [Foco de escritura](../../src/controls.css). Una sola línea de 1 px coincide con el borde del campo. Los buscadores y el compositor indican el foco en su contenedor y las tareas lo indican en la fila. Los botones mantienen su señal de teclado independiente. En contraste forzado se usa el color del sistema.
- **Movimiento.** La entrada con puntero usa 5 px y 180 ms. Ctrl + K abre la paleta sin esa transición. Los resultados tienen filas rectas y espacio lateral. Con movimiento reducido se muestra el estado final.

## Verificación aislada

| Prueba | Resultado |
| --- | --- |
| [Windows y SQLite](../../scripts/verificar_sin_ia_windows.py) | Perfil nuevo con IA y agentes apagados, sin sesión de ChatGPT. Se canceló una nota y se guardaron y editaron tarea, párrafo, aviso a 48 días y movimientos del mes anterior. Tras dos reaperturas hubo una sola bandeja, una tarea, una nota, un aviso, un gasto de 18.400,35 ARS y un ingreso de 30.000,20 ARS. |
| [Demo web](../../scripts/verificar_sin_ia.mjs) | Foco integrado, cambio de tipo, ocultar Finanzas desde otra ventana, búsqueda de series homónimas, avisos vinculados y pausados, anchos de 320, 390, 780, 1024 y 1360 px, movimiento normal y reducido. Un envío fallido simulado conservó dos borradores y registró un único intento. |
| [Asistente configurable](../../scripts/verificar_asistente_configurable.mjs) | Referencias, cambios de permisos, desconexión y reconexión simuladas. Al cambiar entre chat y captura se recuperó el texto de cada uno. |
| [Bienvenida en Windows](../../scripts/verificar_bienvenida_windows.py) | Reanudación, reintento, restauración de una copia y apertura de perfiles anteriores en bases descartables. |

En Windows se ejecutó exclusivamente **Pulso Pruebas**. WebView2 se puso sin conexión con Playwright y se configuraron proxies HTTP y HTTPS inaccesibles para el proceso de prueba, con excepción de la comunicación local. El equipo siguió conectado. Los servicios externos se simularon en la demo web. El recorrido de cierre directo espera la última escritura en SQLite antes de cerrar por IPC.

El [punto 2.5](../HOJA-DE-RUTA.md#etapa-2) cubre la auditoría general de teclado, accesibilidad y movimiento reducido.
