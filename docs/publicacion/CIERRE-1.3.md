# Pulso · Perfil configurable

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.2 aprobado · 1.3 implementado y verificado en la demo**

Desde el botón de perfil, elegí **Personalización**. Podés dejar el nombre vacío, elegir las herramientas que usás y confirmar con **Listo**. Cerrar el diálogo descarta el borrador. Las opciones siguen disponibles aunque apagues el asistente.

![Personalización en la demo con el nombre ficticio Martina y seis opciones](demo-perfil-configurable.png)

[Ventana de 620 × 760](demo-perfil-estrecho.png) · [Confirmación con vencimientos pendientes](demo-perfil-pendientes.png) · [Propuesta y decisiones aprobadas](REVISION-1.md#aprobar)

## Qué se guarda

| Alcance | Comportamiento |
| --- | --- |
| Nombre local | Opcional. Al guardar se quitan los espacios de los extremos. La inicial, el menú, las etiquetas accesibles y el saludo local usan el nombre elegido. Sin nombre se muestran una silueta y «Mi perfil». Las cuentas conectadas, los participantes y los pagos históricos conservan su identidad. |
| Organización y trabajo | Finanzas, Clientes y Dominios son independientes. Cobros y servicios necesita Clientes y Finanzas. Si falta alguno, Pulso ofrece mostrar ambos. Ocultar un requisito también oculta Cobros y servicios, previa confirmación. Se puede volver a habilitar expresamente. |
| Asistencia en este equipo | El chat y el monitor de agentes se activan por separado. La elección del equipo queda fuera de las copias del espacio. La cuenta, el dictado y los permisos de servicios y carpetas se gestionan en sus propios ajustes. |
| Pendientes | El diálogo resume compromisos conocidos o informa si no se pudieron consultar. Ocultar una sección conserva sus registros, las reglas activas y los vencimientos de Inicio y del calendario. |
| Asistente apagado | Inicio ofrece crear la primera checklist o anotar una tarea en una existente. Se conservan los borradores en memoria mientras la ventana siga abierta. Para desactivar el chat hay que terminar o cancelar la consulta en curso. |

### Inicio y compatibilidad

- **Espacio nuevo.** Nombre vacío, cuatro opciones de trabajo apagadas y bienvenida pendiente para 2.1. En equipos nuevos la asistencia empieza apagada. La demo habitual conserva sus ejemplos y las herramientas visibles. La prueba de primer uso crea un contexto descartable con un documento vacío y abre la demo con `?perfil-nuevo`.
- **Espacio anterior.** La migración reconoce incluso un documento guardado sin listas. Mantiene las herramientas de trabajo y omite la bienvenida. Para la asistencia se respeta la configuración del equipo. Un archivo anterior de escritorio válido conserva las funciones disponibles. Si falta ese archivo, la copia del espacio por sí sola no habilita la asistencia.
- **Guardado y copias.** [SQLite](../../src-tauri/src/profile.rs) guarda una fila con versión propia en `workspace_profile`. Las escrituras verifican la generación de la base y la revisión del perfil en una transacción. La [restauración](../../src-tauri/src/backup.rs) admite copias anteriores, valida el perfil cuando existe y cambia la generación. Se preservan el documento de trabajo v2 y el esquema financiero. Las preferencias de [escritorio](../../src-tauri/src/pulso_desktop.rs) se guardan por separado. Un error al aplicar ese segundo cambio se informa en el diálogo.
- **Ventanas.** La [lectura compartida](../../src/localProfile.ts) usa eventos nativos o del navegador. Ante otra edición, [Personalización](../../src/Personalization.tsx) permite ver lo guardado o recuperar los campos editados para revisarlos. Tras cambiar de base hay que cargar el perfil de esa base. Si una ventana oculta Finanzas mientras otra edita un movimiento, esta última conserva el formulario hasta cerrarlo.

## Comprobaciones

| Entorno | Resultado |
| --- | --- |
| [Prueba de perfil](../../scripts/verificar_perfil.mjs) | Edge sin ventana, demo web en 5174, datos ficticios y fecha fija del 26/12/2026. Pasaron nombre, borrado, cancelación, teclado, preferencias, dependencias, pendientes, dos ventanas, recuperación de borrador, error de escritura, formato incompatible, recarga, alta de cliente sin servicio y anchos de 1360, 620 y 390 px. Se conservó el texto del chat al apagarlo y reactivarlo. |
| Regresiones en la demo | Pasaron [Ajustes](../../scripts/verificar_ajustes_pulso.mjs), [Inicio](../../scripts/verificar_pulso_centro.mjs), [panel](../../scripts/verificar_panel_pulso.mjs), [presencia](../../scripts/verificar_presencia_pulso.mjs), [destino de tareas](../../scripts/verificar_destino_pulso.mjs), [adjuntos](../../scripts/verificar_arrastre_pulso.mjs), [cobros de Inicio](../../scripts/verificar_cobros_inicio.mjs) y [Finanzas profesional](../../scripts/verificar_finanzas_profesional.mjs). |
| Rust y SQLite descartable | 140 pruebas aprobadas, una ignorada y dos del motor opcional de dictado excluidas según la [guía](../VERIFICACION.md). Se verificaron migración, relectura, conflictos, opciones inválidas, compatibilidad de escritorio y restauración. Una copia con versión de perfil incompatible fue rechazada sin reemplazar el destino. |
| Compilación | Pasaron `npm.cmd run build:pulso`, `npm.cmd run build`, el formato de Rust y `cargo check` con la función `pulso-demo`. |

**Límites.** La interacción se comprobó en la demo web. No se ejecutó una sesión nativa de Windows ni se probaron atajos globales, cuentas o conexiones reales. La instalación personal quedó intacta.

**Siguiente punto · 1.4.** Adaptar Inicio y la navegación a las funcionalidades habilitadas. Aplicar la composición aprobada de Hoy, Próximamente y Retomar, revisar el foco y los destinos, y mostrar Agenda como nombre de Vencimientos. Quedan para 1.8 los nombres históricos de Finanzas, para 1.9 la revisión transversal de permisos e integraciones y para 2.1 la bienvenida.
