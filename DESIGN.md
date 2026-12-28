# Pulso · Diseño del espacio personal

El logo comparte la silueta cuadrada de esquinas redondeadas y los dos ojos blancos del acceso flotante. La carcasa de Inicio usa una imagen WebP frontal con transparencia. El dibujo de los ojos se superpone en canvas y mantiene el movimiento y las expresiones de Pulso.

Con el asistente habilitado, Inicio abre con Pulso y el campo de escritura centrados. Con el asistente apagado, la captura local de tareas ocupa el lugar principal. En ambos casos la barra nativa de la ventana usa el mismo gris `#151618` que el espacio de trabajo en las versiones de Windows compatibles. Conserva el nombre de la aplicación y los controles del sistema.

A la izquierda, **Hoy** destaca hasta dos compromisos del día y **Próximamente** muestra hasta dos de los siete días siguientes. Los atrasos se abren desde su total. La flecha permite consultar todos los pendientes. El acceso a Proyectos aparece cuando hay actividad. A la derecha, **Retomar** muestra dos checklists como máximo, con su proyecto y el avance de las tareas. En ventanas estrechas las columnas pasan debajo de Pulso.

Al activar Finanzas se puede desplegar el resumen del espacio si tiene actividad en el mes. Muestra período y moneda y abre ese mismo Resumen. El monitor de agentes aparece cuando está habilitado y tiene una fuente disponible. Al enfocar una barra o pasar el puntero, muestra el tiempo hasta el reinicio y la fecha y hora local cuando se conocen.

![Inicio sin IA con captura local, Hoy, Próximamente y Retomar.](docs/publicacion/demo-inicio-estudio.png)

[Inicio con el asistente y agentes](docs/publicacion/demo-inicio-profesional.png) · [Ventana estrecha](docs/publicacion/demo-inicio-estrecho.png)

## Composición y jerarquía

| Superficie | Decisión |
| --- | --- |
| Inicio sin asistente | La cara enfoca el campo de tarea local. El selector indica la checklist de destino. Enter confirma y Esc descarta el borrador. Sin listas, [Anotá tu primera tarea](docs/publicacion/demo-listas-inicio.png) muestra Bandeja de entrada junto al ícono de bandeja. Se crea al guardar. Debajo se mantienen Nueva checklist, Crear aviso y Ajustes. |
| Inicio con asistente | Al tocar la cara empieza el dictado y al volver a tocarla se transcribe al borrador. **Mi día** y **Proyectos** preparan preguntas editables. Al enviar o retomar una charla, Pulso se achica en 360 ms para dar lugar a los mensajes. |
| Prioridades | El orden depende de la fecha. Se incluyen avisos, entregas, suscripciones, cobros, pagos y dominios. Con Cobros habilitado, si hay más de dos compromisos del día se reserva una fila para un cobro y otra para un compromiso distinto cuando lo hay. El total de atrasos conserva el acceso a cada registro sin desplazar lo de hoy. El detalle de «Cobros pendientes» distingue los de hoy de los atrasados por cliente y mantiene el orden cronológico. El nombre, el contexto, el ícono y el plazo comparten una fila clicable. |
| Proyectos y editor | Retomar abre la siguiente checklist desde el índice agrupado de proyectos. La checklist tiene una columna de hasta 980 px con títulos de sección editables, casillas para tareas y calderones para párrafos. |
| Vencimientos y Finanzas | La cuadrícula del calendario delimita días. Mes y Lista comparten filtros. Finanzas separa el disponible de hoy, la actividad mensual y el saldo por recuperar. Las filas alinean los importes. |

## Cuotas, renovaciones y pagos

**Datos y copias** se abre desde el perfil. La revisión de la planilla muestra los totales de conciliación antes de las filas y agrupa los campos por cliente. Pago único y Acumulado distinguen la fecha efectiva conocida del historial sin desglose. La carpeta, la fecha de la última copia y el nombre del archivo quedan visibles en la misma ficha. Antes de restaurar, un resumen identifica el archivo y las cantidades que se van a recuperar. Los pasos comparten el diálogo de Pulso y el foco pasa al título de confirmación.

Desde Inicio y Agenda se abre la misma ficha. Al ocultar una herramienta, la consulta del compromiso conserva el origen y permite volver a habilitarla desde Personalización. El nombre del cliente, dominio o servicio es el título. Las fechas y los importes se ordenan en pares de etiqueta y valor. El estado siempre se escribe en palabras, también cuando lo acompaña un color. Los avisos de hoy y mañana aparecen junto al calendario en escritorio y sobre él en ventanas estrechas.

En **Agenda**, la pestaña **Calendario** reúne las vistas [Mes](docs/publicacion/demo-agenda-mes.png) y [Lista](docs/publicacion/demo-agenda-lista.png). La pestaña [Avisos](docs/publicacion/demo-agenda-avisos.png) muestra una fila por registro o serie. El título del calendario reserva espacio para el mes más largo. Las flechas, Hoy y los filtros mantienen su posición al cambiar de período. En ventanas angostas, Mes, Lista y Nuevo aviso pasan juntos debajo del mes. Las pestañas pueden ocupar dos líneas y el subrayado sigue a la opción elegida.

Los avisos con horario se ordenan por hora local antes de los de día completo. En Mes se ve la hora de inicio. En Lista se lee el intervalo y la frecuencia debajo del título, en azul hielo con cifras de ancho fijo. **Hoy y mañana** se mantiene junto al calendario o encima en [ventanas estrechas](docs/publicacion/demo-agenda-estrecho.png). Al pasar el puntero o enfocar un aviso, se destaca la fecha individual de la serie. Los filtros **Con hora** y **Recurrentes** aparecen cuando hay avisos de ese tipo.

El [formulario de aviso](docs/publicacion/demo-agenda-turno.png) y la [paleta](docs/publicacion/demo-agenda-paleta.png) comparten los campos de fecha, repetición y horario. Al elegir una frecuencia se muestra el límite opcional. Al añadir hora se ofrece duración y una vista previa del intervalo. El contenedor cambia de altura en 180 ms. Los campos entran en 160 ms con 4 px de recorrido y opacidad. Con movimiento reducido ambos cambios son inmediatos. Al [editar una serie](docs/publicacion/demo-agenda-edicion.png), la fecha seleccionada y el alcance de la edición se leen antes de las acciones.

Al señalar un aviso de **Hoy y mañana** o enfocarlo con el teclado, se destaca el evento por su identificador en Mes o Lista. Si está en **Ver más**, se realzan el día y ese botón. La selección de mes y los filtros siguen vigentes. El número abre el detalle del día y el nombre abre la ficha del evento.

