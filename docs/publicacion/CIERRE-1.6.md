# Pulso · Captura rápida y checklists

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.6 implementado en la demo aislada**

## Empezar con una tarea

En Inicio sin asistente se puede escribir directamente. También se puede abrir [Ctrl + K → Anotar rápido](demo-listas-captura.png) desde otra pantalla. Si el espacio está vacío, la primera tarea y su **Bandeja de entrada** se guardan juntas. La bandeja es una checklist independiente que se puede renombrar, asociar a un proyecto o eliminar.

![Inicio con el campo de la primera tarea y su destino](demo-listas-inicio.png)

- **Enter** confirma. **Esc** descarta el borrador de Inicio o cierra la paleta. Cancelar deja el espacio intacto. Si falla la escritura se mantienen el texto y el destino para reintentar.
- Cuando ya hay listas se propone la última utilizada o la primera disponible. El selector muestra el proyecto si hay nombres repetidos. En Inicio, si desaparece el destino de un borrador, se pide elegir otro o aceptar la bandeja.
- La captura local funciona sin una cuenta de IA. El Inicio con asistente conserva su campo de conversación y el acceso a la paleta.

## Buscar y volver al bloque

El buscador de Checklists combina las coincidencias por nombre con las de tareas pendientes y hechas, párrafos y títulos de sección. Respeta el filtro de proyecto. Se puede escribir sin tildes y combinar palabras del texto y del contexto, por ejemplo, «citas club». Los resultados indican la lista, el proyecto y la sección cuando corresponde.

![Búsqueda de capítulo 2 en dos listas llamadas Bibliografía](demo-listas-busqueda.png)

La [paleta](demo-listas-paleta.png) mantiene el límite de 16 resultados al buscar. Ambos recorridos usan los identificadores de la lista y del bloque o la sección. Al elegir una tarea terminada se despliega **Hechas**. Se enfoca el texto y se lo lleva al centro de la vista. Al volver al índice se conserva la consulta.

Las filas tienen márgenes laterales y esquinas rectas. La entrada de los resultados dura 160 ms y la campana de la tarea aparece en 180 ms. Con movimiento reducido ambas son inmediatas. En una [ventana estrecha](demo-listas-estrecho.png) la fila conserva el ícono, el texto y la procedencia.

## Duplicar una checklist

El botón junto al lápiz y la acción de **Editar checklist** abren el formulario de copia. Si hay cambios de edición pendientes, primero hay que guardarlos o revertirlos. Se propone el nombre original con «· Copia», el mismo color y la misma asociación. Se puede cambiar cualquiera de los tres, incluso elegir **Sin proyecto**.

![Duplicación de Bibliografía como lista independiente de lecturas para el verano](demo-listas-copia.png)

La copia conserva el orden, las secciones, los párrafos con sus saltos de línea y el texto de las tareas. Cada elemento recibe una identidad nueva. Todas las casillas quedan desmarcadas. Los avisos se quedan en el original para evitar repeticiones en la agenda. La [misma función](../../src/model.ts) se usa al duplicar un proyecto con listas.

## Vincular un aviso

En el menú de una tarea pendiente, **Añadir aviso** propone un título a partir de su texto. Se puede ajustar el título, la fecha y la nota. El título guardado se conserva al editar la tarea. La campana permite volver al formulario. Desde Inicio y Agenda, **Ir a la tarea** abre el bloque de origen.

![Formulario de aviso con la lista y la tarea de origen](demo-listas-aviso.png)

| Acción | Efecto |
| --- | --- |
| Mover la tarea | El aviso viaja con el bloque y conserva su identidad. |
| Completar la tarea o convertirla en párrafo | El aviso queda en pausa. Al reabrir la tarea o volver a convertir el bloque en tarea, recupera su fecha y nota. |
| Eliminar el aviso | Se conserva la tarea. **Deshacer** recupera el aviso mientras la tarea siga disponible y sin otro aviso. |
| Eliminar la tarea | El aviso sale de la agenda junto con la tarea. **Deshacer** restaura ambos. |
| Eliminar la lista | Sus avisos desaparecen con sus bloques. Los avisos independientes siguen disponibles. |

Se admite un aviso por tarea. El campo opcional `reminder` vive en el bloque del documento v2. [TypeScript](../../src/storage.ts) y [Rust](../../src-tauri/src/workspace.rs) validan fechas, títulos, notas e identificadores únicos entre avisos vinculados e independientes. Se mantienen los documentos previos y el esquema de SQLite. La [agenda de Pulso](../../src-tauri/src/pulso_tools/queries.rs) consulta los avisos activos. Sus [herramientas de edición](../../src-tauri/src/pulso_tools/workspace.rs) reconocen los vinculados por identificador.

## Verificación

Se usó la [demo web aislada](../VERIFICACION.md) en `http://127.0.0.1:5174/`, con Edge sin ventana, perfiles descartables y datos ficticios. Las pruebas de Rust utilizaron datos de prueba. Se mantuvieron intactos la instalación personal y sus datos.

| Recorrido | Resultado |
| --- | --- |
| [Captura y checklists](../../scripts/verificar_checklists_configurables.mjs) | Pasaron la cancelación, el fallo de escritura, el reintento y la recarga desde los dos accesos. Se comprobó una sola bandeja y una sola primera tarea. También pasaron las copias con y sin proyecto, los identificadores nuevos y la comparación con el original. |
| Búsqueda y avisos | Pasaron las listas homónimas, el filtro, el foco en una tarea hecha, un párrafo y una sección, el traslado entre secciones, la conversión, la pausa, la reactivación, el retorno desde Inicio y Agenda y Deshacer. Se verificaron las animaciones y los anchos de 360, 390, 620, 940 y 1360 px. |
| Regresiones web | Pasaron `inicio_configurable`, `perfil`, `proyectos_configurables`, `funciones`, `etapa_2`, `etapa_3`, `etapa_5`, `crud_completo`, `destino_pulso` y `finanzas_modelo`. Incluyen arrastre, teclado, Concentración, enlaces, Agenda, avisos independientes y captura de gastos. |
| Rust y compilación | 143 pruebas aprobadas, una ignorada y dos del motor opcional de dictado excluidas según la guía. Pasaron el formato de Rust, `cargo check` con `pulso-demo`, `npm.cmd run build:pulso` y `npm.cmd run build`. |

**Siguiente punto · 1.7.** Generalizar Calendario, recordatorios y Vencimientos. Queda para ese punto definir horarios, duración, repetición y cambios de fecha. La interfaz se verificó en la demo web. No se ejecutó la aplicación nativa ni se instaló una versión nueva.
