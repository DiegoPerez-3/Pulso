# Finanzas · Propuesta visual y revisión del modelo

**25 de diciembre de 2026 · Etapa 1, puntos 1.1 y 1.2 · Aprobada**

Esta revisión documenta la situación de partida y los bocetos para las próximas vistas. Consultá el [cierre de la etapa 1](CIERRE-1.md) para ver el comportamiento ya implementado y las pruebas.

La propuesta separa tres decisiones que hoy se mezclan. **El espacio** indica a quién pertenece una operación. **La cuenta** indica dónde entra o sale el dinero. **La cuota** indica qué obligación queda saldada. Vincular un ingreso existente a una cuota cambia la deuda pendiente y conserva el dinero registrado.

Los bocetos usan ejemplos ficticios. Los resultados de la demo actual están en la [sección de pruebas](#pruebas). El [plan general](README.md#etapa-1) conserva el alcance de las cinco etapas.

## 1.1 · Propuesta visual

### Personal

El selector junto a Finanzas elige el espacio. El subrayado marca la vista. **Registrar** conserva su posición al pasar entre Resumen, Movimientos y Cuentas. Planificación e Informes aparecerán en las etapas correspondientes.

![Personal con dinero disponible hoy, actividad de mayo, movimientos y próximos pagos](personal.png)

En el ejemplo, el dinero disponible hoy es $845.320. La diferencia de mayo es $509.300. Cambiar a abril afecta la actividad y la lista de movimientos. La disponibilidad actual, la evolución de los últimos 30 días y los próximos pagos tienen su propia referencia temporal. El gráfico es ilustrativo y solo corresponde cuando se pueda reconstruir el saldo del intervalo.

### Primer uso y apertura

![Primera visita con saldo inicial pendiente, entrada de ingresos y gastos habilitada](primera.png)

En un espacio nuevo hay una cuenta General. Se puede registrar el primer movimiento sin conocer el saldo. Mostrar **Saldo inicial pendiente** hasta contar con esa referencia. Si la persona confirma $0, ese cero sí es un dato válido.

![Diálogo para informar un saldo al cierre del 30 de abril y contar movimientos desde el 1 de mayo](saldo.png)

### Empresa

![Gestión de clientes y cobros en un espacio sin socios](../publicacion/demo-finanzas-gestion.png)

Conservar el protagonismo del saldo por recuperar, la barra de reintegros y el desglose por aportante. El ejemplo incluye un gasto operativo de $8.400 y un adelanto de $125.000. Solo el segundo suma deuda con quien hizo el adelanto. Los $100 de Meridiano ya figuran en los ingresos del mes y todavía falta identificar qué cuota cubren.

El [ejemplo de Estudio](estudio.png) muestra la variante profesional sin socios. Destaca $480.000 de resultado de caja, calculados con $600.000 cobrados y $120.000 pagados. Los $250.000 del contrato aún por cobrar quedan fuera de ese resultado.

### Registrar un movimiento

![Gasto de supermercado con espacio y cuenta explícitos, categoría y opciones adicionales](gasto.png)

El formulario abre con el espacio activo y una cuenta válida dentro de él. Un sueldo se registra sin cliente. En Empresa se elige si un gasto es operativo o fue adelantado. Antes de cambiar el espacio en un borrador hay que volver a validar la cuenta y sus relaciones. El [ejemplo de transferencia](transferencia.png) muestra ambos saldos resultantes y el total sin cambios.

### Resolver un cobro coincidente

Desde la ficha de registro, al elegir una cuota que coincide con un ingreso, ofrecer revisar ambos registros. La coincidencia de nombre, fecha e importe aporta una pista. La asignación requiere una decisión explícita. El [recorrido de Gestión](CIERRE-3.md) cubre también los pagos parciales.

**Vincular ingreso** cambia el pendiente de $100 a $0. La cuota sigue siendo de abril y el ingreso sigue fechado el 3 de mayo. Si son pagos distintos, se puede volver y registrar un ingreso independiente. La operación de vincular por sí sola conserva el saldo de la cuenta, los reintegros y el reparto.

### Interacción que se propone conservar

Mantener el fondo grafito, la iluminación del resumen, Inter, cifras tabulares, la cápsula lateral, el acceso a Pulso, las filas y los diálogos de [DESIGN.md](../../DESIGN.md). En el recorrido se prueban el subrayado de 180 ms, el cambio de contenido de 140 ms y la entrada del diálogo en 180 ms. Con movimiento reducido se muestra el destino de inmediato. En una ventana de poca altura, fijar el título y las acciones y desplazar solo el cuerpo cuando haga falta.

Al implementar, mantener en su lugar los importes que no cambian. Al vincular, destacar solo la fila afectada y el resultado de la cuota. Conservar el foco al volver, el borrador al fallar y el identificador al reintentar. Los sonidos, la conexión del chat y la persistencia pertenecen a la implementación posterior.

<a id="pruebas"></a>

## Casos reproducidos en la demo actual

Se usaron perfiles descartables del navegador y del auxiliar financiero de la demo local, con fecha de referencia 11 de mayo de 2026. Las cifras de estos ensayos corresponden a la base ficticia de partida. Los bocetos anteriores incluyen otros movimientos ilustrativos para mostrar cómo funciona la composición con más actividad.

| Prioridad | Recorrido y resultado observado | Decisión propuesta |
| --- | --- | --- |
| Crítica | Registrar $100 para Meridiano el 3 de mayo y después cobrar la cuota de abril en el mismo perfil llevó el ingreso de mayo de $0 a $100 y luego a $200. | Separar registrar, cobrar y vincular. Mostrar coincidencias tanto desde Finanzas como desde la cuota. |
| Crítica | Editar el cobro de Casa Norte de $50.000 a $100 dejó vinculadas febrero y marzo por $25.000 cada una. | Hasta tener abonos parciales, exigir anulación o corrección integral. Revisar discrepancias heredadas antes de migrar. |
| Alta | Abrir Personal, usar Ctrl + K y registrar $100 de supermercado mantuvo Personal en $0. El saldo por recuperar de Empresa pasó de $60 a $160. | Hacer visibles espacio y cuenta en toda captura. Evitar asignar el primer cliente o un adelanto por defecto. |
| Alta | El motor rechazó un sueldo sin cliente y la carga inicial de un adelanto de Ana. | Permitir movimientos libres y seleccionar aportantes del espacio. |
| Media | Pausar Meridiano conservó abril y mayo. La consulta de agenda excluye el servicio pausado. | Separar generación futura y deuda anterior. Conservar visibles los importes vencidos con indicación de pausa. |

**Controles que deben seguir funcionando**

- Cobrar directamente abril de Meridiano generó $100 en mayo, $60 de recuperación y $20 por participante. Repetir con la misma solicitud y luego con otra mantuvo un único cobro.
- Dos ingresos de $100,01 distribuyeron $20,01 y $20 en el primero, $50 y $50,01 en el segundo. Se conservó la alternancia del centavo.
- Nube personal mantuvo USD 8, registró un débito de ARS 10.500 y pasó al 11 de junio sin alterar los $60 pendientes en Empresa.
- Una importación de $1.200 acumulados conservó el primer cobro conocido de $300. El saldo histórico sin desglose de $900 no debe distribuirse entre meses.
- Pasó [verificar_etapa_4.mjs](../../scripts/verificar_etapa_4.mjs) sobre la demo actual. La maqueta se revisó aparte en Edge con 13 escenas y seis anchos de 360 a 1360 px, sin desborde horizontal en los controles medidos. Se recorrieron el cambio de espacio, las pestañas, el mes, Esc y la vinculación simulada. Esta revisión no certifica la futura integración en WebView2.

## 1.2 · Modelo y contrato propuestos

El esquema vigente llega a la versión 5. Cada ingreso requiere un servicio y cada cuota admite un único `income_id`. La distribución se recalcula al leer, salvo las asignaciones de apertura ya conciliadas. La propuesta conserva esas reglas para el historial de Empresa y desacopla el registro de dinero de la facturación para nuevas operaciones.

| Concepto | Datos y responsabilidad | Control |
| --- | --- | --- |
| Espacio financiero | Identificador estable, nombre, moneda de referencia, indicador, funciones y configuración de reparto. | Renombrar o archivar conserva las relaciones. Separar estos espacios del documento general de Pulso. |
| Cuenta | Espacio, moneda, tipo, estado y referencia de apertura opcional. | Una cuenta archivada admite consulta histórica. Una cuenta con el mismo nombre en otro espacio tiene otra identidad. |
| Movimiento | Espacio, tipo, importe en unidad mínima, moneda, fecha efectiva local, descripción, categoría, origen y vínculos opcionales. | Un ingreso libre prescinde de servicio. Un adelanto identifica quién lo pagó. Una renovación conserva el dominio. |
| Efecto en cuenta | Cuenta, sentido e importe del movimiento. | Una transferencia propia genera dos efectos opuestos en una transacción. Ambas cuentas deben ser distintas, del mismo espacio y de la misma moneda en esta primera etapa. |
| Obligación | Servicio, cliente o proveedor, cuota, importe, moneda, período y vencimiento. | Vencer no modifica caja. El estado se deriva del importe aplicado. |
| Aplicación | Relación entre un movimiento y una obligación con importe asignado. | No crear otro movimiento al enlazar. Validar que el origen, espacio, moneda, servicio e importes sean compatibles. |
| Reintegro y reparto | Aportante, asignaciones, orden de recuperación, participantes, proporción y vigencia. | Diferenciar asignación de pago real. Un adelanto de un socio no debe descontarse también del banco de la empresa. |

### Apertura por cuenta

Usar como referencia el **saldo real al cierre de un día local**. Para consultar una fecha posterior, sumar al saldo de apertura solo los efectos de la cuenta con fecha posterior al corte y hasta la fecha consultada, inclusive.

| Situación | Resultado esperado |
| --- | --- |
| No se informó el saldo | Disponible desconocido. Habilitar registro y actividad del período. |
| Se confirmó $0 | Apertura válida. Contar los movimientos desde el día siguiente. |
| Al cierre del 30 de abril había $336.020. En mayo entraron $850.000 y salieron $340.700. | Al 11 de mayo corresponden $845.320 disponibles y $509.300 de diferencia mensual. El saldo inicial queda fuera del ingreso del mes. |
| Se agrega una operación del 30 de abril o anterior | Conservarla en la actividad histórica y advertir que el saldo declarado ya cubre esa fecha. Revisar la apertura si el dato original era incorrecto. |
| Se consulta una fecha anterior al corte o falta conciliar alguna cuenta incluida | Mostrar el dato desconocido o el subtotal de cuentas conciliadas, identificando las pendientes. Evitar presentar un parcial como total. Separar monedas. |

La conciliación de la planilla original y la apertura de una cuenta bancaria son operaciones distintas. Conservar los datos importados, su precisión y sus asignaciones congeladas. Durante la migración, identificar movimientos sin cuenta como históricos pendientes de conciliación. Evitar inventar una cuenta bancaria, un saldo o pagos mensuales.

### Registrar, cobrar o vincular

1. **Registrar un ingreso libre** crea el movimiento y su efecto en la cuenta. Si es un sueldo, cliente y servicio pueden quedar vacíos. Si hay un cliente, mostrar sus cuotas posibles antes de guardar.
2. **Cobrar una cuota** crea un movimiento con su aplicación en la misma transacción. Conservar el caso de dos meses consecutivos cubiertos con un único cobro. Si aparece un ingreso compatible, ofrecer revisarlo antes de crear otro.
3. **Vincular un ingreso ya registrado** inserta únicamente la relación de pago después de validar la disponibilidad del ingreso y de la obligación. Repetir el vínculo no debe duplicarlo. Si hay más de un candidato, pedir una elección explícita.
4. **Corregir o anular** exige ver cómo cambian las obligaciones y el reparto. Desvincular reabre la cuota y conserva el ingreso. Anular el ingreso revierte su efecto y libera las aplicaciones. Proteger los movimientos de conciliación inicial y las dependencias de renovaciones y débitos.

Hasta la etapa 3, proponer solo aplicaciones completas cuya suma coincida con el cobro. Los $49.900 de diferencia de Casa Norte requieren revisión si la incoherencia ya existe. Evitar corregirla automáticamente durante la migración. Con abonos parciales, el pendiente se calculará restando la suma de aplicaciones válidas al importe de la obligación.

### Contrato entre React, Rust y las herramientas de Pulso

Los nombres nuevos son orientativos. Esta revisión describe el intercambio y sus garantías. Todavía no se modificaron tipos, comandos ni tablas.

| Punto de entrada | Qué intercambiar | Garantía |
| --- | --- | --- |
| React y captura rápida | Un borrador con identidad estable, `spaceId`, `accountId`, tipo, importe, moneda, fecha local y relaciones explícitas. Una transferencia incluye la cuenta de destino. | Al cambiar de espacio, descartar selecciones incompatibles y revisar el destino antes de confirmar. Generar el identificador al abrir el borrador, también en Ctrl + K. |
| Lectura de Finanzas | Mantener los datos que consumen Inicio y Agenda. Añadir una consulta delimitada por espacio, cuentas, período, fecha de corte, moneda y filtros de detalle. | Resolver en Rust el mismo conjunto para filas y totales. Distinguir las cifras de hoy, las del período y las acumuladas. Devolver la referencia temporal y el estado de conciliación. |
| Escritura en Rust | Mantener `apply_finance` y su identificador de solicitud. Distinguir movimiento libre, cobro y vínculo existente. Para un vínculo enviar los identificadores del ingreso y las cuotas, sin crear un segundo ingreso. | Releer dentro de la transacción, validar relaciones y límites, registrar el resultado y devolver el estado confirmado con los registros afectados. El mismo identificador con otros datos debe fallar. |
| Asistente | `get_finances` recibe el alcance del mensaje. `finance_action` prepara destino, importe, cambio de saldo y deuda, y referencias a los registros. | Capturar el contexto al enviar. Revalidar al confirmar desde cualquier ventana. Si el estado cambió, renovar la propuesta. Cancelar conserva el estado anterior. |
| Actualización de pantallas | Refrescar el mismo origen tras confirmar. Conservar la notificación entre ventanas y el acceso a los registros por identificador. | Una única señal de guardado. Si se pierde la respuesta, reintentar con el mismo identificador. Una consulta de otro espacio no reemplaza la selección más reciente. |

**Ejemplo de contrato para Meridiano.** La solicitud apunta al ingreso existente, la cuota de abril, el espacio Empresa y su cuenta, con $100 pendientes esperados. La vista previa indica un cambio de $0 en caja y de $100 a $0 en la cuota. El resultado remite al mismo ingreso del 3 de mayo. Si otra ventana ya lo aplicó a otra cuota, volver a consultar antes de ofrecer una nueva confirmación.

### Puntos del código a revisar en la implementación

- [Tipos de Finanzas](../../src/finance.ts), [formularios](../../src/FinanceDialogs.tsx), [captura rápida](../../src/CommandPalette.tsx) y [App](../../src/App.tsx). Hoy el gasto rápido llega sin espacio ni cuenta y se genera un identificador al enviar.
- [Estado y reintentos](../../src/useFinance.ts), [transporte](../../src/financeStorage.ts), [comandos de escritorio](../../src-tauri/src/main.rs) y [motor de transacciones](../../src-tauri/src/finance/mod.rs). Conservar la comprobación de sesión, la exclusión de escrituras concurrentes y la compatibilidad con solicitudes antiguas.
- [Servicios](../../src-tauri/src/finance/services.sql), [acciones](../../src-tauri/src/finance/actions.rs), [distribución](../../src-tauri/src/finance/report.rs), [carga inicial](../../src-tauri/src/finance/initial.rs) y [validación de copias](../../src-tauri/src/finance/validation.rs). Mantener identificadores, precisión de las fechas y el orden de recuperaciones.
- [Cálculos de React](../../src/financeView.ts), [consultas](../../src-tauri/src/pulso_tools/queries.rs), [previsualización](../../src-tauri/src/pulso_tools/preview.rs) y [confirmación de Pulso](../../src-tauri/src/pulso_tools.rs). Actualmente el mes delimita ciertos totales y los filtros se aplican a los registros por separado. Resolver el proyecto de un ingreso a través del servicio y calcular ambos sobre la misma selección.

La revisión se aprobó y se implementaron los puntos 1.3 a 1.6 con copias ficticias. El [plan general](README.md#seguimiento) mantiene el estado actualizado.