En **Mes**, cada día del mes activo reserva una zona para **+** a la derecha del número. Aparece al señalar la celda o enfocarla y queda visible en pantallas táctiles. Tanto ese botón como **Nuevo aviso** en el detalle del día abren el formulario con la fecha elegida. Cancelar devuelve el foco al origen. Si se cambia la fecha y se guarda, el calendario va al mes de destino y señala el aviso o su día.

Al cerrar una ficha, el foco vuelve al botón de origen. Si desapareció, se busca el evento, su día y finalmente el control de vista activo, en ese orden. Al reprogramar un aviso, el foco acompaña al aviso en su nueva fecha.

En la ficha del cliente, cada cuota se identifica por el mes cubierto. Al cobrarla se elige la fecha efectiva y, si corresponde, se puede incluir el mes siguiente en un solo ingreso. La ficha del dominio presenta juntos el importe, el período y la próxima fecha sugerida. La ficha de suscripción distingue el precio del plan del débito confirmado en ARS. Tras confirmar se actualiza la ficha y se anuncia el resultado en el mismo diálogo. Se destaca el total cobrado, el próximo vencimiento del dominio o el último débito según la operación guardada. Editar una fecha conserva el historial de pagos. Si falla el guardado, el formulario mantiene los valores para reintentar.

**Finanzas** abre en **Personal** en una base nueva y conserva **Empresa** cuando hay historial comercial. El espacio se elige junto al título. La moneda aparece como segundo selector si el espacio tiene cuentas de distintas monedas. **Registrar** queda a la derecha. El subrayado distingue **Resumen**, **Movimientos** y **Cuentas**. En espacios profesionales se suma **Gestión**. Personal y los espacios creados por el usuario ofrecen **Planificación**. Desde la configuración de cuentas se pueden ocultar las vistas opcionales de cada espacio. Los accesos directos siguen abriendo su destino. El período reserva el ancho del mes más largo. En una ventana estrecha baja a una línea propia junto a las pestañas.

Las cifras principales de Finanzas comparten un fondo de grafito iluminado con borde fino y sombra suave. Los movimientos quedan sobre el fondo de página. Los próximos pagos, el reparto y los presupuestos ocupan una columna secundaria de menor contraste. Las esquinas redondeadas se reservan para los paneles, los controles y los íconos. El fondo de cada fila conserva **esquinas rectas** al pasar el puntero o enfocar con teclado, con el espacio lateral de `--list-row-inset`.

**Resumen** agrupa el indicador principal y la actividad mensual en una sola superficie. El divisor se vuelve horizontal al apilar los datos. El rótulo de la cifra permite elegir el indicador por espacio y moneda. La cifra abre su detalle. **Deuda pendiente** reúne los importes que quedan por pagar y excluye los saldos a favor. Personal destaca el disponible de hoy. Una apertura desconocida muestra **Saldo inicial pendiente** y permite seguir registrando. Un cero confirmado se muestra como importe. El gráfico se dibuja solo si se pueden reconstruir los últimos 30 cierres. El puntero y las flechas permiten consultar cada día.

El mes modifica ingresos, gastos, diferencia, movimientos y categorías. El saldo de hoy, los vencidos y los próximos siete días mantienen su corte. Empresa en pesos destaca los adelantos por recuperar cuando existen aportes o un reparto histórico. Sin ellos, empieza con **Dinero disponible**. El indicador elegido por la persona tiene prioridad. La barra parte de la proporción real. **Reintegros por gasto** y la lista de suscripciones empiezan cerrados. Los pagos confirmados y las cuotas cobradas empiezan abiertos. La tabla de reintegros se desplaza dentro del panel. Los planes en USD mantienen el último débito real en pesos.

**Movimientos** reúne la búsqueda y los filtros. Una franja de grafito muestra los subtotales de la selección. Los ingresos llevan signo positivo y los gastos, negativo. Las transferencias se muestran con doble flecha en el espacio y con el signo correspondiente al abrir una cuenta. Las cifras usan dígitos tabulares. En ventanas angostas el importe puede bajar debajo de la fecha y sigue alineado a la derecha. La cuadrícula de Resumen pasa a una columna con menos de 860 px de contenido disponible, también al acoplar Pulso.

**Cuentas** muestra el total disponible antes de la lista de cuentas, sus saldos, aperturas y accesos al historial. **Transferir** requiere dos cuentas activas en la misma moneda. El formulario comparte los segmentos de tipo, espacio, cuenta, fecha, descripción e importe. **Más opciones** agrupa medio de pago y proveedor. Vincular una cuota conserva la entrada existente. Una copia pide una nueva fecha. Al cerrar una ficha se recupera la fila o una vecina si desapareció.

**Gestión** muestra **Sin socios** y la prioridad de reintegro junto a **Nueva regla**. El formulario de reparto parte de los participantes configurados y puede quedar vacío. Registrar un adelanto revela **Aportante** junto a **Tipo de gasto**. En una renovación, el nombre acompaña al importe y la fecha solo si se elige registrar el adelanto. Los campos aparecen en 160 ms con opacidad y un desplazamiento de 3 px. Con movimiento reducido aparecen de inmediato. La revisión de la planilla muestra un campo por gasto y mantiene los importes alineados a la derecha.

**Informes** conserva la navegación subrayada en todos los espacios. Primero se eligen período y actividad. Los filtros adicionales se despliegan bajo demanda. La comparación muestra ahorro, ingresos y gastos, con el anterior y la variación junto a cada importe. A partir de 860 px de contenido, el gráfico acompaña a la cifra principal. Debajo quedan los grupos, las filas y, con fecha propia, los saldos acumulados. La tabla tiene desplazamiento interno. El detalle conserva el filtro y devuelve el foco a la fila.

Las barras de evolución indican el signo por su posición respecto de cero. El verde y el tono arena refuerzan la distinción. La escala y la lectura puntual se ven junto al gráfico. Las flechas recorren valores y Enter abre las fechas elegidas. El indicador de agrupación usa la misma marca móvil que los demás selectores. Las barras entran por opacidad en 200 ms y cambian de posición y escala en 180 ms. Las cifras usan la transición de Resumen. Con movimiento reducido se presentan los valores finales de inmediato.

En **Cuentas**, la conversión muestra las dos cuentas y el importe recibido antes de confirmar. En **Movimientos**, la revisión de archivos muestra por fila la inclusión, las coincidencias y los errores. Los dos formatos de exportación se ofrecen junto a la cantidad de registros. Ver [capturas de Informes, conversión, importación y Pulso](docs/finanzas/CIERRE-5.md).

**Planificación** mantiene el selector de mes y la cifra protagonista. El saldo estimado abre su cálculo. Con una apertura pendiente se ofrece la variación prevista. La agenda del mes y los presupuestos se alinean con las columnas superiores a partir de 860 px de contenido. Los objetivos y las deudas conservan su alcance acumulado. El crédito de una tarjeta se presenta debajo de las cuentas líquidas y queda fuera de su total.

