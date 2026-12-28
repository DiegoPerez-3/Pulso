# Finanzas · Cierre de la etapa 5

**25 de diciembre de 2026 · Análisis avanzado · Esquema financiero 10**

En la [demo aislada](http://127.0.0.1:5174/) abrí **Finanzas → Informes**. El recorrido usa un perfil descartable con operaciones ficticias. Las capturas son del 11 de mayo simulado. La aplicación instalada y la base personal quedaron intactas.

![Resultado de mayo, comparación con abril y evolución diaria del ahorro](etapa5-informes.png)

## 5.1 · Entender una variación

- Elegí mes, trimestre, año o fechas inclusivas. Los períodos calendario se comparan con el inmediatamente anterior. Para un rango libre se toma la misma cantidad de días inmediatamente anteriores. Del 10 al 11 de mayo se compara con el 8 y el 9. **Anterior** abre esas fechas y **Volver al desglose** recupera la consulta.
- El ahorro es el ingreso de actividad menos el gasto de actividad. Incluye el interés de un préstamo y la parte propia de un gasto compartido. Las devoluciones reducen el gasto. Reservas, transferencias, conversiones, capital, entregas y cancelaciones de consumos ya contados quedan fuera. Es distinto del disponible en cuentas. La variación absoluta es actual menos anterior. Solo se muestra el porcentaje cuando el anterior es positivo.
- Elegí ingresos, gastos o ahorro en **Evolución**. Las flechas recorren los valores, Inicio y Fin saltan a los extremos y Enter abre el detalle temporal. La tabla ofrece las tres series con enlaces. Se agrupa por día hasta 32 días, por mes hasta 1.096 días y por año para rangos mayores.
- Podés acotar por cuenta, categoría, cliente, proyecto, proveedor o tipo de actividad. Una agrupación abre su selección y conserva los demás filtros. Las categorías se ordenan por gasto y los clientes y proyectos por ingreso. En Empresa solo se atribuye un costo de proyecto a un cliente si hay un único cliente vinculado por servicio. Las recurrencias reúnen débitos, servicios mensuales y movimientos recurrentes confirmados.
- En los acumulados históricos solo entra el primer cobro si se conoce su importe. El resto se identifica por moneda fuera de las dos series. Los movimientos de fecha desconocida no se trasladan al mes de importación.
- **Estado al día** usa la moneda original elegida y todo el espacio. Se puede consultar el avance reservado de objetivos, los aportes, las recuperaciones, el reparto y las entregas. La deuda abierta se agrupa por cliente y por proyecto. Se separan los cobros al día y los vencidos de 1 a 30, 31 a 60, 61 a 90 y más de 90 días. Abrí un cliente para llegar a sus cuotas y pendientes. Este bloque acumulado lleva su propia fecha y queda fuera del subtotal y la exportación del período.

## 5.2 · Cotizar y convertir

En **Cuentas**, con cuentas activas de ambas monedas, elegí la moneda de salida y **Convertir**. Se guardan fecha efectiva, cuentas, importes originales y ARS por USD con hasta seis decimales. Se calcula en enteros y se redondea al centavo más cercano una sola vez por operación, con las mitades alejadas de cero. La conversión se guarda en una transacción. En **Movimientos → Conversiones** podés verificarla y anular sus dos efectos.

![Conversión de ARS a USD con importe de destino visible](etapa5-conversion.png)

**Cotizaciones** guarda referencias manuales por espacio. Se conserva el historial de correcciones. **Consolidar** es optativo y toma la última referencia del día de cada movimiento o de un día anterior. Si falta para cualquiera de los dos períodos, se muestran las fechas pendientes y los totales originales por separado. Se puede cargar una referencia o desactivar la consolidación. Una corrección modifica las consultas que usen esa referencia y conserva las conversiones ejecutadas.

## 5.3 · Importar movimientos

**Movimientos → Importar movimientos** recibe CSV en UTF-8 o Excel XLSX. Se elige cuenta, hoja o separador y se asignan las columnas. La primera fila contiene los títulos. El límite por archivo es de 5 MB y la selección admite 2.000 movimientos y 128 columnas. Fecha, descripción e importe son obligatorios. Sin columna Tipo, un importe negativo representa un gasto. Las fechas admiten AAAA-MM-DD y DD/MM/AAAA.

![Revisión de clientes repetidos, un adelanto, una coincidencia y una moneda incompatible](etapa5-importacion.png)

- Se pueden corregir o excluir filas antes de confirmar. Se indica cuándo se creará una categoría o una ficha y cuándo se reutilizará. Podés corregir el nombre para asociarlo con uno existente. Las fichas de cliente siguen el modelo de Empresa en ARS. Un proyecto debe coincidir con un único nombre. Un aportante identifica un adelanto en un espacio profesional, sin débito en cuenta.
- Los posibles duplicados se comparan por espacio, moneda, fecha, sentido e importe, tanto dentro del lote como contra lo registrado. Se dejan afuera de la selección inicial y se pueden incluir explícitamente. Al guardar, Rust vuelve a verificar las coincidencias dentro de la transacción. Un error revierte todas las altas del lote.
- **Datos y copias → Carga inicial** mantiene la conciliación de la planilla histórica y sus reglas de apertura. El importador cotidiano no reemplaza el historial, no define saldos de apertura ni aplica pagos automáticamente a cuotas.

## 5.4 y 5.5 · Comprobar la misma selección

CSV y Excel se generan desde la selección completa, incluso si la pantalla muestra solo las primeras 60 filas. Incluyen espacio, período, fecha, identificación, clasificación, importes y monedas, componentes de actividad, resultado, cotización y destino cuando corresponda. El CSV usa punto y coma, coma decimal y UTF-8. Excel conserva como texto los valores que exceden su precisión numérica. El texto de las celdas se escribe sin ejecutar fórmulas.

Pulso recibe la consulta y los subtotales de la vista. La herramienta nativa `get_finances` con `section=reports` usa el cálculo de la interfaz. La consulta devuelve agrupaciones sin enviar al chat todas las filas individuales.

![La selección de Fotografía en Estudio Atlas y la comparación en la barra lateral](etapa5-pulso.png)

| Escenario de prueba | Resultado esperado y comprobado |
| --- | --- |
| Mayo en Empresa, antes de la segunda importación | 16 movimientos. Ingresos de $565.555,20, gastos de $142.592 y ahorro de $422.963,20. En abril hubo $470.000 de ahorro. |
| Oficina | 5 registros por −$70.678,72. CSV y Excel coinciden con el desglose. |
| Estudio Atlas y Fotografía | 3 registros, $190,01 de ingresos y $10,50 de gastos. La cifra principal, la tabla, Pulso y los archivos dan $179,51. |
| Consolidación de mayo | 20 registros. US$40,01 a $1.250,50 dan $50.032,51. El resultado consolidado es $473.175,22. La conversión entre cuentas queda fuera del resultado. |
| Planificación personal | $700.500 de ingresos y $344.500 de gastos. El ahorro de $356.000 coincide con Movimientos, incluso con préstamo, devolución y gasto compartido. |
| Historial nativo | El filtro de proyecto y categoría suma 1.006 registros actuales y 100 anteriores. En otra base, de $150 acumulados se incluyen $5,01 fechados y se identifican $144,99 sin fecha. |

## Verificación y alcance

Los comandos se mantienen en [VERIFICACION.md](../VERIFICACION.md). Se compilaron el auxiliar de la demo y la interfaz. Pasaron 135 pruebas Rust, cinco de planilla y diez recorridos de Edge. La batería de Rust omite dos pruebas del motor opcional de voz y deja una prueba de red ignorada. Se verificaron el paso de esquema 9 a 10, la validación de copias, la reversión, los reintentos, la corrección concurrente de cotizaciones, el redondeo y las descargas leídas de nuevo. Se probaron cuatro anchos, barra lateral, teclado y movimiento reducido.

La conversación de navegador usa la simulación local. La consulta nativa se probó por separado con SQLite en memoria. No se inició una conversación real con ChatGPT ni se abrió el selector nativo de guardado de Windows. En escritorio se elige un nombre nuevo para evitar reemplazar archivos existentes.
