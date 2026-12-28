# 2.2 · Estados vacíos y recuperación

**26 de diciembre de 2026 · [Plan de publicación](../HOJA-DE-RUTA.md#etapa-2) · Demo web y Pulso Pruebas para Windows**

Al abrir un espacio nuevo, cada sección ofrece un primer paso. Si hay contenido que no se ve por una búsqueda, una fecha o un permiso, Pulso indica cómo recuperarlo. Si falta información de una fuente, conserva el trabajo local y permite volver a consultar.

[Proyectos](demo-vacio-projects.png) · [Ventana de 360 px](demo-vacio-projects-360.png) · [Primera checklist](demo-vacio-lists.png) · [Agenda incompleta](demo-vacio-agpartial.png) · [Informes](demo-vacio-reports.png)

## Criterios de implementación

1. Comprobar sección visible, autorización, estado de la lectura y alcance de los datos antes de interpretar una lista vacía. Un espacio sin actividad, una selección sin coincidencias, un importe cero y una tarea resuelta tienen significados distintos.
2. Mantener el mes, la moneda, el espacio, la colección y los filtros que no se están limpiando. Volver al buscador al limpiar el texto y al botón **Todos** al restablecer el filtro de Agenda. Los formularios conservan las confirmaciones y validaciones existentes.
3. Usar [EmptyState](../../src/EmptyState.tsx) para la presentación. Cada pantalla conoce la causa y proporciona la acción. Las ilustraciones son decorativas. Se reutilizan los íconos con relieve de la bienvenida y se conservan las filas rectas con margen lateral. Ver [criterios visuales](../../DESIGN.md).
4. Mantener la transición del contenedor cuando ya existe. Las entradas locales se resuelven en 160 a 200 ms con hasta 5 px de desplazamiento. El cambio de foco no vuelve a iniciarlas. El gesto de búsqueda espera 450 ms. El indicador visual de lectura espera 180 ms, sin demorar el contenido. Se distinguen mensajes de estado y alertas, con botones separados del texto anunciado.
5. [useFinance](../../src/useFinance.ts) descarta las respuestas anteriores a la última lectura o escritura. Inicio, Agenda, Finanzas y la paleta reciben el estado de la consulta. Una actualización fallida conserva el último resultado válido y ofrece reintentar la lectura. [Informes](../../src/FinanceReports.tsx) tiene su propio reintento para el cálculo. Ningún reintento de lectura repite una operación.
6. Las acciones de alta y captura reutilizan los formularios y el guardado local. Mostrar un estado vacío no crea registros, no habilita herramientas ni solicita permisos. Se conservaron el formato de los datos, las migraciones y los comandos del backend.

## Inventario por pantalla

Las tablas registran el estado inicial y la acción de cada superficie. Incluyen las respuestas existentes que se conservaron, como el compositor, las copias, la voz y la restauración. Los enlaces a imágenes muestran capturas de la implementación con datos de prueba. La configuración inicial de las integraciones se trata en 2.3.

### Entrada y organización

| Pantalla | Condición | Qué mostrar y qué hacer |
| --- | --- | --- |
| Arranque y perfil | Espacio ilegible, perfil no validado | Mantener el error de lectura y **Volver a intentar**. Una lectura fallida no autoriza crear otro perfil. Conservar el borrador de bienvenida y el estado de migración. |
| Bienvenida | Nueva, interrumpida, omitida o finalizada | Conservar 2.1. No volver a mostrar el recorrido porque la última colección haya quedado vacía. |
| Inicio sin IA | Sin listas ni proyectos | Conservar «Anotá tu primera tarea», captura en Bandeja de entrada, **Nueva checklist** y **Crear aviso**. Retomar aparece con contenido. Evitar otra ilustración junto al dispositivo. |
| Inicio con IA | Sin conversación, cuenta desconectada o consulta en curso | Mantener el compositor y las sugerencias disponibles según el perfil. Si hace falta conexión, ofrecer **Cuenta** sin perder el texto. Conservar la captura local por la paleta. |
| Hoy y Pendientes | Todo resuelto, filtro vacío o lectura incompleta | Mantener «Todo al día» solo si se comprobó el conjunto. Si un filtro oculta pendientes, volver a **Todas** desde la barra. En carga o error conservar las filas locales. Gesto de cierre solo al resolver el último pendiente. |
| [Proyectos](demo-vacio-projects.png) | Sin grupos ni proyectos | **Nuevo proyecto** junto a la explicación. **Nuevo grupo** queda secundario. Eliminar el recuento sin información y las dos altas equivalentes. |
| Grupos y archivados | Grupo todavía vacío, solo archivados o archivo vacío | Preservar el grupo y sus opciones. Dejar disponibles las acciones del grupo y **Nuevo proyecto**. Si solo hay archivo, **Ver archivados**. En archivo vacío, **Ver proyectos**. |
| Búsqueda de proyectos | Nombre, grupo o estado sin coincidencias | **Limpiar búsqueda** borra el texto. Si el problema es el grupo o el estado, ofrecer restablecer ese criterio dentro de la colección actual. Mantener contraídos los grupos que ya lo estaban. |
| Vista previa | Hay proyectos y ninguno seleccionado | Conservar la indicación de apuntar o enfocar una fila. El panel lateral desaparece si ya no hay filas. |
| Ficha de proyecto | Sin listas, sin fechas, sin tareas o sin relaciones | **Nueva checklist** para el proyecto. Conservar **Asociar existente** cuando haya opciones. **Añadir fechas** sigue siendo opcional. No pedir clientes, dominios o cobros en un perfil que los ocultó. |
| [Checklists](demo-vacio-lists.png) | Sin listas | **Nueva checklist** o **Anotar una tarea**. La segunda acción reutiliza la captura local. Cancelar no crea una Bandeja vacía. |
| [Búsqueda de listas](demo-vacio-searchlists.png) | Búsqueda por nombre o contenido y filtro de proyecto | Considerar tanto listas como coincidencias internas antes de anunciar vacío. Limpiar texto y mantener el proyecto. Si la causa es solo el proyecto, **Limpiar filtros**. |
| Editor | Documento sin bloques | Mantener **Tarea**, **Párrafo** y **Nueva sección**. Ocultar el progreso 0/0. No inyectar contenido de ejemplo en el documento. |
| Editor con notas, secciones vacías o todas hechas | Sin tareas abiertas | Conservar notas, controles de inserción, Hechas y Deshacer. Nunca mostrar una primera bienvenida por haber completado tareas o filtrado contenido. |
| Paleta rápida | Búsqueda global sin resultados, captura incompleta o error al guardar | Distinguir consulta vacía de consulta sin coincidencias. Ofrecer **Anotar rápido** respetando el texto sin guardarlo. Conservar el destino y las acciones elegibles por perfil. |



### Agenda y vencimientos

| Pantalla | Condición | Qué mostrar y qué hacer |
| --- | --- | --- |
| Calendario mensual | Mes sin fechas | Conservar la cuadrícula y **Nuevo aviso**. El día elegido sigue abriendo su detalle. Una indicación de que el mes está libre requiere todas las fuentes pertinentes. |
| [Lista del mes](demo-vacio-listmonth.png) | Sin avisos, entregas ni vencimientos tras completar la lectura | Nombrar el mes elegido. **Nuevo aviso** abre el formulario existente. El mes de navegación y la fecha del aviso no se cambian sin intervención de la persona. |
| [Lista filtrada](demo-vacio-agendafilter.png) | El filtro oculta registros del período | Nombrar el tipo y el mes. **Ver todo diciembre** restablece el tipo, mantiene mes y vista, y devuelve el foco a Todos. Si tampoco hay eventos sin el filtro, explicar el período. |
| Día seleccionado | Día libre, filtro activo o fuente incompleta | Mantener la fecha del diálogo. Ofrecer **Nuevo aviso** para ese día, mostrar todos los tipos si hay eventos ocultos o señalar que falta información. |
| [Clientes](demo-vacio-clients.png) | Ningún cliente | **Nuevo cliente**. Permitir empezar por el contacto sin exigir proyecto, cuota ni entidad comercial. |
| Dominios | Ningún dominio | **Nuevo dominio**. Explicar renovación y responsable. Registrar un gasto sigue siendo opcional. |
| Suscripciones | Sin suscripciones personales | **Nueva suscripción**. Distinguir próxima fecha y débito confirmado. |
| Avisos | Sin avisos propios ni asociados | **Nuevo aviso**. Si hay avisos anteriores o series sin próxima fecha, conservarlos como historial. |
| Carga, error de lectura y [lectura parcial](demo-vacio-agpartial.png) | No llegó la fuente financiera, falló o solo hay avisos locales | Mostrar qué falta. Durante la carga se puede abrir el registro y consultar su estado. Conservar avisos y entregas disponibles, período y filtro. **Volver a intentar** actualiza los datos, sin volver a crear registros. Un filtro exclusivamente local se resuelve con la fuente local. |
| Ficha de cliente, servicio, cobro, renovación y pago | Sin relación, sin próximas cuotas, cobro pausado o sin historial | Explicar la condición concreta. Mostrar acciones válidas del registro. No sugerir cobrar ni renovar si falta cargar el origen. |
| Origen oculto o inexistente | Referencia desde Inicio, Agenda o conversación | Sección oculta ofrece **Abrir Personalización**. Registro no disponible conserva la conversación y permite volver. Mantener el identificador original hasta resolver el destino. |

### Finanzas

| Vista | Condición | Qué mostrar y qué hacer |
| --- | --- | --- |
| Apertura y [error](demo-vacio-finerror.png) | Consulta sin resultado válido | Evitar importes, botones que dependan de cuentas aún desconocidas y mensajes de primera operación. **Volver a intentar** usa la lectura existente. Si hay datos previos, marcarlos como pendientes de actualización. |
| Resumen | Cuenta General sin saldo, saldo cero o sin cuentas activas | Conservar **Completar saldo** cuando el saldo es desconocido. Mostrar un cero confirmado como importe. Sin cuentas activas, orientar a Cuentas. Conservar el contexto de espacio y moneda. |
| Resumen, actividad y próximos pagos | Sin movimientos este mes o sin compromisos en siete días | Si nunca hubo actividad, conservar las altas de ingreso y gasto. Si hay otro período con actividad, ofrecer cambiar período. Evitar repetir altas en cada bloque. |
| Movimientos | Colección vacía, período vacío, cuenta sin actividad o filtros sin resultados | Distinguir base, período y selección. Conservar **Limpiar filtros** donde ya existe, sin duplicarlo en el centro. Respetar el filtro de cuenta y el historial sin detalle por fecha. |
| Cuentas, categorías y tarjetas | Sin saldo inicial, sin cuentas activas, sin tarjetas o sin categorías propias | Ofrecer definir saldo, revisar cuentas, crear una tarjeta o administrar categorías cuando corresponda. No tratar una tarjeta o categoría opcional como requisito. |
| Gestión empresarial y economía del proyecto | Sin socios, sin regla, sin presupuesto o sin pendientes | **Sin socios** es una configuración válida. Conservar las acciones existentes de regla, presupuesto y participante. Distinguir selección vacía de adelantos recuperados. |
| Planificación | Sin previsiones, préstamos, metas, presupuestos, gastos compartidos o recurrentes | Mensaje breve junto a cada alta habilitada. Mantener saldos pendientes y datos parciales. No repetir ilustraciones en los paneles. |
| [Informes](demo-vacio-reports.png) | Consulta válida sin actividad fechada ni comparativo útil | Mantener período, moneda, agrupación y filtros. Sustituir la gráfica vacía y los rankings repetidos por una explicación y **Ver movimientos**. Si hay datos anteriores, conservar la comparación. |
| Informes con límites | Falta una cotización, desglose, filas, datos previos o falla el cálculo | Priorizar la advertencia real. Conservar **Cargar cotización** o la vista por moneda. Indicar la cobertura del informe y ofrecer reintento cuando corresponda. Un neto cero con operaciones siempre conserva su análisis. |
| Importación y exportación | Sin archivo, archivo inválido, sin filas elegibles o selección sin exportar | Mantener plantilla, inspección y corrección de filas. Permitir volver a elegir archivo. Explicar por qué una acción no está disponible, sin confirmar escrituras automáticamente. |

### Asistente, Ajustes y utilidades

| Superficie | Condición | Qué mostrar y qué hacer |
| --- | --- | --- |
| Chat principal | Conversación inicial o historial sin mensajes | Conservar el dispositivo, el campo y las sugerencias elegibles. Una conversación nueva no implica que falten permisos. |
| Chat flotante, lateral y compacto | Contexto vacío, referencia oculta, sin conexión o envío fallido | Mantener el campo disponible y explicar el estado junto al compositor. Mantener el texto, adjuntos, módulo y selección. Ofrecer quitar la referencia, abrir Personalización o Cuenta, según la causa. Evitar ilustraciones que desplacen el campo. |
| Selector de referencias e historial | Sin resultados o pantalla no habilitada | Limpiar la búsqueda o volver al contexto disponible. No mostrar una herramienta oculta como si estuviera vacía. |
| Personalización | Herramienta desactivada, conflicto o fuente no disponible | Respetar opciones y advertencias pendientes. Mantener **Revisar bienvenida**, conservar borradores y permitir comparar antes de sustituir datos. |
| [Cuenta](demo-vacio-noaccount.png) y Conexiones | Sin sesión de ChatGPT o sin servicio conectado | Ofrecer un paso a la vez. **Ir a Cuenta** si falta la sesión. Con sesión válida, elegir la conexión. Mantener el trabajo local disponible. |
| Permisos y acceso | En pausa, permiso insuficiente, permiso revocado o selección vacía | **Reanudar acceso** solo si está en pausa. **Revisar permisos** si el alcance no alcanza. **Volver a autorizar** si corresponde. **Elegir carpetas** o calendarios para una selección vacía. Distinguir sin resultados en esta página de una búsqueda completa sin coincidencias. |
| [Carpetas locales](demo-vacio-nofolder.png) | Ninguna carpeta compartida | Explicar el alcance. **Agregar carpeta** lleva al consentimiento existente. No conceder acceso, leer archivos ni cambiar permisos por mostrar el estado. |
| Memoria | Sin preferencias guardadas | Mantener el campo de nueva preferencia. El ejemplo es texto explicativo y no se envía ni se guarda. |
| Voz y sonidos | Sin modelo, sin permiso de micrófono o dictado desactivado | Distinguir instalación, permiso y preferencia. Conservar la escritura y el control independiente del dictado. La configuración detallada queda para 2.3. |
| Escritorio y acceso flotante | Atajo ocupado o superficie desactivada | Explicar el conflicto junto al atajo o permitir reactivar la superficie. No suponer que falta una sesión. |
| Agentes, actividad y cuotas | Sin fuente, sin conversaciones, filtro vacío, cuota desconocida o lectura fallida | Mensaje según la fuente. Ofrecer quitar filtros o revisar la configuración solo cuando sea útil. Evitar rutas internas como explicación principal y porcentajes ficticios. |
| Datos y copias | Sin carpeta, sin copia registrada, lectura fallida o archivo inválido | Conservar la selección de carpeta y la creación explícita de copias. Una lectura fallida no equivale a ausencia. Rechazar un archivo inválido preserva el espacio actual. |
| Guardado y recuperación | Error explícito o de autoguardado, conflicto o acción interrumpida | Mantener el borrador, el texto y el foco. Reintentar la operación original de forma segura. El resultado de una creación se confirma únicamente después de guardar. |


## Verificación

- **Demo web** en `127.0.0.1:5174`, Edge y perfiles temporales. [El recorrido de estados vacíos](../../scripts/verificar_estados_vacios.mjs) comprueba primeras acciones y cancelación, buscadores, foco con teclado, movimiento reducido, las cuatro altas de Agenda, cambio de año, cargas demoradas, fallos, reintentos y respuestas fuera de orden. Incluye el acceso en pausa, la cuenta de ejemplo desconectada y el consentimiento de carpetas sin marcar. Prueba anchos de 1360, 780, 390 y 360 px según la vista.
- **Finanzas** con registros ficticios en SQLite. Dos movimientos de igual importe y signo opuesto conservan la evolución y el detalle. Al mes siguiente se conserva la comparación anterior. Al avanzar otro mes se explica que ambos períodos están vacíos. Se verificaron también cotizaciones, consolidación y filtros.
- **Windows** con [el recorrido de bienvenida](../../scripts/verificar_bienvenida_windows.py) y [el del asistente](../../scripts/verificar_pulso_windows.py) sobre `pulso-pruebas.exe`, compilado sin instalador. En un perfil nuevo se activó Finanzas de forma explícita. Se probaron las vistas sin datos, cancelar, guardar una tarea, reiniciar y limpiar una búsqueda. Se comprobaron además la copia y restauración, el chat compacto, la referencia compartida y los controles de asistencia con datos aislados.
- **Regresiones web**. Bienvenida, perfil, Inicio, proyectos, checklists, Agenda, finanzas configurables, vistas, informes, asistente, Ajustes, gestos, Retomar y radar de agentes. Comandos en [Verificación](../VERIFICACION.md).
- **Compilación**. TypeScript y Vite en ambos modos, compilación nativa de la demo y formato de Rust. Pasaron 155 pruebas de Rust, una quedó ignorada por la batería y dos del motor opcional de dictado quedaron excluidas según la guía.
- **Límites**. Se revisaron roles, etiquetas y navegación con teclado. Queda pendiente la prueba manual con un lector de pantalla. Las cuentas y conexiones fueron simuladas, sin credenciales ni permisos reales. No se actualizó la instalación personal.

**Siguiente punto · 2.3**. Revisar la configuración voluntaria de IA, Google, carpetas, voz y agentes, incluidas cancelación, desconexión y recuperación.