La barra de presupuesto usa el acento habitual, el tono de aviso al alcanzar el umbral y el de vencimiento al superar el límite. Junto a ella se indica por escrito el dinero disponible o el exceso. Las barras cambian por escala horizontal en 220 ms. Las fichas, el subrayado y la cifra reutilizan las transiciones de Finanzas. Al cambiar una acción se revela el formulario en 160 ms con 4 px de desplazamiento. El realce tras guardar dura 1,1 s. Con movimiento reducido las transiciones son inmediatas y el realce es estático. Ver [capturas y escenarios de Planificación](docs/finanzas/CIERRE-4.md).

**Gestión** mantiene la cabecera, el botón de registro y la navegación de Finanzas. El selector de proyecto ocupa el lugar del mes porque el acuerdo, los pendientes y la distribución son acumulados. Los dos controles comparten altura y, en la barra horizontal, quedan a 7 px del divisor. A la izquierda se leen los saldos por cobrar y pagar y las filas con fecha e importe. A la derecha aparecen los participantes y sus entregas o, al elegir un proyecto, su resultado de caja. Con menos de 860 px de contenido las columnas se apilan. Las responsabilidades y los centavos se expresan también en texto.

En **Proyecto** las checklists conservan el primer lugar. Debajo, el resumen agrupa el acuerdo y la actividad efectiva, destaca el resultado y distingue los vencidos. El enlace a Finanzas conserva espacio, moneda y proyecto. Las fichas de abono comparten el diálogo, el selector de cuenta, la fecha efectiva y la confirmación con el resto de la aplicación. Ver [capturas de la etapa 3](docs/finanzas/CIERRE-3.md).

Al guardar un movimiento se realza una sola vez su fila. Si la ficha sigue abierta, el realce espera al cierre. Un pago fuera del período conserva la confirmación en la ficha y el mes elegido. Cambiar de mes o volver a abrir Finanzas conserva los valores sin repetir esa señal. Los reintentos del mismo borrador de gasto, ingreso o suscripción conservan su identificador.

La navegación flota en la esquina inferior izquierda. Una cápsula vertical reúne Inicio, Proyectos, Checklists y Agenda. Finanzas aparece al habilitarla. Las flechas verticales recorren los destinos visibles. Inicio y Fin llevan a los extremos. La búsqueda de «Vencimientos» sigue encontrando Agenda. Debajo, el botón circular usa la inicial del nombre opcional o una silueta. Su etiqueta accesible es «Perfil de…» o «Mi perfil». El espacio de trabajo reserva margen para ambas piezas. El perfil y los rótulos se abren hacia el interior de la ventana.

## Paleta de Pulso

| Uso | Color |
| --- | --- |
| Fondo, superficie y menú elevado | `#151618` · `#202123` · `#292A2D` |
| Separador, borde y fondo al pasar el puntero | `#323336` · `#404246` · `#303134` |
| Texto principal, secundario y auxiliar | `#F5F5F5` · `#C1C3C6` · `#A3A6AB` |
| Acción principal y texto sobre el botón | `#ECEEF0` · `#202124` |
| Ícono de acción en reposo y al pasar el puntero o enfocar con teclado | `#C7C9CD` · `#FFFFFF` |
| Éxito, cobro pendiente y atraso | `#98CFB0` · `#E5BF88` · `#E3A8A9` |

Sobre el fondo de grafito, los textos y controles usan blancos y grises neutros. Los íconos de acción, como el clip y el micrófono, pasan de gris claro a blanco al apuntarlos o enfocarlos con el teclado. El ícono de la sección activa se mantiene oscuro sobre su círculo claro. El color de un proyecto lo identifica en su fila y en **Retomar**. Los estados se acompañan con texto. Los identificadores `orbital` y `mineral` se conservan al leer y guardar espacios y copias anteriores. La aplicación usa los mismos colores para ambos.

## Tipografía, espaciado y controles

Inter variable viaja dentro del ejecutable. Segoe UI es su respaldo. Los títulos de página de escritorio usan hasta 52 px y peso 460. El resumen baja a 25–35 px en pantallas angostas. Los títulos de sección usan 17–21 px, las tareas 14 px y las acciones 12–14 px. Las cifras comparables usan números tabulares. Las etiquetas cortas de grupo pueden llevar mayúsculas y espaciado de letras.

Los espacios habituales son 4, 8, 12, 16, 24 y 32 px. El margen exterior del contenido es de 24–54 px en escritorio y 16 px en móvil. Una fila de prioridades tiene al menos 64 px de alto. En el editor la altura sigue al contenido de cada bloque.

Las filas de listas reservan 16 px internos a cada lado mediante `--list-row-inset` (12 px hasta 660 px de ancho). Al pasar el puntero, el fondo ocupa la fila completa. El texto y las áreas de clic quedan fijos. Los íconos pueden moverse unos píxeles dentro de su espacio. Proyectos alinea sus encabezados con ese mismo margen. Inicio, Agenda, Finanzas y los bloques del editor comparten la medida en todo el espacio.

| Componente | Comportamiento visual |
| --- | --- |
| Navegación flotante | Cada botón muestra un ícono, tiene nombre accesible y señala la sección activa. El rótulo aparece al enfocar con teclado o al pasar el puntero. El perfil reúne búsqueda, dictado, agentes disponibles, copias y estado de guardado. |
| Superficies y bordes | Las listas se separan con divisores de 1 px. Los campos, las casillas y los menús conservan un límite visible. Los controles habituales tienen radio de 9 px y los diálogos de 20 px. El destino del arrastre lleva borde discontinuo. |
| Búsqueda y formularios | El foco de escritura coincide con el borde de la barra de mensajes. Una línea de 1 px con `--active-line` y desplazamiento de −1 px se apoya sobre el borde, sin espacio intermedio. En campos con íconos, avisos o botones se marca el contenedor. Los bloques de tarea y párrafo usan el borde interior de la fila. El teclado conserva la indicación de foco de botones y casillas. La transición dura 180 ms y respeta la preferencia de movimiento reducido. La descripción de proyecto, la nota de aviso y las preferencias de Memoria conservan la altura y permiten desplazar el texto dentro del campo. |
| Íconos | Las cinco secciones principales usan [SVG propios](src/icons/SOURCE.md) de 20 px, con trazo de 1,65 sobre una cuadrícula de 24. Buscar conserva 19 px. Gmail, Google Calendar y Google Drive se identifican con sobre, calendario y carpeta de Lucide a 23 px junto al nombre. Los pictogramas heredan el color del tema. El botón o la fila conserva el área de interacción. |
| Selectores | Los estados de proyecto, el filtro de proyectos y el menú «Mover a sección» comparten [Radix Select](src/Select.tsx). La lista usa la superficie elevada del tema. Una marca indica la opción elegida y el realce de foco permite recorrer las demás antes de confirmar. Admite flechas, Inicio, Fin, búsqueda por escritura, Enter y Escape. En un diálogo, la lista pertenece al propio diálogo. Tras mover un bloque, el foco pasa al bloque en destino. |
| Scroll | En WebView2, el carril de 8 px deja 6 px visibles de pulgar sobre pista transparente, sin flechas. El pulgar cambia de tono al pasar el puntero y al arrastrarlo. En alto contraste usa los colores y el ancho del sistema. El área de trabajo reserva de antemano el espacio de la barra vertical. Inicio lo equilibra a ambos lados para conservar el centro de Pulso. |

