# Finanzas · Cierre de la etapa 4

**25 de diciembre de 2026 · Finanzas personales · Esquema financiero 9**

Abrí [la demo aislada](http://127.0.0.1:5174/) y elegí **Finanzas → Personal → Planificación**. También está disponible en espacios creados por el usuario, por ejemplo Familia. Empresa conserva Gestión y sus reglas de reparto. Las capturas muestran operaciones ficticias de una prueba con perfil descartable.

![Planificación en mayo con la proyección, un umbral de aviso y un presupuesto excedido](etapa4-planificacion.png)

## Cómo leer la proyección

La cifra principal abre el cálculo. Se parte del saldo de hoy de las cuentas activas en la moneda elegida, se suman los cobros previstos y se descuentan los pagos pendientes hasta el fin del mes seleccionado. Incluye vencidos y compromisos de los meses intermedios. La agenda lista el mes seleccionado y, en el mes actual, también los atrasados. Una confirmación quita el pendiente y registra el importe efectivo en la cuenta. Si falta alguna apertura, se muestra la variación prevista.

La proyección abarca el mes actual y los doce siguientes. Los meses anteriores se revisan desde Movimientos. La suscripción en USD con débito en pesos aparece en la agenda de Personal ARS con su precio original. Hasta conocer el débito queda fuera de la suma en pesos. El precio guardado al pagar se conserva aunque después cambie la suscripción. Los pagos anteriores a esta versión conservan el importe conocido, sin atribuirles el precio actual.

## Cómo recorrer las funciones

1. **Presupuestos** permite elegir categoría, mes, límite y porcentaje de aviso. La barra se completa al alcanzar el límite y el texto cuantifica el exceso. Abrí **Ver gastos** para obtener los movimientos de esa categoría y volver al mismo período. El acuerdo de un proyecto se gestiona por separado.
2. **Objetivos de ahorro** reúne metas, fecha deseada opcional, aportes y liberaciones. Una reserva mantiene el saldo de las cuentas. La vista calcula el importe sin reservar y avisa si el total reservado supera el saldo. Las transferencias reales siguen en Cuentas.
3. **Recurrencias** admite un único vencimiento o una frecuencia semanal, mensual, trimestral o anual. Se puede indicar hasta cuándo, editar el precio, pausar y reanudar. Confirmá la próxima fecha pendiente, incluso desde Vencimientos. El ciclo conserva el día pactado al pasar por febrero. Las suscripciones existentes mantienen sus fichas e historial.
4. **Tarjetas de crédito** aparece en Planificación y en Cuentas. Registrá el límite, el día de cierre y el de vencimiento. Desde la tarjeta elegí una compra, pago o devolución. La compra cuenta completa en el gasto de la fecha efectiva. Cada cuota tiene cierre, vencimiento e importe. Un pago parcial cubre primero las cuotas más antiguas y reduce la cuenta y la deuda. La devolución reduce el gasto al hacerse efectiva y se aplica desde las últimas cuotas de la compra original. El excedente queda a favor en la tarjeta. El límite de crédito queda fuera del disponible.
5. **Préstamos y deudas** distingue prestar y recibir. Registrá contraparte, capital, cuotas y primer vencimiento. Cada devolución puede ser parcial. Solo los intereses o cargos confirmados modifican el resultado. La previsión de cuotas incluye el capital, sin estimar intereses futuros.
6. **Gastos compartidos** permite identificar a quien pagó y dividir en partes iguales o indicar cada parte. El resultado personal incluye la parte propia. La cuenta refleja el importe efectivamente pagado o cobrado. Las compensaciones entre terceros se siguen en la ficha y quedan fuera de la proyección personal.

![Cierre, vencimiento y pago parcial de una compra en tres cuotas](etapa4-tarjeta.png)

![Distribución de una cena entre dos personas](etapa4-compartido.png)

## Prueba de mayo a junio

| Operación de ejemplo | Resultado comprobado |
| --- | --- |
| Apertura de $350.000, sueldo de $700.000, alquiler de $200.000, Lectura de $12.500 y primera cuota de $50.000 | El estimado de $787.500 se mantuvo al pagar el alquiler, abonar $20.000 a la tarjeta y cobrar el sueldo desde la agenda. |
| Meta de $600.000 y reserva de $150.000 | El progreso llegó al 25 %. La respuesta perdida y el reintento generaron una sola reserva. |
| Vivienda y Trabajo | El alquiler superó el aviso del 80 % de $240.000. La compra de $150.000 excedió el límite de Trabajo en $10.000. La devolución de $20.000 dejó $10.000 disponibles. |
| Nube personal | Precio de USD 8 y débito confirmado de $10.500. El estimado pasó de $787.500 a $777.000. |
| Préstamo de $30.000, cobro de $5.000 de capital y $500 de interés | Quedaron $25.000 de capital. Los ingresos del mes sumaron $700.500. |
| Cena de $8.000 pagada por el usuario y compensación de $1.500 | La parte propia fue $4.000 y quedaron $2.500 por cobrar. Los gastos del mes sumaron $344.500. |
| Saldo consultado desde Pulso lateral | $788.500 disponibles más $2.500 previstos menos $42.500 pendientes dieron $748.500. |
| Cambio de fecha al 1 de junio | Con los cambios anteriores ya aplicados, el saldo estimado siguió en $1.191.000 al confirmar el nuevo sueldo. |

![Consulta de junio antes de completar el recorrido de mayo](etapa4-junio.png)

![Cierre del escenario de mayo después de los pagos, el préstamo y la compensación](etapa4-cierre.png)

## Historial, datos y asistente

El [esquema 9](../../src-tauri/src/finance/planning.sql) agrega planes, cambios y precios de suscripciones al confirmar. El [motor de planificación](../../src-tauri/src/finance/planning.rs) reconstruye la agenda, las cuotas abiertas y los efectos de cada operación. Las escrituras reutilizan la transacción de Finanzas, verifican la revisión del plan y conservan el identificador al reintentar. Se puede anular el último cambio de una ficha y recuperar su estado anterior. Para corregir un pago más antiguo, se revierten primero los cambios posteriores. En tarjetas, préstamos y compensaciones se registran movimientos en orden de fecha efectiva.

Para Informes, usar `cashCents` para la cuenta y `incomeCents` y `expenseCents` para la actividad. El importe nominal de un pago con capital e intereses o de un gasto compartido puede diferir de esos valores. Las reservas se consultan en el historial de la meta.

En [las consultas de Pulso](../../src-tauri/src/pulso_tools/queries.rs), `get_finances` admite `planning` con espacio, moneda, mes y fecha de corte opcional, y `planEntries` para el historial. La agenda incluye vínculos a las fichas. El presupuesto por categoría se propone para confirmación en la herramienta nativa. La demo simula las consultas con el contexto del espacio y el mes. Se probaron las herramientas nativas en memoria, sin una sesión real de ChatGPT.

## Verificación reproducible

Seguí [VERIFICACION.md](../VERIFICACION.md) y ejecutá [el recorrido de Planificación](../../scripts/verificar_finanzas_planificacion.mjs) en 5174. Para capturas, definí `PULSO_FINANCE_SCREENSHOTS` con una carpeta temporal. Los [casos de Rust](../../src-tauri/src/finance/planning_tests.rs) cubren además migración desde v8, restauración, cruce de moneda o espacio, revisión desactualizada, fechas cortas, centavos, reembolsos, crédito a favor y compensación entre terceros.

Se verificaron la compilación de la demo, 129 pruebas de Rust, 5 de planilla ficticia y 9 recorridos de navegador. Se excluyeron dos pruebas de dictado opcional según la guía y quedó omitida la prueba de red de OpenID. Se probaron anchos de 1360, 1024, 900, 820 y 680 px, barra lateral, teclado, alto contraste y movimiento reducido. La aplicación de escritorio instalada, la base personal y la planilla real quedaron intactas.

El próximo punto del [plan de Finanzas](README.md#etapa-5) es 5.1, Informes.
