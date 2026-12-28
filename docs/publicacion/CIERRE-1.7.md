# Pulso · Agenda personal y profesional

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.7 implementado en la demo aislada**

**Agenda** reúne en una misma vista un turno, una reunión, un aviso de día completo, la entrega de un proyecto y las obligaciones económicas. **Calendario** permite alternar Mes y Lista sin perder el período ni el filtro. **Avisos** permite administrar cada aviso o serie una sola vez. El nombre interno Vencimientos se conserva para los enlaces y la búsqueda.

![Turno, club de lectura, llamada y pasaporte en la vista Lista](demo-agenda-lista.png)

## Agendar con o sin hora

- Desde Inicio, Agenda, una tarea o [Ctrl + K](demo-agenda-paleta.png) se puede guardar un título y una fecha, con una nota opcional. Los avisos anteriores siguen siendo de día completo.
- **Añadir hora** permite indicar la hora local por minuto. La duración es opcional, de 1 a 1440 minutos enteros. Si se carga, se muestra el intervalo. Una llamada de 23:45 a 00:15 se presenta con «+1 día» en la fecha de inicio. **Quitar horario** elimina la hora y la duración.
- La hora organiza la agenda dentro de Pulso. Quedan fuera de este punto las notificaciones de Windows, las alarmas con la aplicación cerrada y la sincronización de calendarios externos.
- La escritura se confirma antes de cerrar. Si falla, el formulario y la paleta conservan el borrador. Cancelar o cerrar antes de guardar descarta los cambios.

[Turno de control](demo-agenda-turno.png) · [Horarios en Inicio](demo-agenda-inicio.png) · [Vista estrecha](demo-agenda-estrecho.png)

## Repetición, edición y cancelación

![Serie mensual con horario, duración y fecha de fin](demo-agenda-serie.png)

| Decisión | Comportamiento |
| --- | --- |
| Frecuencia | Diaria, semanal, mensual o anual. La fecha de fin es opcional e inclusiva. |
| Fin de mes | Se calcula cada fecha a partir de la primera. El 31 de enero pasa al 28 o 29 de febrero y vuelve al 31 en marzo. Un aniversario del 29 de febrero usa el 28 en años comunes y el 29 en años bisiestos. |
| [Editar una serie](demo-agenda-edicion.png) | Los cambios afectan toda la serie, incluidas fechas anteriores. El formulario identifica el día abierto y distingue la primera fecha. Las omisiones se conservan por fecha. Al elegir **No repetir** queda un solo aviso en la fecha elegida. |
| Omitir una fecha | Abrir la repetición, elegir **Omitir solo esta fecha** y guardar. En **Fechas omitidas** se puede recuperar la fecha. Si no queda otra próxima, la serie sigue accesible en [Avisos](demo-agenda-avisos.png). |
| Eliminar la serie | Requiere una segunda confirmación. **Deshacer** restaura la serie, sus horarios y sus omisiones. |
| Tarea vinculada | El horario y la repetición siguen en el bloque. Completar o convertir la tarea en párrafo pausa todas sus fechas. Al reabrirla conserva las excepciones. |
| Alcance | Para cambiar una única cita de día u hora se puede omitir esa fecha y crear un aviso independiente. No se implementó la edición de «esta y las siguientes» ni la repetición automática del estado de una tarea. |

## Lectura y navegación

![Calendario de febrero bisiesto con una entrega y reuniones semanales y mensuales](demo-agenda-mes.png)