### Teclado y contraste

La selección y el foco conservan señales independientes. En colores forzados los interruptores y las opciones elegidas usan los colores del sistema y mantienen la posición de la marca. Los filtros activos llevan subrayado. En el calendario, el foco pasa directamente al día elegido con las flechas, incluso al cruzar de mes. El cambio con los botones de período conserva la transición habitual.

Los errores de validación se muestran junto al dato que hay que corregir. La primera pulsación de edición mantiene el cursor en el campo. Las acciones temporales pausan la cuenta mientras tienen el foco y al pasar el puntero. Ver los [recorridos y capturas de accesibilidad](docs/publicacion/CIERRE-2.5.md).

## Colores y grupos de proyectos

Los proyectos ofrecen doce colores semánticos: Hielo, Lavanda, Menta, Arena, Celeste, Turquesa, Lima, Ámbar, Naranja, Coral, Rosa y Pizarra. Los radios tienen nombre accesible, foco visible y una marca para la selección. La paleta se distribuye en varias filas cuando falta ancho.

El grupo es opcional y se elige al crear o editar el proyecto. El selector ofrece los grupos del espacio y permite crear otro. Los proyectos sin categoría aparecen en «Sin grupo». La vista Proyectos agrupa con rótulos de texto y mantiene el orden de los proyectos dentro de cada grupo. Los filtros de grupo y estado se combinan con la búsqueda. Editar el grupo o el color conserva la checklist y usa el guardado local habitual.

## Proyectos y checklists independientes

![Tesis con checklists, fechas, avance y próxima tarea](docs/publicacion/demo-proyecto-tesis.png)

La ficha dedica la columna principal a las checklists. El panel lateral reúne las fechas, el avance de las tareas y el acceso al próximo bloque pendiente. En [ventanas estrechas](docs/publicacion/demo-proyecto-estrecho.png) pasa debajo de las listas. El título conserva el color del proyecto. Las acciones de edición y el menú de opciones quedan junto al título. Las filas tienen esquinas rectas, margen a ambos lados y texto estable al pasar el puntero.

En un [trabajo comercial](docs/publicacion/demo-proyecto-comercial.png), los clientes y los dominios vinculados ocupan el panel de fechas cuando sus herramientas están activas. El resumen económico muestra espacio, moneda, presupuesto, cobrado y por cobrar. El detalle se despliega en la misma columna, debajo de las checklists. Activar una herramienta por sí sola mantiene la ficha simple.

**Archivados** alterna la colección sin modificar el estado de los proyectos. El botón cambia de color en 180 ms y el contenido se funde en 140 ms. Las secciones de la ficha usan las entradas comunes de 160 a 200 ms. Con movimiento reducido se muestra el estado final.

El buscador y los filtros van por encima de **Retomar**. La franja prioriza la última checklist usada en ese proyecto si le quedan tareas. En su defecto recorre sus checklists en orden hasta encontrar una tarea pendiente. Al filtrar, los resultados ocupan el lugar de la franja y el buscador conserva su posición.

La **vista previa** comparte con Retomar el criterio para la próxima tarea. Tras 450 ms de puntero o foco, muestra nombre, estado, avance, entrega y checklists en una columna reservada. El ojo permite fijarla, Esc la cierra y la fila sigue abriendo el proyecto. Con menos de 720 px disponibles en el índice, se abre con el ojo debajo de la fila.

**Volver** recupera la consulta, los filtros, el desplazamiento y el foco en cada nivel del recorrido. Si la fila desapareció, se enfoca una vecina, el buscador o la acción de volver de la ficha. El [punto de vuelta](src/useWorkNavigation.ts) vive en memoria. Abrir una sección desde la navegación principal inicia un recorrido nuevo.

La biblioteca de Checklists usa las mismas filas de Proyectos, con nombre, proyecto asociado y progreso. La fila abre el documento. Una línea separa las acciones de la fila. El lápiz edita los datos y la asociación. El ícono de copia abre [Duplicar checklist](docs/publicacion/demo-listas-copia.png). Cada acción dispone de 34 × 34 px. El encabezado de grupo en Proyectos tiene un botón de plegado con `aria-expanded`, cantidad y acción separada de renombrar. El plegado dura 160 ms y con movimiento reducido es inmediato.

**Buscar en el contenido.** Debajo de los nombres coincidentes, [En las checklists](docs/publicacion/demo-listas-busqueda.png) muestra el fragmento, la lista, el proyecto y la sección. El tipo de bloque se indica a la derecha. En ventanas estrechas se conserva el ícono. Las filas mantienen el margen lateral y las esquinas rectas. La entrada del conjunto dura 160 ms y recorre 4 px. Al pasar el puntero, la flecha avanza 2 px. La [paleta](docs/publicacion/demo-listas-paleta.png) utiliza los mismos destinos. Al elegir un resultado se enfoca el texto, incluso dentro de Hechas.

**Avisos de tareas.** La campana aparece junto a las acciones del bloque en 180 ms. Usa el color arena y se atenúa en Hechas. El [formulario](docs/publicacion/demo-listas-aviso.png) muestra la lista y el texto de la tarea antes de los campos. Desde Inicio y Agenda ofrece volver al bloque. Con movimiento reducido se omiten la entrada de resultados, el desplazamiento de la flecha y la animación de la campana.

Los formularios distinguen campos opcionales y fechas vacías. Inicio y entrega no se completan automáticamente. Las entregas usan el tono lavanda y un ícono de bandera; cobros y dominios conservan sus colores. El estado incluye texto («Entregado», «Cobros en pausa», «Sin cobro») para que la lectura no dependa del color. La fecha real de entrega se confirma en un diálogo y conserva la fecha prevista.

### Editar con menos distracciones

Al editar una tarea o un párrafo, un borde interior de 1 px rodea la fila completa con el mismo gris de foco que el buscador. La casilla y las acciones mantienen su propio foco al recorrerlas con el teclado.

