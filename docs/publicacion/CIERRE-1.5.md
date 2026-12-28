# Pulso · Proyectos personales y comerciales

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.5 implementado en la demo aislada**

La ficha se adapta a lo que usa cada proyecto. Una tesis puede convivir con un trabajo para un cliente en el mismo espacio. Desde los tres puntos junto a **Editar proyecto** se abren las opciones para asociar un cliente o dominio, ver el resumen económico, duplicar, archivar o recuperar.

![Tesis de grado con tres checklists, 10 de 18 tareas hechas y acceso a la siguiente tarea](demo-proyecto-tesis.png)

[Ventana de 620 × 760](demo-proyecto-estrecho.png) · [Duplicación](demo-proyecto-duplicar.png) · [Bocetos aprobados](REVISION-1.md#bocetos)

## Decisiones de uso

| Acción | Qué se guarda y qué se conserva |
| --- | --- |
| Crear | Se propone **En curso**. El grupo y las fechas son opcionales. Se ofrecen los grupos del espacio y la creación de uno propio. |
| Cambiar el estado | **Planificado**, **En curso**, **En pausa** y **Finalizado** conviven con **En desarrollo**, **En mantenimiento** y **Pausado**. Se pueden editar y filtrar los siete. Inicio y la respuesta local sobre proyectos activos cuentan En curso, En desarrollo y En mantenimiento fuera del archivo. |
| Entregar | La fecha real se puede registrar con o sin fecha prevista. Solo la entrega real retira una entrega programada de la agenda. Quitar la fecha prevista conserva una entrega ya registrada. Reabrirla vuelve a mostrar la prevista si corresponde. El estado del proyecto y los servicios siguen independientes. |
| Archivar | Se conserva el registro original con su estado, fechas, listas y relaciones. Sale de la colección habitual de Proyectos y de su franja Retomar. El botón **Archivados** permite buscarlo, filtrar y recuperarlo. La paleta identifica los proyectos archivados. Las listas siguen accesibles y los compromisos mantienen su calendario. |
| Duplicar | El formulario propone **Planificado** y permite revisar nombre, grupo, descripción, color y fechas. Las fechas se dejan en blanco. Se puede omitir la copia de listas. Si se incluyen, se conservan orden, títulos, tareas y párrafos, con casillas reiniciadas e identificadores nuevos para el proyecto, las listas, las secciones y los bloques. |
| Guardar la copia | Se crea en una sola escritura del espacio. Cancelar o fallar antes de guardar deja intacto el original. Los clientes, servicios, dominios, presupuestos, movimientos y saldos quedan en el proyecto de origen. El estado de archivo, la entrega y los avisos tampoco se duplican. |

## Una ficha según el uso

- **Estudio.** El progreso considera las tareas de todas las listas y excluye los párrafos. La próxima tarea se busca primero en la última lista utilizada si pertenece al proyecto. Después se recorren las demás en orden. El acceso enfoca el bloque concreto y al regresar recupera el foco.
- **Clientes sin cobros.** Se puede asociar un contacto informativo sin crear cuotas ni ingresos. El contacto aparece sin importes y el presupuesto queda oculto. Un cliente con historial mantiene sus registros aunque se oculte Cobros y servicios.
- **Trabajo comercial.** Los vínculos visibles ocupan el lateral de la ficha. Si Cobros y servicios está habilitado, el resumen aparece al existir actividad vinculada o al solicitarlo desde las opciones. La consulta sin actividad es temporal hasta que se registra un acuerdo o movimiento. El selector respeta el espacio y la moneda.

![Proyecto con cliente, dominio y resumen de Empresa en pesos](demo-proyecto-comercial.png)

**Cómo leer las cifras.** El presupuesto corresponde al acuerdo, lo cobrado a los ingresos registrados y lo que queda por cobrar a las cuentas abiertas más las cuotas pendientes hasta hoy. En el ejemplo hay un abono mensual, por eso restar lo cobrado al presupuesto puede dar un valor distinto de la deuda exigible. **Detalle económico** muestra también el pendiente del acuerdo, gastos, resultado de caja, vencidos, cuentas por pagar y las acciones de cada cuenta. **Ver en Finanzas** abre la gestión del proyecto.

## Compatibilidad y movimiento

- Se mantuvo el documento de trabajo v2. El campo opcional `archived` se valida al leer el espacio en [TypeScript](../../src/storage.ts) y [Rust](../../src-tauri/src/workspace.rs). Los documentos anteriores conservan sus estados y asociaciones. No se modificó el esquema financiero.
- Las herramientas de Pulso admiten los nuevos estados, proponen En curso al crear y distinguen los proyectos archivados en las consultas y opciones de destinos homónimos.
- Las entradas de la ficha usan las transiciones comunes. El cambio de colección y de moneda dura 140 ms. La selección y el progreso usan 180 ms. Se mantienen el margen lateral, las esquinas rectas y la preferencia de movimiento reducido.

## Verificación

Se ejecutó la [guía de pruebas](../VERIFICACION.md) con Edge sin ventana sobre `http://127.0.0.1:5174/`, perfiles descartables, datos ficticios y bases temporales. Las capturas se tomaron en la demo web.

| Recorrido | Resultado |
| --- | --- |
| [Proyectos configurables](../../scripts/verificar_proyectos_configurables.mjs) | Pasaron los siete estados, el foco en el bloque pendiente y el retorno, la entrega independiente, el archivo con recarga y recuperación, la copia con y sin listas, cancelación, error y reintento sin duplicados. Se compararon los identificadores, el contenido y el historial financiero. Se probó un contacto sin cobro y se revisaron las dos fichas en seis tamaños de 360 × 520 a 1360 × 800. |
| [Proyectos](../../scripts/verificar_proyectos.mjs) y [grupos](../../scripts/verificar_grupos.mjs) | Pasaron la migración desde v1, edición y filtros de grupos, dos servicios para el mismo cliente, vínculo de un servicio con historial, renovación con un solo gasto y entrega reversible en Agenda. |
| Regresiones web | Pasaron `etapa_2`, `funciones`, `etapa_3`, `etapa_5`, `inicio_configurable`, `perfil`, `finanzas_profesional` y `crud_completo`. Se revisaron teclado, movimiento reducido, Agenda, ajustes entre ventanas y operaciones financieras desde la ficha. |
| Rust y compilación | 141 pruebas aprobadas, una ignorada y dos del motor opcional de dictado excluidas según la guía. Pasaron el formato de Rust, `cargo check` con `pulso-demo`, `npm.cmd run build:pulso` y `npm.cmd run build`. |

**Límites.** La interfaz se probó en la demo web. No se abrió la aplicación de escritorio ni se ejecutó un instalador. Se mantuvieron intactos la instalación personal y sus datos.

**Siguiente punto · 1.6.** Mejorar la captura rápida de tareas y las checklists. Quedan para ese punto la primera tarea sin lista previa, la duplicación de una lista independiente, la búsqueda en el contenido y la revisión de recordatorios.
