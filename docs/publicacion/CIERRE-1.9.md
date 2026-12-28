# Pulso · El asistente y las acciones rápidas según tu perfil

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) completa · 9 de 9 puntos verificados en la demo aislada**

Si empezás una consulta sobre Finanzas y después ocultás esa sección, Pulso conserva el borrador, el espacio, la moneda y el período. Podés reactivar la sección desde el mensaje o quitar la referencia. Hasta que elijas, el envío queda bloqueado. Si la referencia viene del historial, Pulso ofrece volver al registro original. Si ya se eliminó, lo informa y conserva la conversación.

![Borrador con una referencia a Finanzas oculta. El aviso abre Personalización](demo-asistente-borrador.png)

## Qué cambia en cada superficie

| Lugar | Comportamiento |
| --- | --- |
| Inicio y paleta | Sin IA quedan la captura local, la búsqueda, la navegación y la edición. Con el asistente habilitado, **Consultar a Pulso** en `Ctrl + K` enfoca el campo o abre la conversación en la pantalla actual. Las sugerencias respetan las herramientas disponibles. |
| [Selector de contexto](demo-asistente-referencias.png) | Muestra las pantallas habilitadas y los espacios financieros reales. Distingue monedas, períodos, filtros y selección. Se puede cambiar el contexto principal, continuar sin él o agregar otras referencias. |
| Panel flotante y barra lateral | Los borradores conservan el contexto automático o manual al cambiar de pantalla y al apagar la asistencia en otra ventana. Al editar un mensaje se mantiene la posibilidad de cancelar y recuperar el borrador anterior. |
| [Ventana compacta](demo-asistente-compacta.png) | Sigue los cambios del perfil del espacio. Al desactivar el asistente se ocultan la ventana y el acceso flotante, se libera el atajo global y la bandeja permite regresar al espacio. Al reactivarlo se respeta la preferencia del acceso flotante. |
| [Historial](demo-asistente-destino.png) | Un enlace a una sección oculta mantiene el identificador original mientras se revisa Personalización. Cancelar deja la sección como estaba. Un compromiso de Agenda conserva su recorrido de consulta y su origen. |
| [Cuenta desconectada](demo-asistente-cuenta.png) | Una línea junto al campo permite abrir Cuenta. Se puede escribir y seguir trabajando en el espacio. El envío requiere una cuenta con acceso al chat. El dictado y los sonidos tienen controles independientes en el perfil. El panel de agentes requiere que esté activado y que exista una fuente. |

Se mantuvieron el fondo grafito, los márgenes laterales, las filas de esquinas rectas y el foco de teclado. Las indicaciones entran con opacidad y 3 px de desplazamiento en 160 ms. Con movimiento reducido se muestran de inmediato.

## Datos, permisos y confirmación

- El [perfil](../../src/localProfile.ts) distingue las opciones del espacio de la asistencia de este equipo. Los borradores viven en memoria por ventana y cuenta. Cerrar el proceso no equivale a ocultar el panel. No se agregó persistencia de texto ni de adjuntos sin enviar.
- La [interfaz](../../src/assistantProfile.ts) revisa las referencias del pedido y los enlaces. El [backend](../../src-tauri/src/pulso/mod.rs) vuelve a comprobar la disponibilidad y los identificadores antes de iniciar la consulta. Un cambio de pantalla posterior no sustituye el destino de una propuesta en curso.
- El [catálogo de herramientas](../../src-tauri/src/pulso_tools/catalog.rs) limita las consultas y las acciones según las opciones vigentes. Una consulta independiente de Clientes o Dominios con Finanzas oculta omite los totales contables. Los compromisos ya existentes siguen en Agenda mientras continúen activos.
- Al [preparar y confirmar](../../src-tauri/src/pulso_tools.rs) una operación se comprueban las opciones vigentes, la identidad de la base y los datos de la propuesta. La prueba de un gasto preparado antes de ocultar Finanzas compara el estado contable completo antes y después del rechazo.
- El acceso a carpetas o servicios externos requiere una autorización propia. Al retirarla se interrumpe la consulta en curso. Las operaciones pendientes verifican el permiso al ejecutarse. Se conservan la revisión, la corrección del destino y el descarte. No hubo cambios de esquema ni de formato de las copias en 1.9.