**Concentración** centra la checklist en una columna de hasta 730 px, con texto de 17 px y fondo continuo. El avance y **Salir** permanecen visibles. Al alternar se conserva la selección del campo. Esc cierra primero el menú o diálogo activo. Al abrir otra checklist se vuelve al editor normal.

La papelera de cada tarea o párrafo aparece al señalar o enfocar su fila. Comparte la acción de **Eliminar bloque** del menú. Tanto esos borrados como **Eliminar aviso** se aplican de inmediato. **Deshacer** aparece abajo a la derecha durante 5 s. Ctrl + Z recupera el último grupo fuera de los campos de edición. El plazo se pausa al apuntar o enfocar el aviso, abrir un diálogo u ocultar la ventana.

Los borrados sucesivos se agrupan por checklist y los avisos forman un grupo aparte. Cada grupo reinicia su propio plazo. Al recuperar se conservan las ediciones posteriores y se usa la ubicación original siempre que exista. Si falta la sección, los bloques vuelven a **Sin sección**. La recuperación dura solo durante la sesión y se descarta al eliminar la checklist.

## Movimiento

Las entradas de vista y de calendario se definen en [PageMotion.tsx](src/PageMotion.tsx). Motion usa la curva `cubic-bezier(.22,.8,.22,1)` para navegación y apariciones. Las filas del editor y la casilla usan `cubic-bezier(.22,1,.36,1)`. CSS se ocupa de cambios simples de color, borde y énfasis.

| Interacción | Movimiento habitual | Movimiento reducido |
| --- | --- | --- |
| Abrir una pestaña o un proyecto | El título entra desde 6 px en 160 ms. El subtítulo entra desde 4 px a los 30 ms. Los grupos de contenido empiezan a los 60 ms desde 4 px y completan sus 200 ms a los 260 ms. Cada control acepta entrada desde el primer cuadro. | Título, subtítulo y grupos se muestran en su posición final. |
| Recorrer proyectos y checklists | Al apuntar se separan las capas del proyecto o se inclina el documento. La flecha avanza 2,5 px. El título recoge el mismo ícono y color en 210 ms. Al volver se destaca la fila durante 700 ms y se omite la entrada de página. | Se mantienen el color, el foco y el lugar de vuelta. |
| Consultar vista previa | El panel entra en 190 ms con opacidad y 5 px verticales. Hay 190 ms de margen para pasar de la fila al panel. | Apertura inmediata tras la misma espera del puntero. |
| Alternar Concentración | La hoja se centra en 260 ms manteniendo el campo visible. | Cambio directo y selección conservada. |
| Deshacer | El aviso aparece en 160 ms. La línea de tiempo comparte el reloj de la acción. | El mismo plazo, sin desplazamiento ni línea animada. |
| Leer el progreso | Los números son definitivos desde el primer cuadro. Al entrar, solo las barras visibles se llenan en 210 ms. Al volver se animan desde el valor previo las que cambiaron. Buscar, plegar o desplazar la lista conserva los valores. | Las barras muestran su valor final de inmediato. |
| Cambiar la sección en la cápsula | El indicador se desplaza al ícono activo en 180 ms. Las flechas mueven el foco y muestran el rótulo sin reproducir gestos. | La nueva selección se muestra de inmediato. |
| Pasar el puntero por la navegación | Se abre la puerta de Inicio en 220 ms. En Proyectos asoma una hoja en 240 ms. La segunda marca de Checklists se dibuja en 250 ms. El día de Agenda avanza en 200 ms y la tarjeta de Finanzas se desliza en 240 ms. El gesto se mantiene hasta salir y vuelve en 150 ms, con opacidad en 120 ms y trazo en 140 ms. | Los dibujos quedan en reposo. El color, el rótulo y el indicador siguen distinguiendo cada botón. |
| Cambiar de mes en Agenda | Los resultados recorren 12 px en 180 ms con un cambio de opacidad. Entran desde la derecha al avanzar y desde la izquierda al retroceder. Una pulsación nueva interrumpe la transición anterior. | Se muestra de inmediato el último mes elegido. |
| Abrir Inicio | Cada grupo entra por opacidad desde 5 px en 180 ms. El cambio de filtro de pendientes dura 140 ms. Al volver desde una lista se recupera la fila por identificador. | Los grupos y resultados se muestran de inmediato. |
| Alternar Mes/Lista o sección de Agenda | La marca de selección se desliza en 180 ms. Mes y Lista comparten el período y los filtros. Los resultados cambian por opacidad en 140 ms al alternar la vista y de inmediato al filtrar. | Se muestran la selección y los resultados finales. |
| Señalar y presionar un vencimiento | El fondo y el borde responden en 140–150 ms. Al presionar, el evento se comprime en 110 ms. Se conservan la cuadrícula y el círculo de hoy. | El color y el borde responden en el acto. |
| Confirmar un cobro, una renovación o un débito | La marca del anuncio se dibuja en 180 ms. El fondo del dato actualizado se desvanece en 950 ms. | Se conservan el dato en verde y el anuncio escrito. |
| Cambiar de vista en Finanzas | El subrayado sigue la selección en 180 ms por encima del fondo de la pestaña, incluso al pasar el puntero. El contenido cambia por opacidad en 140 ms. El foco queda en la opción elegida. | La marca y los datos pasan de inmediato a su posición final. |
| Gestión y detalle de proyecto | El cambio de proyecto y los filtros reutilizan la transición de contenido. El desglose de un participante y los campos que aparecen al agregar cuotas o personas entran desde 4 px en 160 ms. | Los datos, campos y totales aparecen directamente en su posición final. |
| Cambiar de mes en Finanzas | Las filas recorren 12 px en 180 ms en la dirección de la consulta. Una pulsación nueva interrumpe la anterior. El selector permanece fijo. | Solo se ve el mes elegido. |
| Actualizar un importe | El importe anterior sube 5 px y se desvanece en 80 ms. El nuevo entra desde 6 px más abajo en 145 ms, con 55 ms de demora. Solo la cifra final queda expuesta a lectores de pantalla. La barra de recuperación se ajusta desde el valor anterior en 220 ms. | Se muestran el importe y la proporción finales en el acto. |
| Desplegar historiales y reintegros | El contenido se abre bajo el encabezado en 180 ms y la flecha gira en 160 ms. Se puede invertir el gesto durante la apertura. | Apertura y cierre nativos, también en motores sin interpolación de altura. |
| Recorrer y guardar movimientos | El fondo cambia en 140 ms. El ícono o la fecha suben 1 px en 160 ms y el texto permanece en su lugar. La fila guardada se destaca en verde durante 1,1 s. | El ícono se mantiene quieto y el realce es estático. |
| Abrir y cerrar un diálogo | Entra desde 6 px y escala 0,98 en 180 ms. El fondo aparece en 160 ms. Al cerrar con el puntero, ambos se desvanecen juntos en 120 ms. El cierre por teclado es inmediato. El foco vuelve al disparador o al destino visible de la navegación. | Apertura y cierre inmediatos con el mismo manejo de foco. |
| Elegir una opción | La marca de Ajustes, los filtros de pendientes y los segmentos de Voz y sonidos siguen al botón activo en 180 ms. El ancho y el alto se ajustan al texto en 160 ms. El selector desplegable abre desde el disparador en 120 ms. | La selección se muestra en su lugar al instante. |
| Recorrer Ajustes | Una sección entra por opacidad y 3 px verticales en 150 ms. Un detalle entra desde la derecha en 180 ms. Al volver, la lista entra desde la izquierda en 160 ms y recupera la fila de origen. | Cada nivel recupera su foco y su posición sin desplazamiento animado. |
| Desplegar dentro de un diálogo | La flecha gira en 160 ms y el contenido se abre desde el encabezado en 180 ms. En motores sin interpolación de altura automática se conserva el despliegue nativo. | El contenido y la flecha cambian en el acto. |
| Presionar un botón o cambiar un interruptor | Los botones compactos habilitados se comprimen en 120 ms. Los interruptores recorren el carril en 185 ms con un rebote leve. Las filas conservan su posición. | Se conserva el cambio de color y el estado final del control. |
| Cápsula flotante de dictado | La cápsula aparece sin activar ventana (`WS_EX_NOACTIVATE`), expande de 186 px a 392 px al mostrar texto en vivo y mantiene 9 barras reactivas al micrófono en la paleta de Pulso. | Respeta `prefers-reduced-motion` eliminando transiciones y pulsos. |
| Mover un bloque | El arrastre se activa a 5 px del asa. Un hueco de 31 px muestra el destino y los vecinos se apartan en 170 ms. | El hueco y las filas se sitúan directamente donde corresponde. |
| Completar, reabrir o desplegar Hechas | Estado y contador cambian en el acto. El trazo de la casilla dura 120 ms y la fila pasa a Hechas tras 140 ms. Flecha y contador responden en 140 ms, el contenido se despliega en 110 ms. Al reabrir, la tarea recupera su posición. | Casilla, contador y lista muestran el resultado en el acto. |
| Completar la última tarea | Pulso sonríe y asiente junto al contador a 32 px. Se desvanece en 1,4 s y desaparece al reabrir la tarea. Se conserva el sonido habitual. | La sonrisa queda fija durante 1,5 s. |
| Buscar sin coincidencias | Después de 450 ms sin cambios, Pulso mira a ambos lados a 64 px. La sugerencia queda visible desde el principio. | La mirada curiosa queda fija. |
| Resolver el último pendiente | Pulso cierra los ojos un instante y se relaja a 64 px junto a **Sin vencimientos para hoy**. | Se muestra la expresión de reposo. |
| Fallar un guardado explícito | Pulso inclina la cabeza a 32 px junto al mensaje y el foco pasa a la explicación. | Se muestra el gesto de duda fijo. |
| Escribir y autoguardar | El teclado modifica el mismo campo, con su cursor y selección. Las entradas de página se ejecutan al navegar. | La escritura conserva el mismo comportamiento. |

