# Pulso · Primer uso y personalización

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.1 auditado · 1.2 aprobado**

Propongo que cualquiera pueda **anotar una tarea al abrir Pulso**, que el examen de hoy aparezca antes que la entrega de pasado mañana y que una ficha de estudio se pueda usar sin ver un solo campo comercial. Quien ya trabaja con clientes conservará los cobros, los dominios y las herramientas que utiliza.

La propuesta concentra las decisiones en **Ajustes → Personalización**. Mantiene cuatro destinos básicos y permite agregar Finanzas. Ofrece seis opciones que cambian algo visible o el funcionamiento de un servicio. La futura bienvenida usará esas mismas preferencias.

[Auditoría](#auditoria) · [Recorridos](#recorridos) · [Bocetos](#bocetos) · [Matriz](#matriz) · [Datos y permisos](#contrato) · [Pruebas](#pruebas) · [Decisiones aprobadas](#aprobar)

<a id="auditoria"></a>

## 1.1 · Qué limita hoy a otros usuarios

Se revisó el árbol local **0.5.15** y se recorrió la demo web aislada. Las capturas de esta auditoría cuyo nombre empieza por `demo-` muestran el comportamiento previo a 1.3. Las demás son bocetos con datos ficticios. La implementación posterior y sus capturas están en el [cierre de 1.3](CIERRE-1.3.md).

| Prioridad | Evidencia actual | Cambio recomendado | Riesgo que controlar |
| --- | --- | --- | --- |
| Alta · Primer guardado | En un perfil vacío, `Ctrl + K` ofrece anotar una tarea y al guardar exige crear una checklist. [Ver el mensaje](demo-captura.png). | Crear la Bandeja de entrada con la primera tarea, al confirmar. Compartir la operación entre Inicio y la paleta. | Una cancelación no debe dejar una lista vacía. Evitar duplicar lista o tarea ante reintentos. |
| Alta · Orden de Inicio | La entrega de una tesis en dos días aparece antes que el aviso de examen de hoy. Una suscripción que vence hoy aparece en Agenda y queda fuera de Inicio. | Separar hoy, atrasos y próximos compromisos. Mantener visible el cobro de hoy en el perfil comercial. | Los atrasos antiguos no deben desplazar lo que vence hoy. Una lectura incompleta no equivale a estar al día. |
| Alta · Especialización | La ficha de una tesis muestra Empresa, presupuesto, seis cifras, clientes y dominios. [Ver la ficha](demo-tesis.png). | Mostrar las listas, fechas y avance. Añadir relaciones y economía cuando el proyecto las usa. | Respetar relaciones previas aunque se oculte la sección. Distinguir entrega, finalización y archivo. |
| Alta · Identidad y acceso | El menú muestra un nombre fijo en un perfil vacío. Ajustes está ligado a accesos del asistente y a atajos específicos del menú. | Nombre local opcional, avatar neutro y acceso permanente a Personalización, Ajustes y Datos y copias. | Evitar confundir identidad local, cuenta de ChatGPT y pagadores históricos. |
| Alta · Integraciones | El monitor se inicia desde App. Con una fuente disponible sondea actividad, consulta cuotas y prepara avisos. El atajo de escritorio se configura en Rust. | Desactivar la actividad correspondiente en origen. Mantener las autorizaciones administrables por separado. | Ocultar una tarjeta dejaría trabajo en segundo plano. React por sí solo no controla los atajos del sistema. |
| Media · Búsqueda | En Mudanza, buscar «Comprar cajas» desde la paleta no devuelve la tarea existente. La búsqueda de listas usa nombre y proyecto. | Incluir contenido con destino al bloque y mostrar la lista de origen. | Dos listas homónimas deben abrir su propio bloque. |
| Media · Agenda | Aun vacía muestra Clientes, Dominios, Suscripciones personales y filtros de proveedores y cobros. Los avisos tienen título, fecha y nota. | Mantener Agenda y Avisos, mostrar lo demás según uso. Evaluar hora, duración y recurrencia en 1.7. | Mantener los avisos de día completo y evitar duplicar eventos financieros. |
| Acotada · Finanzas | Con datos comerciales abre Empresa, con el escenario vacío abre Personal. Aún hay nombres predeterminados en recorridos de Empresa. | Mantener esa elección de espacio y revisar solo los supuestos residuales en 1.8. | Un cambio de perfil no debe reasignar adelantos, recalcular repartos ni desvincular cuotas. |

<a id="recorridos"></a>

### Recorridos reproducidos por perfil

| Escenario en la demo | Qué se observó | Qué preservar o corregir |
| --- | --- | --- |
| Vacío · sin listas ni movimientos | La paleta rechazó «Comprar cajas». Proyectos y Checklists ofrecen crear contenido. Finanzas permite registrar con saldo inicial pendiente. | Llevar esa facilidad de primer registro a Inicio. Conservar el saldo desconocido. |
| Estudiante · 620 × 760 | «Rendir Historia» vence el 26/12 y «Tesis» se entrega el 28/12. [Inicio actual](demo-prioridades.png) y [ficha actual](demo-tesis.png). | Prioridad por fecha. La ficha de estudio necesita ver la tarea siguiente y el avance. |
| Personal · lista independiente | Se abrió Mudanza sin proyecto. El aviso «Turno con el dentista» aparece en Inicio. El editor permite trabajar con tareas, párrafos y Concentración. | Mantener la independencia de las listas. Ampliar la búsqueda y usar ejemplos neutrales. |
| Profesional · ejemplos de la demo | [Inicio](demo-profesional.png) reúne 20 pendientes, 2 dominios y 18 cobros. La cuota de Casa Norte abre su cliente, importe, fecha y formas de cobro. Agenda también muestra Nube personal, que vence hoy. | Mantener el acceso al detalle real y el agrupamiento por cliente. Incorporar suscripciones al resumen personal sin crear un segundo vencimiento. |
| Anterior simulado · documento v1 | [Estudio Coral](demo-anterior.png) conserva En mantenimiento, el grupo Clientes y su tarea al abrir como checklist. En otra ejecución se combinó el documento con las finanzas ficticias de Empresa. | La existencia de un perfil anterior se determina antes de inicializar datos. Una persona puede tener un documento válido sin proyectos ni listas. |
| Lectura financiera fallida | Con una respuesta 503 simulada siguen apareciendo la tesis y el aviso de examen junto a la opción de reintentar. | Conservar la información local disponible. Si faltan datos, evitar totales concluyentes y ofrecer una salida sin perder cambios. |

### Inventario de pantallas y accesos secundarios

| Superficie revisada | Dependencia o decisión para la implementación |
| --- | --- |
| [Inicio](../../src/Dashboard.tsx#L94) y pendientes | El orden por tipo se aplica después de ordenar por fecha. Los filtros se centran en dominios y cobros. Mantener acceso al conjunto completo y ofrecer únicamente filtros útiles. |
| [Navegación y perfil](../../src/FloatingNavigation.tsx#L113) | Revisar destinos fijos, iniciales, nombres accesibles, guardado y aviso de fallos de copia. Conservar los accesos a datos y ajustes incluso sin IA. |
| [Paleta](../../src/CommandPalette.tsx#L194) | Revisar acciones, búsquedas, atajos y textos como «Revisar deploy del cliente». Sustituir ejemplos profesionales predeterminados por «Comprar cajas» o «Preparar la reunión». |
| [Proyectos](../../src/Projects.tsx) y [alta y edición](../../src/ProjectForm.tsx#L26) | El alta propone En desarrollo, Programas y Landings. Usar En curso y grupos propios del usuario. Las fechas ya son opcionales. Mantener Retomar, filtros y grupos. |
| [Ficha](../../src/ProjectOverview.tsx) y [relaciones](../../src/ProjectRelations.tsx#L35) | Asociar cliente permite traer un servicio con historial o definir uno nuevo. Aprovechar el modo Sin cobro. Separar vincular, contratar un servicio y registrar dinero. |
| [Checklists](../../src/Checklists.tsx) y [editor](../../src/Editor.tsx) | Conservar organización, contenido, selección, orden, Concentración y deshacer. Revisar también «Consultar a Pulso» en cada bloque si se desactiva el asistente. |
| [Agenda](../../src/Secondary.tsx#L368) y [avisos](../../src/ReminderForm.tsx) | Unificar Mes, Lista, pestañas, filtros y paleta. Conservar el próximo aviso en ambas vistas y su fecha al cambiar de sección. |
| [Clientes, cuotas, dominios y suscripciones](../../src/DueDetail.tsx) | Se abrieron las cuatro fichas. Renovación pregunta quién paga y las cuotas admiten abonos. Antes de registrar un efecto económico, mostrar espacio y cuenta. Un aviso sin importe puede mantenerse como recordatorio. |
| [Finanzas](../../src/FinancePage.tsx#L158) | Se revisaron Resumen, Movimientos, Cuentas, Gestión, Planificación e Informes entre Empresa y Personal. La selección de vistas por espacio sigue siendo independiente del acceso global. |
| [Gestión](../../src/FinanceManagement.tsx#L368), [gastos](../../src/FinanceDialogs.tsx#L238) y [repartos](../../src/ProfessionalForms.tsx#L383) | Revisar el valor de origen del pagador y los participantes predeterminados. Contrastar con [conciliación inicial](../../src-tauri/src/finance/initial.rs) y [reparto histórico](../../src-tauri/src/finance/report/management.rs) antes de cambiar valores. |
| [Ajustes](../../src/PulsoSettings.tsx#L36) | Se recorrieron Cuenta, Conexiones, Carpetas, Memoria, Voz y sonidos y Escritorio. Incorporar Personalización al [diálogo compartido](../../src/SettingsHost.tsx) y mantener disponibles desconexión y revocación. |
| [Datos y copias](../../src/DataSettings.tsx) | La demo remite a Windows para respaldos y ofrece carga inicial con lenguaje comercial. Separar la recuperación del espacio de la importación financiera opcional. |
| [Chat principal](../../src/PulseSessionProvider.tsx), [flotante y lateral](../../src/PulsoPresence.tsx) | Unificar la visibilidad de accesos, sugerencias, botón en el editor, `Alt + P`, referencias y destinos. Proteger borradores y confirmaciones en curso. |
| [Compacta, acceso flotante del escritorio](../../src-tauri/src/pulso_desktop.rs) y [bandeja](../../src-tauri/src/voice/tray.rs) | Se revisó la compacta con el puente web simulado. En escritorio verificar el atajo global, arranque, foco, comandos de bandeja y reapertura al cambiar preferencias. |
| [Agentes](../../src/useAgentsMonitor.ts#L104) y [voz](../../src/VoiceSettings.tsx) | El monitor consulta actividad visible cada 6 segundos y limita la actualización periódica de cuotas a 5 minutos. Detener el sondeo al desactivar. Mantener el dictado local independiente de la IA. |

<a id="bocetos"></a>

## 1.2 · Propuesta visual aprobada

### Inicio sin IA

La cara conserva la identidad de Pulso. El campo central guarda una tarea local. Su destino está escrito en el propio campo. En el primer uso no aparecen contadores vacíos, cuotas de modelos ni recordatorios de conexión.

![Primer uso con una acción principal para anotar una tarea](inicio-vacio.png)

Con actividad, **Hoy** y **Próximamente** ocupan la izquierda. A la derecha se puede retomar una lista. El centro mantiene la captura. Las horas son una propuesta para 1.7.

![Inicio de estudio con el examen de hoy, la tesis y dos listas recientes](inicio-estudio.png)

### Inicio con trabajo profesional

El asistente conserva su lugar si se habilita. El cobro de hoy permanece visible, junto con una entrega y las próximas renovaciones. Cuando haya atrasos, ofrecer el total y acceso agrupado sin quitarle lugar a lo que vence hoy. La columna derecha puede sumar actividad de agentes al activarla.

![Inicio profesional con cobro, aviso, dominio, pago y acceso al asistente](inicio-profesional.png)

### Menú, navegación y preferencias

La cápsula mantiene su posición, la selección y el perfil. Usar **Agenda** como nombre visible del destino actual Vencimientos. Mantener «Vencimientos» como término de búsqueda y los destinos internos existentes. Añadir Finanzas al habilitarla.

![Menú del perfil con Personalización y Datos y copias disponibles](perfil.png)

En el diálogo existente, colocar el nombre local y las opciones de trabajo por encima de las de asistencia. **Listo** guarda el conjunto. Cerrar o cancelar deja los valores anteriores. En ventana estrecha, sustituir la columna de secciones por un [selector en el encabezado](ajustes-estrecho.png).

![Ajustes de personalización con los seis interruptores propuestos](personalizacion.png)

### Qué pasa si hay pendientes

Antes de ocultar una sección con obligaciones, anticipar los efectos con cantidades y fechas reales. Permitir cancelar. La ocultación quita accesos de alta y navegación. El compromiso existente conserva su origen, fecha, saldo e historial. Su detalle ofrece consultar y volver a mostrar la herramienta para operar.

![Confirmación de ocultar Finanzas con cobro y pago activos](ocultar-finanzas.png)

### Una ficha de proyecto para dos usos

Mantener la misma estructura. Sin actividad comercial se leen las listas, fechas, avance y siguiente tarea. Los campos de clientes, dominios y economía aparecen cuando la herramienta está visible y hay una relación o una decisión explícita de añadirla. Activar Finanzas para los gastos personales no convierte una tesis en un proyecto comercial.

![Proyecto de estudio con tres listas, avance y próxima tarea](proyecto-simple.png)

![Proyecto con cliente, resumen económico y dominio](proyecto-comercial.png)

[Ver la ficha a 620 px](proyecto-estrecho.png). En el ejemplo comercial se resumen tres cifras. Conservar el acceso a presupuesto, gastos, resultado, saldo por pagar y detalle completo, incluidas las acciones vigentes.

### Interacción

Seguir [DESIGN.md](../../DESIGN.md#movimiento). Entrada de grupos desde 4 a 6 px en 160–200 ms, selección en 180 ms y cambios de contenido en 140 ms. Las filas conservan esquinas rectas, margen lateral y texto estable. Mantener el foco al guardar, al cancelar y al quitar el destino activo. Con movimiento reducido mostrar directamente los estados finales.

<a id="matriz"></a>

## Matriz aprobada de funciones

Las columnas describen los valores al comenzar. Personal, Profesional y Ambos son sugerencias editables para la bienvenida de 2.1. Omitir usa el conjunto básico. El modo profesional del boceto ilustra a alguien que ya eligió las herramientas que necesita.

| Función | Personal u omitir | Profesional | Ambos | Regla |
| --- | --- | --- | --- | --- |
| Inicio, Proyectos, Checklists, Agenda y avisos | Sí | Sí | Sí | Mantener el núcleo estable. Permitir listas, proyectos y avisos independientes. |
| Ajustes, búsqueda, captura y datos | Sí | Sí | Sí | Siempre accesibles. El perfil puede carecer de nombre y de una cuenta conectada. |
| Finanzas | Oculta | Oculta | Oculta | Elegirla si se necesita. Activarla sola abre el uso personal. Mantener la selección por espacio y el acceso a las suscripciones. |
| Clientes | Oculta | Sugerida activa | Sugerida activa | Admitir la relación Sin cobro. No generar cuotas ni movimientos por asociar un contacto. |
| Cobros y servicios | Oculta | Opcional | Opcional | Requiere Clientes y Finanzas. Si faltan, proponer mostrarlos juntos, con confirmación. No crear cliente, cuenta, empresa ni ingreso al aceptar. |
| Dominios | Oculta | Oculta | Oculta | Independiente para llevar fechas. Para registrar un gasto se necesita un destino financiero explícito. Conservar quién paga en los registros existentes. |
| Asistente Pulso | Apagado | Apagado | Apagado | Activación voluntaria. Separar habilitar el chat, iniciar sesión y conceder permisos a servicios o carpetas. |
| Agentes locales | Apagado | Apagado | Apagado | Solo activar el monitor si hay una fuente compatible. Es independiente del chat. |
| Voz y sonidos | Bajo demanda | Bajo demanda | Bajo demanda | Conservar su ajuste propio en el dispositivo. No duplicar el mismo interruptor en Personalización. |

### Combinaciones que deben funcionar

- **Gastos sin clientes.** Activar Finanzas. Mantener las fichas de estudio sin cifras comerciales. Mostrar suscripciones cuando corresponda y respetar las opciones de cada economía.
- **Clientes sin cobros.** Reutilizar la relación Sin cobro del servicio y revisar su presentación. Ocultar la creación de cuotas y el presupuesto. Vincular un servicio con historia nunca sustituye sus pagos por un vínculo vacío.
- **Cobros con clientes.** Si se oculta Clientes o Finanzas, explicar que también se oculta Cobros y servicios. Cancelar conserva todo. Al reactivar, ofrecer recuperar la combinación previa sin habilitarla en silencio.
- **Dominio sin actividad comercial.** Permitir seguimiento de fecha y renovación sin registrar dinero. En 1.7 revisar el modelo de responsable antes de añadir un uso personal. Evitar interpretar «La empresa» como aportante de un perfil nuevo.
- **Sección oculta con pendientes.** Conservar las obligaciones existentes, su calendario y las reglas de generación que sigan activas. Ocultar no pausa un servicio. Si el usuario quiere detener renovaciones, ofrecer el flujo explícito de pausa. Conservar el período y el origen al abrir un enlace antiguo.
- **IA apagada.** El campo de Inicio vuelve a la captura local. Sin sugerencias, consultas automáticas ni atajos que inicien el chat. Mantener historial y opciones para gestionar conexiones. Dictado y edición local siguen disponibles según los ajustes del equipo.

<a id="contrato"></a>

## Contrato técnico aprobado

### Persistencia y alcance

| Alcance | Propuesta | Motivo |
| --- | --- | --- |
| Perfil del espacio local | Una fila de preferencias en una tabla propia de la base SQLite del espacio. Guardar versión del formato, revisión, nombre opcional, opciones de organización y estado de primera apertura. | Viaja con la copia del espacio. La escritura de un párrafo o una herramienta de IA no reescribe las preferencias. Evitar introducir campos que la serialización del documento v2 pueda descartar. |
| Equipo e integraciones | Conservar configuración de voz, atajos, modelo, cuentas, carpetas y autorizaciones en sus ámbitos actuales. Mantener la habilitación efectiva de chat y monitor sujeta a la elección local del equipo. | Restaurar una copia en otro equipo no debe iniciar consultas, sondeos ni conexiones sin decisión local. |
| Espacio financiero | Mantener selección de vistas, moneda y contexto por espacio. En 1.8 revisar qué opciones hoy locales al navegador conviene trasladar a la copia. | Ocultar Finanzas y volver a abrirla debe recuperar el espacio correcto sin recalcular el historial. |
| Demo | Adaptador equivalente con preferencias versionadas en el perfil descartable del navegador, separado de los datos sintéticos financieros. | Permite ensayar las mismas decisiones visuales sin tocar SQLite personal ni cuentas reales. |

**Lectura común.** Una función compartida calcula las opciones efectivas a partir de preferencias, disponibilidad y permisos. Consumir el resultado en navegación, Inicio, formularios, filtros, paleta, enlaces y sugerencias. En Rust volver a comprobar las condiciones para ejecutar un comando o confirmar una propuesta. Esconder un botón no limita por sí mismo el acceso a los datos.

**Escritura.** El diálogo edita un borrador. Al confirmar, validar todas las dependencias y la revisión leída. Comprobar la generación actual de la base como en [storage.rs](../../src-tauri/src/storage.rs). Guardar las preferencias del espacio en una transacción y notificar a las otras ventanas tras confirmarla. Si hubo una edición concurrente, ofrecer revisar y recuperar el borrador. Informar por separado cualquier fallo al aplicar un cambio al dispositivo.

**Cambio de superficie.** Si se está editando en una sección que va a desaparecer, permitir guardar, volver o cancelar antes de salir. Tras el cambio, volver al origen si sigue visible o a Inicio con foco predecible. Resolver destinos por identificador. Nunca redirigir una tarea, cuota o referencia a otra con el mismo nombre.

### Migración, recuperación y seguridad de los datos

1. **Identificar el origen antes de crear datos.** En [la apertura nativa](../../src-tauri/src/workspace.rs#L394) distinguir base nueva, anterior sin preferencias y restaurada. Leer la existencia del documento y del historial antes de inicializar. No deducir primer uso de una lista vacía o un error.
2. **Mantener perfiles anteriores.** En ausencia de preferencias preservar acceso a las funciones ya disponibles, vínculos, estados y configuración local previa. Respetar servicios deshabilitados. No inventar un nombre basándose en un pagador ni conceder permisos nuevos. Omitir la bienvenida al actualizar.
3. **Preparar las copias.** Validar formato, revisión y dependencias durante [la restauración](../../src-tauri/src/backup.rs). Aceptar copias anteriores sin esa tabla mediante la ruta de compatibilidad. Si la versión es desconocida o está dañada, conservar el original y ofrecer recuperación. Comprobar la segunda apertura. El historial del asistente se administra aparte.
4. **Conservar el modelo actual durante 1.3.** El documento de trabajo v2 y el esquema financiero v10 tienen evoluciones separadas. Revisar después los estados de proyecto en [TypeScript](../../src/model.ts#L1), [validación](../../src/storage.ts) y [Rust](../../src-tauri/src/workspace.rs#L59). Incorporar En curso o Finalizado requiere coordinar validación, filtros y herramientas.
5. **Respetar la actividad existente.** Conservar el cálculo de eventos de [App](../../src/App.tsx#L161) y el acceso local al motor para vencimientos, aunque se oculte Finanzas. Distinguir carga parcial de ausencia real. Conservar adelantos y repartos históricos sin reemplazos masivos de nombres.
6. **Controlar servicios y contexto.** Apagar el monitor implica detener consultas, intervalos, avisos y resultados tardíos. Al apagar el chat, resolver antes las operaciones en curso, evitar iniciar consultas nuevas y conservar borradores. Retirar un permiso se hace desde su ajuste específico. Volver a validarlo al ejecutar. Una sección oculta queda fuera de sugerencias y del contexto automático. Para consultarla expresamente, mostrar el origen y ofrecer reactivarla.

### Alcance mínimo después de aprobar

| Punto | Primer resultado a verificar |
| --- | --- |
| 1.3 | Perfil local, opciones persistentes y acceso a Personalización. Probar perfil nuevo, anterior, conflicto, reinicio y copia. No presentar como funcional un control cuyo efecto aún falte. |
| 1.4 | Navegación estable, nombre e inicial, Inicio con prioridades útiles y acceso a la captura. Si 1.6 sigue pendiente, ofrecer crear la primera lista en lugar de una acción que falle. |
| 1.5–1.7 | Fichas simples y comerciales, Bandeja de entrada, agenda personal y enlaces. Validar alcance de duplicación, búsqueda de bloques, horas y repetición antes de ampliar el modelo. |
| 1.8–1.9 | Comprobar compatibilidad financiera y comportamiento transversal de atajos, permisos, monitor, paleta y asistente. |
| Etapas posteriores | Bienvenida en 2.1. Dejar conversaciones independientes, hábitos y plantillas para la etapa 5. Evitar por ahora diseñadores de paneles y perfiles rígidos. |

<a id="pruebas"></a>

## Qué se comprobó

- **Demo aislada.** `npm.cmd run dev:pulso`, Edge con contextos nuevos y perfiles de Finanzas descartables. Se usó el 26/12/2026 como fecha fija en los recorridos por perfil. Ventanas de 1360 × 800 y 620 × 760, además de la compacta simulada a 450 × 600.
- **Casos sintéticos.** Documento v2 vacío, perfil de estudio, lista personal, ejemplos comerciales y documento v1. En los perfiles sin movimientos se simuló una respuesta financiera vacía en el navegador. Se repitieron los recorridos con el formato completo del auxiliar tras detectar que una respuesta mínima de prueba omitía datos de fecha. El error 503 fue inyectado expresamente.
- **Regresiones de la versión actual.** Pasaron [cobros de hoy y cambio de día](../../scripts/verificar_cobros_inicio.mjs), [contexto y destino de las tareas](../../scripts/verificar_destino_pulso.mjs) y [adjuntos en las cuatro superficies](../../scripts/verificar_arrastre_pulso.mjs).
- **Bocetos independientes.** Ocho escenas con ejemplos ficticios. Se probaron la captura en memoria, menú, nombre, dependencias, cancelar y confirmar la ocultación, recuperación de accesos y cambio de ancho. Se comprobó el ancho de las ocho escenas entre 390 y 1560 px en diez tamaños, con movimiento reducido. Los accesos ilustrativos, cuentas y acciones externas no realizan operaciones reales.
- **Alcance de la auditoría inicial.** En 1.1 y 1.2 no se ensayaron migraciones de la nueva configuración, instalación, restauración nativa, sondeos reales, atajos globales ni cuentas externas. Tampoco se midió el primer minuto con usuarios reales. Esas comprobaciones corresponden a los puntos posteriores.

<a id="aprobar"></a>

## Decisiones aprobadas en 1.2

1. Mantener Inicio, Proyectos, Checklists y Agenda como destinos estables, con Finanzas opcional y seis interruptores en Personalización.
2. Usar captura local en el centro sin IA y conservar el chat central cuando esté habilitado. Dar prioridad a hoy y garantizar acceso a pendientes anteriores.
3. Dar independencia a Clientes y Dominios. Pedir confirmación conjunta para activar los requisitos de Cobros y servicios.
4. Al ocultar, mantener visibles en Inicio y Agenda los compromisos existentes y permitir consultar su origen. La pausa, desconexión y revocación siguen siendo decisiones explícitas.
5. Guardar las preferencias del espacio por separado del documento y de las autorizaciones del equipo. Mantener intacto el flujo de perfiles anteriores.

**Estado.** Propuesta visual y decisiones técnicas aprobadas el 26/12/2026. [Perfil implementado en 1.3](CIERRE-1.3.md) · [Seguimiento del plan](../HOJA-DE-RUTA.md#seguimiento).
