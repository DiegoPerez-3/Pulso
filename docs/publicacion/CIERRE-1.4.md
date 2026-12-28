# Pulso · Inicio y navegación según el perfil

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.4 implementado y verificado en la demo web**

Con el asistente apagado, elegí una checklist en el campo central y escribí una tarea. **Enter** la guarda y **Esc** descarta el borrador. A la izquierda están los compromisos y a la derecha las listas que podés retomar. Desde **Perfil → Personalización** podés cambiar las herramientas visibles.

![Inicio de estudio con un examen para hoy, la próxima entrega y dos listas](demo-inicio-estudio.png)

[Primer uso](demo-inicio-vacio.png) · [Menú de perfil](demo-inicio-menu.png) · [Ventana estrecha](demo-inicio-estrecho.png) · [Propuesta aprobada](REVISION-1.md#bocetos)

## Qué cambia con el perfil

| Situación | Comportamiento |
| --- | --- |
| Sin listas ni asistente | Pulso ofrece crear la primera checklist o guardar un aviso. El espacio vacío no agrega ejemplos ni contadores en cero. La captura directa de la primera tarea queda para 1.6. |
| Con listas | La captura parte de la última lista disponible y permite elegir otra. Identifica el destino por su id. Al salir de Inicio conserva el borrador y su destino en la ventana. Un error de escritura permite reintentar con el mismo texto. |
| Hoy y Próximamente | Hasta dos filas de hoy y dos de los siete días siguientes. Incluye avisos, entregas, suscripciones, cobros, pagos y dominios. Si hay cobros habilitados y varios compromisos para hoy, reserva lugar para un cobro y otra obligación. El total de atrasos abre el detalle. Las cuotas se agrupan por cliente y moneda. |
| Retomar | Hasta dos listas con progreso y proyecto. Se priorizan la última checklist guardada y las abiertas durante la sesión. Si faltan, se completa con otras disponibles. Volver desde el editor devuelve el foco a la fila de origen. |
| Finanzas | Si hay actividad, el resumen desplegable indica espacio, mes y moneda. El enlace abre ese mismo Resumen. Si faltan datos de vencimientos, Inicio avisa que la consulta está incompleta. |
| Asistente y agentes | Al activar el chat vuelve la conversación central. El monitor de agentes se muestra según su propia preferencia y la disponibilidad de fuentes. |

![Inicio con chat, actividad de agentes de demostración y compromisos del perfil profesional](demo-inicio-profesional.png)

## Navegación y recuperación

- **Inicio, Proyectos, Checklists y Agenda** permanecen en la barra. Finanzas aparece al habilitarla. Las flechas verticales, Inicio y Fin recorren los destinos visibles. La búsqueda con **Ctrl + K** reconoce también «Vencimientos», que se conserva como identificador interno.
- **Perfil** mantiene Personalización, Ajustes y Datos y copias. Si se oculta Finanzas desde otra ventana con un formulario abierto, se conserva la edición hasta cerrarlo. Después se vuelve a Inicio.
- **Un compromiso existente** sigue visible en Inicio y Agenda aunque se oculte su herramienta. La [ficha de consulta](demo-inicio-recuperar.png) identifica qué hay que activar. Al guardar la preferencia, se abre el registro original por identificador.
- Las secciones entran en 180 ms con un desplazamiento de 5 px. Los filtros y el detalle financiero usan un fundido de 140 ms. Las filas mantienen esquinas rectas y espacio a los lados. Se respeta la preferencia de movimiento reducido y se evita repetir la entrada al volver desde una lista.

## Verificación

Se usó `npm.cmd run dev:pulso` en `http://127.0.0.1:5174/`, con Edge sin ventana, perfiles descartables y datos ficticios. Para los scripts que admiten distintos servidores se fijó `WEEKORA_TEST_URL` a esa dirección.

| Prueba | Resultado |
| --- | --- |
| [Inicio configurable](../../scripts/verificar_inicio_configurable.mjs) | Pasaron primer uso, estudio y trabajo profesional, error de escritura y reintento sin duplicado, recarga, borrador, foco, aviso, búsqueda, recuperación de un dominio y resumen por espacio, mes y moneda. Se revisaron diez tamaños desde 360 × 520 hasta 1560 × 970, con nombre largo, sin desborde horizontal ni superposición con la barra. |
| [Cobros de Inicio](../../scripts/verificar_cobros_inicio.mjs) | Con dos avisos, dos cobros y una renovación el mismo día, el detalle conservó los cinco compromisos. Al registrar una cuota quedaron cuatro. Se verificaron el cambio de día y los atrasos por cliente. |
| [Perfil](../../scripts/verificar_perfil.mjs) y [Proyectos](../../scripts/verificar_proyectos.mjs) | Pasaron el cambio de preferencias entre ventanas con un gasto en edición, la continuidad del chat, el historial asociado al proyecto, la renovación y la entrega reversible desde Agenda. |
| Regresiones | Pasaron `pulso_centro`, `ajustes_pulso`, `destino_pulso`, `panel_pulso`, `presencia_pulso`, `funciones`, `crud_completo`, `etapa_3`, `etapa_5`, `finanzas_profesional` y `finanzas_planificacion` de la [guía de verificación](../VERIFICACION.md). |
| Compilación web | Pasaron `npm.cmd run build:pulso` y `npm.cmd run build`, ambos con comprobación de TypeScript. |

**Límites.** Las pruebas cubren la demo web. No se ejecutaron el escritorio nativo ni el instalador. La instalación personal y sus datos quedaron intactos. Los horarios de los avisos corresponden a 1.7 y la revisión transversal de permisos y contexto a 1.9.

**Siguiente punto · 1.5.** Generalizar Proyectos. Contrastar una tesis con un trabajo comercial siguiendo las [fichas aprobadas](REVISION-1.md#bocetos).