Los [formularios de guardado explícito](src/SaveDialog.tsx) de proyectos, grupos, checklists y avisos esperan la escritura antes de cerrar. Durante la operación se bloquea el segundo envío. Si supera 180 ms, el botón muestra **Guardando…**. Si falla, se conserva el borrador y se enfoca la explicación. Al confirmar, una marca y el nombre del registro aparecen durante 2,3 s. Los ingresos, gastos y altas de suscripción comparten esa confirmación. La edición continua del documento conserva su autoguardado silencioso.

La aplicación escucha en vivo la preferencia de Windows con [useReducedMotionPreference.ts](src/useReducedMotionPreference.ts). Para revisar una variante, probá Inicio en escritorio y móvil, el foco de la navegación flotante, una lista larga de secciones y el recorrido de escritura y arrastre en WebView2. Los pasos para repetir estas pruebas están en [VERIFICACION.md](docs/VERIFICACION.md).

## Radar de agentes y paleta rápida

El panel muestra el porcentaje restante de Codex. Antigravity muestra la cuota de 5 h y semanal por grupo de modelos de la cuenta activa en su CLI. Los tokens locales de las últimas 24 horas tienen su propio renglón. Las barras se acortan con el saldo y el detalle muestra los reinicios disponibles. La lupa al final de la barra, Perfil y `Ctrl + K` abren la misma [paleta rápida](docs/publicacion/CIERRE-2.4.md). Permite buscar y anotar tareas, notas y avisos. Con Finanzas habilitada permite registrar gastos e ingresos y encontrar cuentas y movimientos del espacio activo. La entrada con puntero usa 180 ms y 5 px. El atajo de teclado y el movimiento reducido omiten esa entrada.

En Inicio, Retomar muestra una fila con las tareas sin fecha cuando hay alguna pendiente. Sin cuenta o sin autorización del plan se prioriza la captura local. La opción de conectar ChatGPT queda debajo de las acciones de Inicio si el asistente está activado.


## Pulso en Inicio y en el escritorio

Los [gestos pequeños](src/pulse/PulseGesture.tsx) usan la misma carcasa y el mismo dibujo de ojos que la cara central. Son decorativos, se reproducen una vez y terminan al quedar fuera de la vista. El texto comunica el resultado por sí solo. El dictado y el seguimiento de la mirada quedan en la cara principal.

En Proyectos, Checklists y la búsqueda rápida, la mirada se repite recién después de recuperar resultados y volver a una búsqueda sin coincidencias. Un espacio sin registros conserva la invitación a crear el primero. Abrir una checklist terminada o vacía omite el gesto de finalización.

**Requiere atención** distingue el total general de los atrasos y de los filtros por tipo de compromiso. Solo se anima el paso de un total confirmado con pendientes a cero. Al volver a Inicio con el panel vacío o abrir su detalle, Pulso ya está relajado. Durante la carga o ante un error de lectura, el panel explica el estado de los datos.

Si falla el guardado de un proyecto, grupo, checklist o aviso, el formulario conserva lo escrito y permite **Reintentar**. Los formularios de ingreso, gasto y alta de suscripción conservan además el detalle del error. Las validaciones de campos se mantienen junto al formulario sin activar la expresión.

