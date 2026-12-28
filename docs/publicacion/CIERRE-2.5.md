# Pulso · Accesibilidad y navegación por teclado

**27 de diciembre de 2026 · [Etapa 2, punto 2.5](../HOJA-DE-RUTA.md#etapa-2)**

Las pruebas se hicieron con la demo web en 5174 y Pulso Pruebas para Windows. Cada recorrido empezó con un perfil descartable. Se usaron datos ficticios y se mantuvo la configuración del escritorio.

## Agenda con teclado

Antes, ir del 1 al 27 de diciembre requería 52 pulsaciones de Tab en un mes vacío y 54 en la muestra con eventos. Ahora el mes tiene una sola parada en el orden de Tab.

| Tecla | Acción |
| --- | --- |
| Tab o Mayús + Tab | Entrar y salir del mes. Al entrar se recupera la fecha elegida en ese mes. Si no hay una, se usa hoy o el primer día del mes. |
| ← y → | Retroceder o avanzar un día. |
| ↑ y ↓ | Retroceder o avanzar una semana. |
| Inicio y Fin | Ir al lunes o domingo de la semana, incluso si corresponde a otro mes. |
| Enter o Espacio | Abrir la fecha. Desde el detalle se puede consultar cada evento y crear un aviso para ese día. |
| Esc | Cerrar el detalle y volver a la fecha. |

El botón **Hoy** enfoca la fecha actual en la vista mensual. La vista Lista sigue disponible. El [calendario](../../src/Secondary.tsx) mantiene los accesos por puntero, informa la cantidad de eventos del día y anuncia el mes al cambiar. Si el teclado cruza de mes, la nueva fecha recibe el foco en su posición final. Los botones de período conservan su transición con movimiento habitual.

## Problemas corregidos

**Importes y suscripciones.** En [Finanzas](../../src/FinanceDialogs.tsx), tras enviar un gasto de cero e intentar escribir 123, la alerta tomaba el foco y quedaba solo el primer dígito. Ahora la validación vincula el mensaje al campo y lo enfoca al enviar. El mensaje se retira al editar ese dato. Los fallos de escritura conservan el mecanismo de reintento. Las pruebas de gasto e ingreso escriben 123,45 tecla por tecla y comprueban el valor completo.

![Error de importe junto al campo enfocado, con el pie del diálogo visible](demo-accesibilidad-importe.png)

**Asistente.** En una ventana de 780 × 480, Mayús + Tab podía enfocar Editar o Duplicar detrás de la conversación. El [flotante](../../src/PulsoPresence.tsx) se minimiza si tapa el nuevo control del espacio. El foco queda en ese control. Alt + P recupera la conversación y su borrador. Esc vuelve al origen. La barra lateral se mantiene abierta durante el trabajo. [Ver el retorno a Checklists](demo-accesibilidad-retorno.png).

**Contraste.** En los pasos 2 y 3 de la bienvenida y en Personalización se perdían las marcas de selección en colores forzados. Ahora se distingue el estado por posición y con colores del sistema. En Agenda se subraya el filtro activo y se señala el día actual por separado. Se conservan la línea de foco de escritura de 1 px dentro del campo, las filas rectas y los contornos de teclado de los botones.

![Colores forzados oscuros. Finanzas y Clientes están activos y el foco está en Clientes](demo-accesibilidad-contraste.png)

## Guardar, buscar y volver

- Al completar la bienvenida con una tarea se enfoca el título de Inicio y se anuncia la ubicación de la tarea. Una apertura normal conserva sus reglas de foco.
- Después de guardar desde Tarea rápida, Tab permite ir a **Abrir** y Mayús + Tab vuelve al campo. La [pausa de avisos](../../src/noticeTimer.ts) conserva las acciones Abrir y Deshacer mientras tienen foco, el puntero está encima, hay un diálogo abierto o la ventana está inactiva.
- El botón **Deshacer** devuelve el foco al bloque o aviso recuperado si está disponible en la vista. Ctrl + Z sigue reservado para la edición cuando el cursor está en un campo de texto. Esc devuelve el menú de acciones al asa o al botón que lo abrió.
- Proyectos y Checklists anuncian la cantidad de coincidencias tras 350 ms sin cambios. Los botones de listas homónimas incluyen el proyecto y, si hace falta, un número. El foco se mantiene en el buscador.
- La preferencia de movimiento reducido se toma del sistema. Al cambiarla durante una transición se interrumpe el desplazamiento. Se mantienen los mensajes, el foco, la selección y la posibilidad de deshacer.

## Verificación aislada

Los [comandos de verificación](../VERIFICACION.md) incluyen dos recorridos reproducibles.

- [Edge](../../scripts/verificar_accesibilidad.mjs) comprueba el contraste forzado claro y oscuro, el teclado, la pausa de Abrir, el retorno del foco, el cambio de mes, la corrección de importes, las búsquedas, el movimiento reducido y el borrador del chat. Se probaron también bienvenida, estados vacíos, integraciones, uso sin IA, Proyectos, Checklists, Agenda, Finanzas y asistente con los recorridos existentes.
- [WebView2](../../scripts/verificar_accesibilidad_windows.py) usa una base y una carpeta de navegador independientes por escala. Con la conexión bloqueada se verificaron 100 %, 125 %, 150 % y 200 % en el proceso de prueba. Las áreas disponibles fueron 1360 × 880, 1088 × 704, 907 × 587 y 680 × 440 píxeles CSS. Al 200 % también se comprobó el foco, cierre, reapertura y borrador de la ventana compacta. Se repitió la prueba de trabajo local con dos reaperturas de SQLite.
- Windows UI Automation permitió comprobar el foco en Profesional, los estados de Finanzas y Clientes, el guardado, la búsqueda sin resultados y el importe inválido. Esta comprobación cubre la información expuesta por la aplicación. La locución real de Narrador o NVDA queda pendiente, igual que una comprobación al cambiar de monitor con escalas diferentes.

### Recorrido manual de lectura en voz alta

En un perfil nuevo de Pulso Pruebas, recorrer la bienvenida, activar Finanzas y guardar una primera tarea. Comprobar que se oye la selección, el estado del interruptor y el destino del guardado una sola vez. Buscar un texto inexistente y volver a una coincidencia. Recorrer una semana en Agenda, abrir la fecha y cerrar con Esc. Rechazar un importe de cero, corregirlo y cancelar. Confirmar que el lector informa la fecha, el dato que hay que corregir y cada retorno de foco sin interrumpir la escritura.
