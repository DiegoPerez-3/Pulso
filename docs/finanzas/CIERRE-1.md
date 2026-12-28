# Finanzas · Cierre de la etapa 1

**25 de diciembre de 2026 · Esquema financiero 6 · Verificado en la demo aislada**

La [propuesta visual y técnica](REVISION-1.md) se aprobó antes de implementar. La [etapa 1](README.md#etapa-1) deja el modelo conectado a la pantalla actual, los formularios, la captura rápida y las herramientas de Pulso. El encabezado y las vistas Resumen, Movimientos y Cuentas de los bocetos corresponden a la etapa 2. La instalación, la base personal y la planilla real quedaron fuera de las pruebas.

## Qué se puede usar

- **Espacios y cuentas.** Una base vacía empieza en Personal. Se conserva Empresa para el historial comercial. Desde **Cuentas y categorías** se pueden crear espacios, cuentas y categorías. Cada espacio recibe una cuenta General. Los registros personalizados se pueden renombrar, archivar y reactivar. Los dos espacios originales y sus cuentas generales quedan reservados para mantener los destinos de servicios y débitos existentes.
- **Apertura.** En cada cuenta, **Definir saldo** acepta cero, valores positivos o negativos al cierre de un día local. **Revisar saldo** permite corregir la fecha y el importe. Una corrección compara la apertura que vio el usuario con la vigente. El disponible agrega únicamente los efectos posteriores al corte y hasta la fecha de consulta. Si falta la referencia de alguna cuenta activa de la moneda elegida, queda desconocido.
- **Ingresos y gastos.** Un ingreso puede prescindir de cliente y servicio. La captura por Ctrl + K identifica el espacio, la cuenta, la moneda y la categoría. Un gasto operativo descuenta dinero de su cuenta. Un adelanto de una persona en Empresa suma al importe por recuperar sin debitar el banco. Los gastos de renovación a cargo de Empresa siguen el tratamiento histórico de adelanto.
- **Transferencias.** Una fila describe origen, destino, importe y fecha. El motor obtiene ambos efectos opuestos de la misma fila. Las cuentas deben estar activas y ser distintas, del mismo espacio y moneda. La anulación revierte ambos efectos. La actividad mensual excluye transferencias y aperturas.
- **Cobros.** En Registrar ingreso, elegir un cliente permite ver sus cuotas, pasar a la ficha o confirmar un ingreso independiente. Una cuota o dos consecutivas del mismo servicio admiten un cobro completo. La ficha permite elegir un ingreso compatible ya registrado o confirmar un cobro distinto. Desvincular reabre las cuotas y conserva el ingreso. Anular lo retira y libera las aplicaciones.
- **Correcciones.** Se protege el importe aplicado a cuotas y se conservan las restricciones de la carga original. Las discrepancias heredadas se identifican con su diferencia para revisión. Anular un débito o una renovación requiere que el ciclo siga vigente y que no exista otro posterior. Una suscripción con pagos conserva su historial al detener el seguimiento.

## Datos y contrato que siguen vigentes

La [migración](../../src-tauri/src/finance/accounts.sql) conserva las tablas de obligaciones y los identificadores de ingresos, cuotas, gastos, clientes, servicios, dominios y solicitudes. El vínculo de cuota sigue siendo `income_id`. Para esta etapa basta con aplicar el importe completo. Los abonos parciales requerirán otra estructura en la etapa 3.

La cuenta determina espacio y moneda de las operaciones nuevas. Los ingresos históricos sin cuenta corresponden a Empresa en ARS y los débitos sin cuenta a Personal en ARS. Se conserva la procedencia de la carga inicial, incluidas las categorías recuperadas por fila, los proveedores y los medios de pago disponibles. Un acumulado aporta a la actividad mensual solo su primer importe conocido. Las asignaciones originales quedan congeladas. En Empresa en ARS, los ingresos posteriores recuperan adelantos pendientes por fecha y orden de inserción. El excedente se divide en partes iguales con alternancia del centavo impar. Se trata de una asignación calculada, sin transferencia bancaria implícita.

El [informe de Rust](../../src-tauri/src/finance/report.rs) devuelve fecha de consulta, disponible por espacio y moneda, actividad mensual, importe fechado de cada ingreso y suma vinculada. La pantalla y la demo leen esos datos. [Las consultas de Pulso](../../src-tauri/src/pulso_tools/queries.rs) usan el mismo resumen y delimitan las filas y sus importes por mes, moneda, espacio, cuenta, categoría, cliente, servicio y proyecto. El vínculo del proyecto se obtiene del servicio o del dominio. Un mes de cuota identifica la obligación. Un mes de ingreso identifica el cobro efectivo. El disponible de hoy conserva su fecha de referencia.

El contexto enviado al chat conserva el identificador del espacio, la moneda y el mes. Las acciones económicas de Pulso se simulan dentro de una transacción y se revalidan al confirmar. Los formularios conservan la identidad del borrador y del reintento. Las correcciones comparan los datos revisados dentro de la transacción de escritura. Una notificación actualiza las demás ventanas tras confirmar.

## Evidencia reproducible

| Caso ficticio | Resultado comprobado |
| --- | --- |
| Apertura y actividad | $336.020 al cierre del 30 de abril, $850.000 de sueldo y $340.700 de compra en mayo. Disponible de $845.320 y diferencia mensual de $509.300. Una operación del día de corte queda en abril sin volver a sumarse. |
| Transferencia interna | $50.000 entre General y Banco dejan $795.320 y $50.000 respectivamente. La actividad se conserva. Una interrupción al escribir el comprobante revierte todo. Dos conexiones concurrentes con la misma transferencia producen una sola fila. |
| Captura rápida | La demo simula la pérdida de la respuesta después de escribir. El segundo intento reutiliza los identificadores de movimiento y solicitud. La compra de Personal se guarda una vez y Empresa conserva su pendiente de $60. |
| Meridiano | El cobro de $100 del 3 de mayo se vincula a abril sin otro ingreso. Mayo continúa pendiente. Se recuperan $60 y se asignan $20 por participante. Un gasto operativo de $55 se registra aparte sin aumentar el reintegro. |
| Casa Norte | Se bloquea la reducción de $50.000 a $100 con dos cuotas vinculadas. Si una copia anterior ya tenía esa diferencia, se conservan ambos importes y se identifica el desajuste de $49.900. |
| Copias | Una copia de versión 5 se restaura en otra base sin modificar el archivo original. Se comparan vínculos, asignaciones y un reintento previo. Con apertura y transferencia se genera una copia de versión 6, se restaura y se comprueba el estado completo tras reabrir. Una fecha inválida impide restaurar. Una migración fallida mantiene la versión anterior. |
| Espacios y chat | Se admiten cuentas Banco en espacios distintos. Una consulta enviada desde Estudio sobre USD 32,75 conserva el espacio y la moneda aunque se navegue a Personal durante la respuesta. Se verificaron filtros de proyecto, categoría, cuenta y mes vacío en las herramientas nativas. |
| Interfaz | Comprobaciones en 1360 × 768, 900 × 650 y 620 × 650, con animaciones y movimiento reducido. Se revisaron foco, teclado, pérdida de respuesta, barra lateral y cambios de sección. |

Seguí [VERIFICACION.md](../VERIFICACION.md) para reproducir la prueba. El [recorrido de la demo](../../scripts/verificar_finanzas_modelo.mjs) crea un perfil nuevo en cada ejecución. Las [pruebas del modelo](../../src-tauri/src/finance/account_tests.rs), [copias](../../src-tauri/src/backup.rs) y [herramientas](../../src-tauri/src/pulso_tools/tests.rs) usan datos ficticios.

Se verificaron la compilación de la demo, el formato de Rust, 111 pruebas de Rust y cinco pruebas de la planilla. La orden de la guía excluye dos pruebas del motor de dictado y deja ignorada la prueba de red de OpenID. El chat de navegador simula la respuesta. No se hicieron consultas con una cuenta real de ChatGPT.

## Siguiente etapa

Continuar por [2.1](README.md#etapa-2). Conservar el corte al cierre del día, la separación de monedas, la distinción entre adelanto y gasto operativo y la identidad del movimiento al vincular. Las vistas completas, los filtros interactivos de detalle y la duplicación corresponden a la etapa 2. Los pagos parciales, la configuración de participantes y las conversiones siguen en las etapas previstas.
