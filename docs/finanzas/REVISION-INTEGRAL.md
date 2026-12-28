# Finanzas · Revisión integral de Pulso 0.5.12

25 de diciembre de 2026 · Windows x64 · Esquema financiero 10

Se revisaron los 26 puntos del [plan](README.md#etapa-1) y la cobertura de sus [14 casos de referencia](README.md#pruebas). La revisión combinó lectura del código, evidencia de los cierres y pruebas automatizadas. Los casos agrupan comportamientos que se ejercitan en varias pruebas.

| Puntos | Qué se revisó | Casos relacionados | Evidencia |
| --- | --- | --- | --- |
| 1.1 a 1.6 | Aperturas, espacios, historial, cobros vinculados, transferencias, reintentos, copias y concurrencia | 01 a 03, 05 a 07, 14 | [Modelo](CIERRE-1.md) y [propuesta](REVISION-1.md) |
| 2.1 a 2.5 | Resumen, registro, filtros, navegación, estados de guardado, teclado y movimiento reducido | 01, 02, 05, 10 a 14 | [Interfaz](CIERRE-2.md) |
| 3.1 a 3.5 | Proyectos, clientes, proveedores, pagos parciales, adelantos, reparto, conciliación y agenda | 03, 04, 06, 08, 10, 11 | [Gestión](CIERRE-3.md) |
| 4.1 a 4.5 | Presupuestos, objetivos, suscripciones, tarjetas, préstamos, gastos compartidos y proyecciones | 08 a 10, 12, 13 | [Planificación](CIERRE-4.md) |
| 5.1 a 5.5 | Comparaciones, filtros, importación, exportación, cotizaciones y consultas con historiales extensos | 07, 10 a 12 | [Informes](CIERRE-5.md) |

## Ajustes que surgieron de la revisión

- **Nombre de Empresa.** Se puede cambiar el nombre del espacio original. Su identificador se conserva. La prueba compara las cuentas, los servicios, las cuotas, los movimientos y los totales antes y después.
- **Deuda pendiente.** Resumen permite elegirla como indicador y abrir el detalle por espacio y moneda. Incluye saldos a pagar. En el ejemplo de la demo quedan $110.000 de tarjeta. El préstamo otorgado y el reintegro a favor quedan fuera del cálculo.
- **Vistas por espacio.** Desde la configuración de cuentas se pueden ocultar y recuperar Gestión, Planificación e Informes donde estén disponibles. La preferencia es local. Se conserva el historial y siguen disponibles los vencimientos y los enlaces directos.

## Verificación

Los [comandos y requisitos](../VERIFICACION.md) permiten repetir las pruebas con datos ficticios.

- Pasaron el control de formato de Rust, 138 pruebas de Rust con las de dictado incluidas y cinco pruebas de planilla. La prueba externa de OpenID quedó ignorada por la configuración de la batería.
- Pasaron los cinco recorridos de Finanzas en Edge con perfiles aislados y once de integración, entre ellos navegación, referencias, chat y confirmaciones. El chat de la demo usa respuestas simuladas. Las consultas nativas se probaron con SQLite. Quedaron fuera de esta comprobación una conversación real con ChatGPT y el selector nativo de guardado de archivos.
- Se compilaron la demo y el instalador NSIS de producción para Windows x64.

## Actualización de escritorio

Con autorización expresa y tras pasar las pruebas se cerró Pulso 0.5.11 desde la bandeja y se guardaron copias del ejecutable y de SQLite. Se comparó la copia con la base original y se ensayó la migración de 5 a 10 en un duplicado temporal local, sin enviarlo al navegador.

Después de instalar 0.5.12 se verificaron el registro de Windows, el ejecutable y la apertura de Finanzas. La base instalada pasó las comprobaciones de integridad y claves externas. Se compararon todas las columnas previas de las 13 tablas financieras de datos con la copia anterior y se conservaron todos los registros. La versión de esquema se verificó por separado.
