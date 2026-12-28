# Finanzas · Guía de implementación y pruebas

[Personalización de Finanzas](../publicacion/CIERRE-1.8.md) · [Verificación](../VERIFICACION.md)

<a id="etapa-1"></a>

## 1. Modelo financiero

[Espacios, cuentas y movimientos](CIERRE-1.md). Un gasto operativo afecta a la cuenta. Un adelanto crea un saldo a favor de quien pagó.

<a id="etapa-2"></a>

## 2. Vistas

[Resumen, movimientos y cuentas](CIERRE-2.md). Comprobar el filtro de espacio, la moneda y el período al pasar del total al detalle.

<a id="etapa-3"></a>

## 3. Gestión profesional

[Clientes, cuotas y cobros](CIERRE-3.md). El ingreso y la aplicación a una cuota son operaciones relacionadas. Vincular un cobro existente evita contarlo dos veces.

<a id="etapa-4"></a>

## 4. Planificación personal

[Presupuestos, metas y compromisos](CIERRE-4.md). Un pago de tarjeta cancela deuda y conserva la fecha del consumo original.

<a id="etapa-5"></a>

## 5. Informes

[Comparaciones, importación y exportación](CIERRE-5.md). Los informes deben coincidir con los registros del período y distinguir monedas sin cotización.

<a id="pruebas"></a>

## Casos de referencia

| Caso | Resultado que se verifica en la demo |
| --- | --- |
| 01 | Guardar un sueldo y una compra sin completar datos de cliente. |
| 02 | Distinguir cuentas con el mismo nombre en espacios distintos y conservar el destino de cada borrador. |
| 03 | Cobrar una cuota atrasada y registrar el ingreso una vez en el mes de pago. |
| 04 | Corregir un pago parcial y recalcular lo que falta cobrar. |
| 05 | Reintentar o cancelar una transferencia sin duplicar ni dejar una sola de las dos operaciones. |
| 06 | Respetar fechas, anticipos y redondeo al distribuir centavos entre participantes. |
| 07 | Migrar y restaurar una copia conservando identificadores y totales. |
| 08 | Distinguir moneda de origen, débito y responsable de una renovación. |
| 09 | Conservar presupuestos y evitar duplicar gastos al pagar una tarjeta. |
| 10 | Comparar vista, gráfico y exportación con los mismos filtros. |
| 11 | Cambiar de pantalla antes de confirmar una acción del asistente y comprobar el destino. |
| 12 | Verificar foco, teclado y movimiento reducido en ventanas de varios tamaños. |
| 13 | Recuperar el borrador tras un error y confirmar el guardado una sola vez. |
| 14 | Declarar un saldo de apertura sin perder el historial anterior. |

<a id="seguimiento"></a>

## Seguimiento

La [revisión integral](REVISION-INTEGRAL.md) enlaza las pruebas y sus resultados por etapa.
