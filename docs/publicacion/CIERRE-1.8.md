# Pulso · Finanzas con y sin socios

**26 de diciembre de 2026 · [Etapa 1](../HOJA-DE-RUTA.md#etapa-1) · 1.8 implementado en la demo aislada**

**Empresa funciona desde el primer movimiento sin configurar un reparto.** Si una persona adelanta $60 y después se cobran $100, se le reconocen $60 de reintegro. Los $40 restantes quedan en el espacio. En una economía con el acuerdo histórico, el mismo cobro mantiene los $20 para cada socio. En ambos casos hay un único ingreso de $100.

![Gestión de una economía sin socios, con la prioridad de reintegro y el acceso a Nueva regla](demo-finanzas-gestion.png)

## Decisiones de uso

- **Resumen.** Una base vacía abre Personal. Con historial comercial se conserva Empresa. Una Empresa nueva muestra Dinero disponible y permite completar el saldo inicial. Los adelantos en pesos o el acuerdo histórico dan prioridad a Saldo por recuperar si la persona no eligió otro indicador. El panel de ganancias aparece cuando hay ganancias asignadas.
- **[Registrar un adelanto](demo-finanzas-adelanto.png).** Un gasto operativo usa una cuenta. Un adelanto requiere identificar al aportante y evita un débito de caja. El campo sugiere participantes vigentes y aportantes registrados en el mismo espacio y moneda. Haber pagado un gasto no otorga una participación en las ganancias.
- **[Nueva regla](demo-finanzas-regla.png).** Gestión permite agregar participantes, porcentajes y fecha de vigencia. Una lista vacía deja el excedente en el espacio. Las reglas explícitas tienen prioridad, incluidas las que dejan de repartir. Las entregas a personas se registran aparte.
- **[Renovaciones](demo-finanzas-renovacion.png).** Con Finanzas y Cobros y servicios activos se puede registrar un adelanto junto al nuevo vencimiento. En una economía nueva empieza desmarcado. El flujo histórico conserva el aportante anterior como sugerencia editable. Sin adelanto se actualiza la fecha. Reintentar una renovación confirmada con otra persona produce un error y conserva el único gasto original.
- **[Planilla inicial](demo-finanzas-carga.png).** La revisión muestra el aportante editable de cada gasto y requiere la cuota mensual para los cobros recurrentes o pausados. Los valores ausentes quedan por completar. La confirmación identifica cada adelanto. El [Excel de ejemplo](../../public/ejemplo-carga-inicial.xlsx) usa dos aportantes ficticios y conserva los doce movimientos. Para gastos operativos sigue disponible la importación de Movimientos.

## Pantallas, movimiento y preferencias

Se conservan la jerarquía de grafito, las filas con esquinas rectas y margen lateral y las transiciones de las vistas. Aportante se alinea con Tipo de gasto. En las renovaciones, importe y fecha comparten una fila si hay espacio. Los campos nuevos entran en 160 ms con opacidad y 3 px de desplazamiento. Con movimiento reducido aparecen de inmediato.

| Alcance | Qué se conserva |
| --- | --- |
| Perfil del espacio | La opción global de Finanzas decide su presencia en la navegación. Al ocultarla se aplica la dependencia existente de Cobros y servicios. Las operaciones y sus vencimientos conservan el origen. |
| Preferencias en este equipo | Las vistas opcionales dependen del espacio. El indicador y la cuenta sugerida distinguen también la moneda. Son decisiones de presentación locales que quedan fuera de la copia de SQLite. |
| Durante la sesión | Al volver a activar Finanzas se recuperan el espacio y la moneda elegidos. Cada economía conserva su vista, período y filtros. Al reiniciar se aplica la selección inicial según el historial. |
| En la copia | Se guardan los datos, la modalidad histórica, las reglas, los participantes, la conciliación y los vínculos. Cambiar la visibilidad de Finanzas no escribe movimientos. |

Se contrastó la [revisión integral](../finanzas/REVISION-INTEGRAL.md). Resumen, Movimientos, Cuentas e Informes continúan disponibles. Personal admite Planificación, Empresa admite Gestión y los espacios creados por la persona admiten ambas. Renombrar Empresa mantiene su identidad. Una vista opcional oculta puede abrirse desde un enlace directo sin cambiar la preferencia.

## Compatibilidad de datos

La [migración financiera a versión 11](../../src-tauri/src/finance/distribution.sql) se ejecuta en una transacción. Las bases anteriores con carga inicial o con cobros, adelantos o entregas de Empresa en ARS conservan el comportamiento histórico. Una base vacía o con actividad exclusivamente personal queda sin socios. La demo con ejemplos mantiene el acuerdo anterior para poder comprobarlo. El indicador de compatibilidad solo se aplica al acuerdo original de Empresa en pesos.

El [cálculo](../../src-tauri/src/finance/report/management.rs) respeta los adelantos pendientes a la fecha del cobro, el orden de antigüedad predeterminado y las reglas que modifican ese orden. Mantiene la alternancia del centavo histórico y la rotación de empates en las reglas por porcentaje. Las consultas y confirmaciones locales del asistente usan las mismas asignaciones.

La [carga inicial](../../src-tauri/src/finance/initial.rs) conserva la conciliación por orden de filas de la planilla, aun cuando las fechas estén desordenadas. En nuevas cargas se identifica qué parte de cada ingreso cubrió a cada aportante y se guarda el excedente sin asignar en centavos. La restauración comprueba que los importes coincidan. Las conciliaciones anteriores conservan su reparto de apertura.

## Comprobaciones

Se siguió [VERIFICACION.md](../VERIFICACION.md) en la demo web de 5174 con Edge, perfiles temporales, bases descartables y datos ficticios.

| Recorrido | Resultado |
| --- | --- |
| [Perfil nuevo y anterior](../../scripts/verificar_finanzas_configurables.mjs) | Cuatro perfiles. Se validaron el inicio sin socios, $60 recuperados de $100,01, Empresa histórica en ARS y sin socios en USD, la independencia de las vistas, la reactivación, el dominio y la carga de seis gastos y seis ingresos. |
| [Restauración](../../src-tauri/src/backup.rs) | Una copia v5 con proyecto en mantenimiento, dominio, servicio y cuota conservó las relaciones, el ingreso de $100, los $60 recuperados y $20 por socio en dos restauraciones. Una carga nueva con dos aportantes conservó $40,01 sin asignar y las cuotas. Una diferencia de un centavo invalidó la copia alterada. |
| Regresión de la interfaz | Pasaron los cinco recorridos de Finanzas y los de Agenda configurable, etapas 3 y 4, proyectos, perfil, Inicio configurable y altas, cambios y bajas. Se comprobaron ventanas estrechas y movimiento reducido. |
| Pruebas y compilación | Pasaron 150 pruebas de Rust y seis de planillas. Una prueba ignorada y dos del motor opcional de dictado excluidas según la guía. Pasaron el formato de Rust, la comprobación con `pulso-demo` y las dos compilaciones web. |

La aplicación instalada, sus datos y las credenciales personales quedaron intactos. Se verificaron las herramientas del asistente con datos de prueba. La instalación de escritorio y una sesión real de ChatGPT quedan fuera de este recorrido.

**Siguiente punto · 1.9.** Adaptar el asistente y las acciones rápidas a la configuración elegida en todas sus superficies.