## Cierre de la etapa 1

Los recorridos del [plan](../HOJA-DE-RUTA.md) se comprobaron con datos ficticios. Las pruebas de cada módulo cubren también las partes de un recorrido que se hacen desde otra pantalla.

| Caso y opciones del perfil | Resultado observado |
| --- | --- |
| A · Básico, sin asistencia ni módulos comerciales | [Inicio](CIERRE-1.4.md) y [Ctrl + K](CIERRE-1.6.md) permiten cancelar, reintentar y guardar «Comprar cajas». Al recargar hay una sola Bandeja de entrada y una tarea. |
| B · Estudio, Proyectos, Checklists y Agenda | La [tesis](CIERRE-1.5.md) funciona sin cliente. Se localizaron notas y tareas, se siguió un aviso hasta el bloque correcto y se comprobó la recuperación de contenido. La entrega y el archivo conservan sus relaciones al volver. |
| C · Personal, Finanzas y Agenda | Se verificaron un turno, un débito de suscripción, el cambio de vista, la recuperación del origen y la reactivación. Al recargar se conservan las vistas, la cuenta elegida y el indicador de cada espacio. |
| D · Profesional, Clientes, Cobros y servicios, Dominios y Finanzas | La entrega conserva el vínculo comercial. El cobro genera un único ingreso, actualiza el período y deja de aparecer como pendiente en [Agenda e Inicio](CIERRE-1.7.md). |
| E · Base anterior y equipo con preferencias previas | Antes de migrar había un proyecto en mantenimiento, dominio, servicio, cuota, dos socios, $60 adelantados y un cobro de $100. Dos restauraciones conservaron relaciones e importes, con $60 recuperados y $20 para cada socio. La [economía nueva](CIERRE-1.8.md) sin regla mantiene el excedente en el espacio. Las opciones explícitas del equipo prevalecen al reabrir. |
| F · Preferencias en dos ventanas | Se conservaron el formulario en edición y los borradores. Reactivar Dominios abrió el mismo registro. Ocultar Finanzas desde la principal y volver a activarla recuperó la referencia en la compacta. La recarga conservó la última configuración guardada. |
| H · Asistente, agentes y permisos independientes | Se cambió de superficie durante una consulta, se verificaron los destinos al confirmar y se rechazaron operaciones sin permiso. Con asistencia apagada, Windows liberó el atajo y rechazó los comandos del chat. Al reiniciar la demo se conservaron espacio, cuentas financieras y posiciones. |

El caso G corresponde a la [primera apertura](../HOJA-DE-RUTA.md#bienvenida). Queda para **2.1** junto con la propuesta visual de Personal, Profesional, Ambos, omitir, volver y restaurar.

## Evidencia y límites

- **Edge en 5174.** Pasaron 22 recorridos automatizados. Incluyen [asistente configurable](../../scripts/verificar_asistente_configurable.mjs), perfil, Inicio, proyectos, listas, Agenda, Finanzas, captura, edición, contexto, destinos, referencias, acciones, historial, adjuntos, voz, accesibilidad y agentes.
- **[Pulso Pruebas para Windows](../../scripts/verificar_pulso_windows.py).** Se compiló con `pulso-demo` y `--no-bundle`. Se usaron SQLite y WebView2 temporales, dos monitores y agentes ficticios. Se comprobaron el cambio de preferencias, la referencia compacta, el foco, Escape, los atajos, el acceso flotante, el cierre a la bandeja, la vuelta desde la compacta, el movimiento reducido y la reapertura. No se hizo clic físico en el menú del área de notificaciones.
- **[Verificación local](../VERIFICACION.md).** Pasaron 152 pruebas de Rust y seis de planillas, el formato de Rust, la comprobación con `pulso-demo` y ambas compilaciones web. Quedaron una prueba ignorada y dos del motor de dictado excluidas según la guía. Las cuentas y los permisos externos se simularon. No se usaron credenciales reales, micrófono ni instalador. La aplicación personal y su base quedaron sin cambios.
