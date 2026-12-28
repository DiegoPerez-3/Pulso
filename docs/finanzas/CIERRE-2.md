# Finanzas · Cierre de la etapa 2

**25 de diciembre de 2026 · Esquema financiero 7 · Demo aislada**

La [segunda etapa](README.md#etapa-2) implementa las tres primeras vistas de la [propuesta aprobada](REVISION-1.md). Los ejemplos y las capturas provienen de perfiles descartables de Microsoft Edge con el auxiliar SQLite de la demo. La aplicación instalada, la base personal y la planilla real quedaron intactas.

## Resultado del recorrido personal

![Resumen de Personal al 11 de mayo con saldo de hoy, actividad del mes y próximos pagos](etapa2-personal.png)

El disponible de **$845.320** parte de una apertura de $336.020 al cierre del 10 de abril. En mayo se registraron un sueldo de $850.000, un alquiler de $280.000, transporte por $18.200 y supermercado por $42.500. La diferencia de ingresos y gastos de mayo es **+$509.300**. El débito histórico de abril sigue en abril y carece de una cuenta conocida. Ninguno de los cuatro movimientos nuevos necesitó un cliente.

| Consulta | Resultado comprobado |
| --- | --- |
| Cambiar a abril | La actividad muestra el débito de $12.500 y el saldo de hoy permanece en $845.320. |
| Buscar «debito» y filtrar por proveedor, categoría, importe y fechas | El supermercado aporta $42.500 en gastos. Terminar el rango el 10 de mayo deja la selección vacía. |
| Duplicar la compra y anular la copia | La fecha empieza vacía. Tras la anulación vuelve el foco a la compra original y se conserva la búsqueda. |
| Transferir $50.000 de General a Banco | General queda en $795.320 y Banco en $50.000. El disponible y la diferencia mensual se mantienen. |
| Anular la transferencia y archivar Banco | General recupera los $845.320. El cero de Banco es conocido y el historial queda accesible. |
| Cambiar a Empresa | El indicador inicial muestra $60 por recuperar. En la demo del 11 de mayo hay $50.200 en cuotas exigibles. Los períodos futuros del calendario quedan fuera de ese indicador. |
| Vincular Meridiano | El ingreso de $100 del 3 de mayo salda abril una sola vez, recupera $60 y asigna $20 a cada socio. La cuota de mayo sigue abierta. |
| Preguntar a Pulso por la selección de sueldo y buscar alquiler durante la respuesta | La respuesta simulada conserva los $850.000 de ingresos y $0 de gastos de la selección enviada. |

## Vistas y controles

- **2.1 · Espacios.** El selector junto al título ofrece crear y gestionar espacios. El selector de moneda aparece si hay varias. Se puede renombrar y archivar lo creado por el usuario. Se conservan los espacios y cuentas generales reservados para vínculos históricos. Planificación e Informes esperan sus etapas.
- **2.2 · Resumen.** El rótulo del indicador permite cambiar entre disponible y resultado del mes. Empresa en ARS ofrece recuperación y, si hay servicios, cobros pendientes. Con cuentas de ahorro se ofrece su saldo acumulado. El disponible suma las cuentas activas de la moneda, incluidas las de ahorro. La curva se muestra solo con 30 cierres reconstruibles. Las flechas recorren sus fechas y valores. Una apertura pendiente ofrece completar el saldo y permite registrar desde el primer día.
- **2.3 · Registro.** El [formulario común](etapa2-registro.png) permite elegir tipo y destino. Cambiar de espacio vuelve a validar las cuentas y limpia categoría, cliente y proyecto. La copia exige fecha y deja fuera las asociaciones con cuotas y renovaciones. Se pueden revisar, vincular, desvincular o anular cobros. El flujo de débitos se conserva en la ficha de la suscripción. Las transferencias se corrigen por anulación y nuevo registro. Ctrl + K sugiere la cuenta filtrada o la última válida.
- **2.4 · Consulta.** [Movimientos](etapa2-movimientos.png) permite combinar búsqueda, tipo, cuenta, estado, categoría, importe, cliente, proyecto, proveedor y fechas. El mes y el rango usan la parte fechada de los acumulados. Todo el historial incluye el importe histórico completo. [Cuentas](etapa2-cuentas.png) abre el historial en ambos sentidos de una [transferencia](etapa2-transferir.png). El total transferido se separa de la diferencia. Al volver desde una ficha o un proyecto se recupera la consulta.
- **2.5 · Interacción.** Se probaron los cambios de mes y vista, la apertura reversible de reintegros, los importes animados, el foco tras anular y el realce único después del guardado. Se revisaron [ventana estrecha](etapa2-estrecha.png), [barra lateral](etapa2-lateral.png), teclado, contraste forzado, movimiento reducido y fallos de lectura y escritura. Los tiempos y la composición están en [DESIGN.md](../../DESIGN.md).

## Datos y continuidad

La [migración a v7](../../src-tauri/src/finance/classification.sql) agrega proveedor en gastos y medio de pago en ingresos y gastos. Son columnas opcionales. La conciliación inicial conserva sus metadatos de origen. La clasificación se valida en la misma transacción que el movimiento. Una edición que parte de una clasificación desactualizada debe volver a abrirse. Las copias v6 se validan en modo de lectura antes de migrarlas.

La preferencia de indicador y la última cuenta se guardan localmente por espacio y moneda. La vista, el mes, la consulta y el desplazamiento se conservan en memoria durante la sesión. La referencia de Pulso incorpora vista, filtros y subtotales al enviar. Los destinos de cuenta y transferencia se resuelven por identificador. El navegador simula las respuestas. Las pruebas de Rust cubren destinos, operaciones y consultas nativas sin conectar una cuenta de ChatGPT.

## Verificación reproducible

Seguí [VERIFICACION.md](../VERIFICACION.md). Los recorridos principales son [vistas](../../scripts/verificar_finanzas_vistas.mjs), [modelo](../../scripts/verificar_finanzas_modelo.mjs) y [animaciones y errores](../../scripts/verificar_etapa_4.mjs). El primero incluye demora en la respuesta, una lista de 125 filas ficticias y comprobaciones de ancho desde 1360 hasta 360 px. Las pruebas de interfaz utilizan fechas fijas e independientes del día real de la demo.

Se ejecutaron la compilación de la demo, la verificación de formato de Rust, 114 pruebas de Rust y cinco pruebas de planilla. La orden de la guía excluye dos pruebas opcionales de dictado y deja ignorada una prueba de red. También se revisaron altas, cambios y bajas, agenda, panel, presencia y destino de Pulso.

**Próximo punto · 3.1.** Ampliar clientes, proveedores y obligaciones. El proveedor actual es texto opcional en el gasto. Los pagos parciales, los costos directos de proyectos y el reparto configurable corresponden a la etapa 3. Las deudas, tarjetas y proyecciones quedan para la etapa 4. Las conversiones y exportaciones quedan para la etapa 5.
