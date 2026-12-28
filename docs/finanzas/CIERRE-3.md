# Finanzas · Cierre de la etapa 3

**25 de diciembre de 2026 · Gestión profesional · Esquema financiero 8**

La etapa se verificó en [la demo aislada](http://127.0.0.1:5174/) con perfiles descartables y en pruebas de Rust con SQLite en memoria o copias ficticias. La instalación de escritorio, la base personal y la planilla real quedaron intactas.

## Cómo recorrerla

En **Finanzas**, elegí **Empresa → Gestión**. El selector de la derecha cambia entre proyectos. Con **Todos los proyectos** se ven los pendientes del espacio y el reparto por persona. Al elegir un proyecto se muestra el acuerdo y su resultado acumulado. La fecha de corte sigue visible. Personal conserva Resumen, Movimientos y Cuentas.

1. En **Por cobrar** o **Por pagar**, elegí cliente o proveedor, concepto, proyecto, importe y vencimiento. En Empresa ARS se reutiliza la ficha del cliente por nombre y se indica cuándo se creará una nueva. Los proveedores se pueden volver a elegir por nombre desde los gastos y las cuentas. El filtro permite revisar saldos, cuentas saldadas y gastos asociados.
2. Abrí un pendiente para revisar el importe ya aplicado, la fecha efectiva y la cuenta. En un servicio elegí **Abono parcial o varias cuotas**. Cada importe queda limitado al saldo de esa cuota. El cobro completo de una o dos cuotas consecutivas conserva el acceso anterior.
3. En **Movimientos**, abrí el ingreso para revisar sus asignaciones, corregir el importe aplicado o anularlo. Al reducir el importe se libera primero la parte de las últimas cuotas. Al aumentarlo se cubren primero las más antiguas entre las vinculadas. La vista previa muestra cómo quedará cada saldo. Se pueden desvincular cuotas conservando el ingreso.
4. En **Proyecto**, debajo de las checklists, definí el presupuesto. **Ver en Finanzas** abre Gestión en el espacio, la moneda y el proyecto elegidos. **Ver movimientos del proyecto** abre todo el historial filtrado. Al registrar desde Gestión se propone ese proyecto.
5. Para ver los aportes y entregas, volvé a **Todos los proyectos**. Desplegá una persona o elegí **Nueva regla**. Las entregas registradas figuran también en el historial de la cuenta y se pueden anular.

![Gestión de Estudio Atlas](etapa3-gestion.png)

## Casos comprobados

| Escenario | Resultado |
| --- | --- |
| Adelanto de $60 e ingreso de $100 | Una entrada de $100 cubre $60 y asigna $20 a cada socio. Quien adelantó el dinero tiene $80 por recibir y la otra persona, $20. Una entrega de $80 baja el saldo de la cuenta a $20, sin cambiar la actividad mensual. |
| Meridiano · dos cuotas de $100 | Un ingreso de $60 aplica $40 a abril y $20 a mayo. Quedan $60 y $80. El saldo exigible de Empresa pasa de $50.200 a $50.140. |
| Casa Norte · corregir $50.000 a $100 | El ingreso mantiene su identificador. Febrero queda con $24.900 pendientes y marzo con $25.000. Se rechaza una segunda corrección basada en el estado anterior. |
| Estudio Atlas | Acuerdo de $850.000, cobro parcial de $600.000 y pago de $120.000 a Imprenta. El resultado es $480.000. La cuenta vence el 8 de mayo y quedan $250.000 vencidos al día 11. Se comprobó el mismo saldo desde el proyecto, Finanzas, Inicio, Vencimientos y el panel de Pulso. |
| Estudio independiente · Archivo Forma | En un espacio en USD sin socios, un ingreso de US$100,03 y un traslado reembolsable de US$20 dejan US$80,03 de resultado y US$20 por cobrar al cliente. El ingreso queda sin reparto. |
| Reglas y conciliaciones | Se probaron porcentajes inválidos, fechas retroactivas, empates de centavos, tres participantes, un cambio a trabajo sin socios, correcciones de fecha e importe, pausa, anulación y preservación de las filas importadas. |

![Proyecto con su presupuesto, resultado y cuenta pendiente](etapa3-proyecto.png)

## Decisiones de cálculo y resguardo

- **Acuerdo y deuda.** El presupuesto es opcional, por proyecto, espacio y moneda. El pendiente del acuerdo descuenta los ingresos del trabajo y excluye reintegros de clientes. El saldo por cobrar suma cuentas abiertas y cuotas generadas hasta hoy. Los importes vencidos se determinan por fecha. El resultado de caja del proyecto usa cobros efectivos menos costos pagados, incluidos los adelantados. Los gastos sin proyecto se indican por separado.
- **Abonos.** Cada operación aplica el importe íntegro a una obligación o a varias cuotas de un único servicio. Un cliente puede pagar una cuota en varias fechas. Un ingreso compatible puede vincularse conservando su fecha y cuenta. Si se trata de otro cobro se pide confirmación. El motor comprueba el saldo anterior, la moneda, la cuenta y los vínculos dentro de la misma transacción. Anular la entrada o el pago libera solo sus aplicaciones.
- **Pausas y dominios.** La pausa conserva cuotas vencidas y abonos existentes. La agenda deja de anticipar cuotas futuras sin abonos mientras dure la pausa. Los dominios a cargo del cliente permanecen en la ficha. Las renovaciones propias conservan su vínculo con el gasto y el proyecto.
- **Tres tratamientos.** El gasto operativo debita la cuenta. El adelanto identifica al aportante y queda por recuperar. El reintegro a cargo del cliente parte de un gasto pagado por el espacio y crea la cuenta por cobrar vinculada. Cobrarlo repone dinero y queda excluido del reparto. Antes de eliminar el gasto de origen hay que deshacer los abonos que dependan de él.
- **Vigencia.** El reparto se configura por espacio y moneda. Empresa ARS arranca con la recuperación histórica por antigüedad y el excedente 50/50. Los espacios nuevos comienzan sin socios. La nueva regla rige desde una fecha posterior al último ingreso registrado y a la última vigencia. Un ingreso corregido toma la regla de su fecha efectiva. Se puede recuperar primero lo más antiguo, lo más reciente o dejar desactivada la recuperación automática.
- **Centavos y entregas.** Los porcentajes se guardan en puntos básicos, con suma de 10.000, o lista vacía. Se distribuye por restos mayores y se rotan desempates. El 50/50 histórico conserva su alternancia. Lo recuperado y la ganancia se asignan a cada persona. Una entrega real debita una cuenta, separada de los gastos. Una corrección incompatible con entregas ya realizadas se revierte completa.
- **Identidad.** Las fichas de clientes y los servicios históricos de Empresa conservan sus identificadores. Los nombres de proveedores y participantes identifican sus agrupaciones dentro de cada espacio. Conviene usar nombres distintos para homónimos. Para desvincular un proyecto con acuerdo vigente se debe quitar primero el presupuesto.
- **Compatibilidad.** La migración es aditiva. Las cuotas antiguas conservan su vínculo original hasta una corrección explícita. La conciliación inicial sigue protegida. Las copias anteriores se validan con su esquema antes de migrar. Las cuentas se reconstruyen desde el cierre de apertura, incluyendo las entregas posteriores.
- **Pulso.** La consulta admite obligaciones, presupuestos, reglas y entregas. Gestión comparte filtros, espacio y moneda. El asistente nativo puede proponer abonos, pagos, acuerdos, gastos, reglas y entregas. La vista previa se calcula en una transacción que se revierte. Confirmar vuelve a verificar los datos. Las pruebas del navegador usaron respuestas simuladas y las de Rust ejercitaron las herramientas locales sin enviar datos a ChatGPT.

![Un ingreso aplicado a dos cuotas](etapa3-abono.png)

![Porcentajes y fecha de una nueva regla en la demo configurable](../publicacion/demo-finanzas-regla.png)

## Verificación reproducible

Seguí [VERIFICACION.md](../VERIFICACION.md) y ejecutá [el recorrido profesional](../../scripts/verificar_finanzas_profesional.mjs) con la demo en 5174. La fecha de referencia del navegador es el 11 de mayo de 2026. El recorrido usa un identificador nuevo por ejecución. Las capturas se guardan únicamente si se indica una carpeta en `PULSO_FINANCE_SCREENSHOTS`.

Se comprobaron la compilación de la demo, el formato de Rust, la planilla ficticia y los recorridos de modelo, vistas, gestión profesional, agenda, Finanzas, estados de error, panel de Pulso y altas, cambios y bajas. Las [pruebas contables](../../src-tauri/src/finance/professional_tests.rs) complementan los [casos de conciliación](../../src-tauri/src/finance/initial_tests.rs) y las [confirmaciones del asistente](../../src-tauri/src/pulso_tools/tests.rs). Pasaron 122 pruebas de Rust y las 5 de planilla. Se excluyeron dos de dictado opcional según la guía y quedó omitida la prueba de red de OpenID. En las pruebas del navegador se verificaron anchos de 1360, 1024, 820 y 680 px, además de la barra lateral y el movimiento reducido.

**Siguiente etapa.** El [punto 4.1](README.md#etapa-4) incorpora Planificación personal. Mantener separado ese presupuesto mensual del acuerdo profesional.