Inicio muestra los intercambios recientes sobre el campo de escritura. Cada pedido se alinea a la derecha en una burbuja tonal de hasta el 78 % del ancho. La respuesta queda libre a la izquierda. Los nombres de los autores se anuncian a lectores de pantalla. Al subir, el historial incorpora tandas de 40 registros y conserva el lugar de lectura mientras llega texto. «Volver al último mensaje» reactiva el seguimiento. Los mensajes conservan las listas y negritas. Si el contenido excede el alto disponible, el área se puede desplazar y difumina el borde superior cuando hay texto fuera de vista. Cuenta, uso e historial quedan debajo del campo. El campo crece con el borrador hasta seis líneas y después se desplaza por dentro. Durante el dictado, volver a tocar la cara de Pulso o el botón de micrófono transcribe al borrador.

La ventana compacta prioriza el historial y el mensaje en curso. Escape la oculta y el atajo configurable permite volver. El aviso se mueve con el acceso flotante. La bandeja permite ocultar ambos y abrir la conversación descarta el aviso. **Pulso respondió** dura cuatro segundos cuando se está usando otra aplicación. **Revisar acción** abre el detalle en el chat y mantiene su foco listo para leer. El acceso flotante de Pruebas lleva una **P** para distinguirlo del acceso personal.

| Estado | Respuesta visual |
| --- | --- |
| Borrador | El clip y el micrófono quedan a la izquierda y la flecha circular a la derecha. Las sugerencias rotan cada 3,6 s con la barra vacía. |
| Enviado | Al aceptar el mensaje, las palabras se elevan y Pulso se comprime un 1,8 % durante 120 ms. **Trabajando** muestra los segundos transcurridos y la flecha cambia a **Detener**. |
| Respondiendo | Pulso se eleva 3 px durante 180 ms. Un lápiz acompaña la respuesta progresiva. Al finalizar, una marca indica cuánto tardó. El siguiente borrador se conserva aunque se detenga la respuesta. |
| Escuchando | Los ojos se elevan y nueve barras blancas debajo de ellos siguen la voz. En la demo web el ritmo es simulado. |
| Fin de respuesta, guardado o error | Pulso asiente y sonríe al terminar. Un gesto de duda y una sacudida breve acompañan los errores. |

Pulso mira hacia las columnas y el campo de escritura según el puntero y el foco del teclado. Inclina la cabeza al detener el puntero sobre él. Después de tres minutos de inactividad, cierra los ojos y al despertar parpadea dos veces. Con movimiento reducido la carcasa queda quieta, las barras de voz toman una forma fija y el cambio de tamaño es inmediato.

**Ocultar conversación** devuelve a Pulso al centro y **Retomar charla** vuelve a mostrar los mensajes. El borrador y los adjuntos permanecen en memoria al navegar por la ventana. Si hay un pedido en curso o una acción por revisar, la conversación se mantiene abierta.

**Perfil → Sonidos** y **Perfil → Dictado por voz** abren **Ajustes → Voz y sonidos** con el foco en el control elegido. **Completo** es el modo inicial e incluye tonos breves al cambiar de pestaña y al abrir o cerrar la paleta rápida. **Solo avisos** conserva las señales de guardado importante, confirmación y error. **Silencio** silencia todas las señales. El dictado también respeta su propio interruptor. El cobro genera un sonido de guardado tras confirmar la operación.

El navegador y Windows reproducen **Órbita**, una colección de doce sonidos de Pulso. Las muestras de `public/sounds` son WAV mono de 48 kHz y 16 bits. Los sonidos de navegación, apertura, cierre, movimiento de bloques y tareas completadas duran entre 85 y 185 ms y tienen un volumen más bajo que las respuestas y los avisos. El inicio del dictado se reconoce por un tono ascendente y el cierre por uno descendente.

El historial distingue a la persona, las respuestas y los pasos ejecutados. Una acción pendiente muestra el detalle, **Confirmar** y **Descartar**. Un resultado guardado ofrece acceso a la ficha cuando corresponde. Las ediciones de archivo identifican el documento y su cambio. La recuperación de una versión anterior genera otra propuesta. El estado de cada acción tiene una etiqueta de texto para que también se entienda sin color.

**Perfil → Personalización** abre el nombre opcional, cuatro opciones de organización y dos de asistencia en el equipo. El diálogo mide hasta 780 × 646 px y reserva 191 px para la navegación lateral. El selector superior reemplaza la columna a 660 px o menos. Las filas tienen margen interior, esquinas rectas al pasar el puntero y foco visible. La entrada dura 150 ms y el fondo de la fila cambia en 140 ms. Con movimiento reducido se aplican los estados de inmediato.

**[Estados vacíos](docs/publicacion/CIERRE-2.2.md)**. Usar `EmptyState` para la primera acción de una página, la explicación dentro de una sección o un aviso en línea. Reservar las ilustraciones de dos órbitas para Proyectos, Checklists, la lista mensual y los informes. Títulos de 22 a 28 px en una página y de 17 a 18 px en una sección. Descripción de 13 a 14 px. Las filas siguen teniendo esquinas rectas y margen lateral. Mantener los controles que permiten volver a ver resultados.

Al entrar con el puntero se conserva la transición del contenedor. Donde falta una transición se usa una sola entrada con la curva de Pulso, hasta 5 px en 160 a 200 ms. Al buscar, el texto es inmediato y el gesto de Pulso espera 450 ms. Los indicadores visuales de lectura esperan 180 ms. El contenido anterior y las acciones independientes siguen disponibles durante un fallo parcial. Respetar el teclado y la preferencia de movimiento reducido.

**[Bienvenida](docs/publicacion/CIERRE-2.1.md)**. El panel de hasta 948 × 640 px reserva el 38,2 % izquierdo para Pulso y sus órbitas en escritorio. Los íconos de uso del segundo paso comparten el degradado de 145°, el borde entonado, el brillo interior y la sombra de los flotantes. Los de las filas quedan derechos. El resaltado de la fila tiene esquinas rectas y 16 px de margen interior lateral. Los [estados vacíos](docs/publicacion/CIERRE-2.2.md) comparten este acabado en sus íconos.

El título, la explicación y el contenido recorren 6 px en la dirección de avance o retroceso durante 160, 180 y 200 ms. El progreso cambia en 180 ms. El dispositivo mantiene su posición al cambiar de paso. En ventanas bajas se desplaza el centro entre el indicador y las acciones. Con poco ancho la identidad pasa arriba. Con movimiento reducido se suprimen las transiciones, la mirada animada y el parpadeo.

**[Contexto del asistente](docs/publicacion/CIERRE-1.9.md)**. Inicio, panel flotante, barra lateral y ventana compacta usan el mismo selector. Si una sección se oculta, la etiqueta conserva su nombre y aparece una indicación ámbar con acceso a Personalización. La desconexión de ChatGPT se indica sobre el campo con un enlace a Cuenta. Ambas indicaciones entran con opacidad y 3 px de desplazamiento durante 160 ms. Con movimiento reducido aparecen de inmediato. Una referencia del historial se recupera con el diálogo breve de Pulso y mantiene su identificador.