- Los horarios se ordenan dentro de cada día antes de los avisos de día completo. Se respeta el orden relativo de dos avisos homónimos a la misma hora. **Con hora** y **Recurrentes** aparecen al tener avisos de ese tipo. Las demás categorías respetan la configuración y conservan los accesos a compromisos existentes.
- [Inicio](demo-agenda-inicio.png) mantiene su límite de dos destacados por grupo y la reserva para cobros de hoy en el perfil comercial. Las repeticiones pasadas se pueden consultar en su mes sin generar una lista de atrasos por cada día transcurrido. Los pendientes individuales conservan su comportamiento.
- Se comprueba el día cada minuto y al recuperar el foco de la ventana. Al cambiar el mes, Calendario acompaña la fecha actual si se estaba viendo ese mes. Un mes elegido aparte se mantiene.
- El panel Hoy y mañana destaca la fecha exacta en el calendario. La barra, las filas con esquinas rectas y los márgenes siguen [DESIGN.md](../../DESIGN.md). Los campos opcionales se despliegan en 180 ms con entrada de 160 ms. Con movimiento reducido los cambios son inmediatos.

## Vencimientos y datos

- Los cobros, pagos, suscripciones, dominios y entregas siguen abriendo el registro original. Un aviso recurrente por sí solo nunca crea un movimiento.
- [Actualizar un dominio sin gasto](demo-agenda-dominio.png) cambia la fecha y el período sobre el dominio existente. Se verifica el vencimiento anterior para evitar sobrescribir una renovación posterior. Si el cliente es responsable se conserva su seguimiento.
- Con Finanzas y Cobros y servicios activos, el formulario de renovación mantiene la opción de registrar el gasto en Empresa y permite desmarcarla. La operación con importe sigue vinculada a un único gasto. La atribución histórica de adelantos queda para la revisión de **1.8**.
- Se conserva el documento v2 y el esquema de SQLite. Los campos opcionales de horario, duración, frecuencia, fin y omisiones se validan en [TypeScript](../../src/reminderSchedule.ts) y [Rust](../../src-tauri/src/workspace.rs). Cada serie se guarda una sola vez. Las fechas se calculan para el período solicitado.
- Las [consultas del asistente](../../src-tauri/src/pulso_tools/queries.rs) distinguen el identificador del aviso de la fecha elegida. En las herramientas de Pulso se muestra el alcance de los cambios de serie y se pide confirmación antes de editar o eliminar una serie. Se probaron las herramientas localmente sin enviar datos a ChatGPT.

## Verificación

Se siguió [VERIFICACION.md](../VERIFICACION.md) en la demo web de 5174 con Edge sin ventana, perfiles descartables, datos ficticios y bases de prueba.

| Pruebas | Resultado |
| --- | --- |
| [Agenda configurable](../../scripts/verificar_agenda_configurable.mjs) | Pasaron creación, cancelación, fallo y reintento desde Agenda y la paleta, las cuatro frecuencias, límites, medianoche, año bisiesto, filtro y cambio de vista, omisión, recarga, recuperación, eliminación y Deshacer. También se verificaron una serie diaria vinculada a una tarea y el cambio de vencimiento de un dominio sin gasto en SQLite. |
| Interacción | Se probaron 1360, 960, 700, 510, 390 y 360 px de ancho, formulario a 360 × 520 y movimiento normal y reducido. Se revisaron las capturas de Mes, Lista, Inicio, Avisos y formularios. |
| Regresiones web | Pasaron `etapa_3`, `funciones`, `checklists_configurables`, `inicio_configurable`, `perfil`, `etapa_5`, `proyectos`, `proyectos_configurables`, `crud_completo`, `finanzas_modelo` y `finanzas_profesional`. Incluyen renovación con un único gasto, entrega reversible, cobro, débito, foco por teclado y recuperación ante errores. |
| Rust y compilaciones | 146 pruebas aprobadas, una ignorada y dos del motor opcional de dictado excluidas según la guía. Pasaron `cargo fmt --check`, `cargo check` con `pulso-demo`, `npm.cmd run build:pulso` y `npm.cmd run build`. |

La interfaz se verificó en la demo web. Se mantuvieron intactos la instalación personal y sus datos. No se ejecutó el escritorio nativo, no se generó un instalador y no se publicó nada.

**Siguiente punto · 1.8.** Revisar las personalizaciones residuales de Finanzas, en especial perfiles sin socios, adelantos históricos, reparto y preferencias de las vistas.