**Listo** confirma el borrador. Cerrar lo descarta. Ocultar una herramienta permite revisar los compromisos antes de confirmar. Cuando también cambia Cobros y servicios, la confirmación explica el efecto conjunto. Los conflictos y los errores se muestran junto a las acciones para poder recuperar el borrador.

**Ajustes** conserva un ancho máximo de 780 px, un alto máximo de 646 px y un menú lateral de 191 px y el contenido se desplaza dentro del panel derecho. En ventanas angostas, las siete secciones de la demo y el escritorio se eligen desde un selector superior. **Cuenta** muestra el perfil y el modelo, con el consumo y la administración a un paso. [Integraciones](docs/publicacion/demo-integraciones-inicio.png) agrupa asistente, Google y carpetas, con dictado y agentes en un segundo grupo. Las cinco filas usan íconos del onboarding con luz interior, borde y sombra. El resaltado es recto, con 16 px laterales. El estado se lee junto al nombre o debajo de la descripción en anchos reducidos. La sección activa sigue siendo la de origen. Al volver se recuperan desplazamiento y foco. **Carpetas** pide consentimiento al agregar una ubicación. **Memoria**, **Voz y sonidos** y **Escritorio** reúnen el resto de las preferencias. El botón de volver y **Esc** permiten regresar desde los detalles.

**Agentes de esta PC** muestra primero las sesiones locales. En **Requiere atención**, el título y los filtros quedan fijos al cambiar de categoría o abrir un cliente. La lista crece hacia abajo hasta el alto disponible y después se desplaza por dentro. En ventanas con suficiente alto, el encabezado del cliente queda visible durante el recorrido de sus cuotas. Los cobros se agrupan con su cantidad e importe total. Cada cuota conserva su fecha, su monto y el acceso a su ficha.

### Pulso en las demás secciones

La carita aparece arriba a la izquierda, en el eje de la barra de navegación. Inicio conserva únicamente el dispositivo grande. En concentración, la carita sigue disponible junto a la barra de progreso.

Un clic lleva a Pulso al encabezado de la conversación flotante, centrada abajo. La sección sigue disponible y la conversación permanece abierta al enviar. **Alt + P** alterna la conversación. **Esc** la minimiza y devuelve el foco a la edición. Con teclado o movimiento reducido se omite el recorrido animado.

La etiqueta sobre el campo indica qué se comparte con el próximo mensaje. Se puede quitar y volver a incluir. Al minimizar, la elección se conserva en esa sección. Pulso reconoce el proyecto, la checklist, el espacio, la moneda y el período de Finanzas o el período de vencimientos. En Movimientos recibe también los filtros y los subtotales de la selección al enviar. En Informes comparte las fechas efectivas de ambos períodos, los filtros y los totales por moneda. El acceso de una tarea o un párrafo y **Consultar a Pulso** en un día del calendario permiten precisar el contexto. Cada mensaje conserva su referencia aunque se cambie de sección.

**Mostrar como barra lateral** fija el chat a la izquierda y recuerda la presentación elegida. Conserva el fondo degradado, el desenfoque, el borde redondeado y la sombra del panel flotante, con un margen alrededor. Al abrir y cerrar, el panel, la navegación y el contenido se desplazan juntos en 285 ms. Con movimiento reducido, el cambio es inmediato. La navegación queda entre el chat y la página, y el scroll de la página permanece en el extremo derecho. En ventanas de menos de 900 px el panel se superpone al contenido y deja libre la navegación. Al navegar, el panel sigue abierto. En Inicio la conversación pasa al centro y al salir vuelve a la izquierda. **Mostrar como flotante** recupera la presentación anterior.

El encabezado conserva el lugar de apertura. La etiqueta del campo indica el destino del próximo pedido y a qué se refiere «acá». Con el cuadro vacío sigue la pantalla activa. Al abrir otra checklist, el destino automático cambia a esa checklist, incluso si ya se empezó a escribir. Una selección manual tiene prioridad para ese mensaje. Al consultar otras pantallas, el borrador conserva su contexto. Cada pedido enviado mantiene el destino que tenía al enviarse, incluso si se confirma desde otra pantalla.

Desde **Agregar referencia** se pueden sumar la sección visible, otras pantallas, proyectos y checklists. Las referencias adicionales acompañan al mensaje y se pueden quitar individualmente. Finanzas y Agenda conservan el período elegido. Cada pedido registra su contexto y, cuando difieren, los lugares de apertura y envío. Si no hay una checklist de destino inequívoca, Pulso pide elegirla antes de agregar tareas.

Al minimizar o navegar, el pedido sigue en curso. La carita señala si Pulso está trabajando, si llegó una respuesta o si hay una acción que revisar. **Historial** y **Continuar en Inicio** llevan a la misma conversación. El borrador de la consulta, con sus adjuntos, citas, menciones y referencias, sigue disponible en Inicio. Si ya había un borrador en Inicio, se puede alternar entre ambos sin sobrescribirlos. Las operaciones que modifican datos mantienen la confirmación previa.

Cuando Pulso modifica hasta tres elementos, la respuesta muestra sus accesos directos. A partir de cuatro, **Revisar cambios** reúne el recuento en una fila plegada. Si hay varias secciones con tareas, cada una se despliega por separado. La flecha abre el elemento y el nombre despliega la comparación de versiones.

### Buscar, elegir destino y adjuntar

- **Historial.** El resultado presenta un fragmento y la fecha disponible. **Ver conversación** recupera el intercambio original. Los enlaces a registros llevan el nombre de la acción, como **Abrir cobro**, y permiten reconocer qué se abrirá antes de tocarlo.
- **Elección de destino.** Si hay dos coincidencias, la pregunta aparece encima del campo de escritura en ambas ventanas. Cada botón muestra el proyecto y el nombre del registro. La elección y el descarte funcionan con teclado.
- **Adjuntos.** El clip vive en el campo de escritura. El borrador, los mensajes enviados y el Historial muestran las imágenes como miniaturas cuadradas de 56 px sin nombre visible. Un clic abre la vista ampliada. Solo en el borrador, la X aparece en la esquina superior derecha al pasar el puntero o enfocar la miniatura con el teclado. En pantallas táctiles queda visible. Los demás archivos conservan su nombre. El aviso junto a los adjuntos indica qué se compartirá al enviar.
- **Integraciones → Servicios de Google.** Cada servicio se reconoce por su logo, su nombre y su permiso vigente. Si comparten un correo, se muestra una sola vez. En Calendar y Drive la selección de recursos tiene búsqueda. La propuesta de Gmail separa remitente, destinatarios, copias, asunto y cuerpo. **Confirmar** y **Descartar** quedan junto a la propuesta que modifican.
