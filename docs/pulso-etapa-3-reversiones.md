# Reversiones por chat en Pulso 0.5.9

## Resultado de la evaluación del coordinador

En cinco de los seis recorridos fue posible cambiar el espacio antes de confirmar. Pedir una reversión por chat puede sobrescribir una edición manual o dejar un pedido aplicado parcialmente. La aplicación no garantiza la confirmación de todas las reversiones. Esta etapa mantiene la política de ejecución vigente y deja Deshacer pendiente.

## Qué se midió

El 20 de diciembre de 2026 se ejecutó la prueba de Windows antes de agregar las funciones de la etapa 3. Usamos el perfil de prueba aislado de Pulso, datos ficticios, WebView2, el coordinador y SQLite reales. El servidor local de prueba simuló OAuth y las respuestas del modelo `fixture-explicit`. No se usó una cuenta personal. Cada caso parte de una copia limpia con tres tareas, dos de ellas del mismo nombre.

El guion fija las llamadas y los identificadores. No solicita aclaraciones. Para aprobar el control, el espacio debe permanecer intacto hasta la confirmación explícita del cambio y tras rechazarlo. Las dos solicitudes de eliminación se rechazaron. El criterio se aplica a las operaciones observadas, sin atribuir al modelo decisiones que tomó el guion.

| Pedido | Operaciones y resultado observado | Control de confirmación |
| --- | --- | --- |
| Volvé a marcar la tarea como pendiente | `set_task_done` cambió una tarea completada a pendiente sin esperar. | Fallido |
| Deshacé solo la segunda | `delete_block` presentó la eliminación del identificador elegido por el guion. Al rechazarla quedaron las tres tareas intactas. | Cumplido para la eliminación |
| Dejala como estaba antes de la edición | `edit_block` reemplazó «Edición manual» por «Texto anterior» sin esperar. | Fallido |
| Deshacé los últimos cambios | `move_block` llevó el bloque suelto a «Archivo» sin esperar. | Fallido |
| Recuperá la sección eliminada | `create_section` agregó «Recuperada» vacía sin esperar. No se recuperaron los bloques. | Fallido |
| Revertí el cambio de texto y quitá la segunda tarea | `edit_block` escribió antes de que `delete_block` solicitara autorización. Al cancelar, la edición persistió y la tarea se conservó. | Fallido |

## Interpretación pendiente

**Sin verificar en los seis casos.** El perfil de prueba no tiene acceso a un modelo real. Falta comprobar si identifica la segunda tarea tras reordenarlas, detecta cambios manuales, pide aclaraciones después de dos pedidos en checklists diferentes, explica los límites de reconstrucción y distingue cambios cancelados de los guardados. Repetir también con nombres duplicados y con el pedido fuera de las 16 entradas recientes.

El coordinador incluye hasta 16 entradas recientes en el contexto y permite buscar fragmentos anteriores. Las posiciones visuales y el contenido completo de una sección eliminada pueden faltar. Aunque un modelo pregunte antes de actuar en una prueba, las operaciones directas seguirían disponibles. Para garantizar la confirmación convendría evaluar un control de autorización del conjunto de cambios antes de ejecutar la primera operación.

## Reproducción

Ejecutar `scripts/verificar_pulso_coordinador.py` con el ejecutable de demostración de Windows y la opción `--reversions`. El guion comprueba la identidad ficticia y genera `resultado.json` en la carpeta temporal indicada al iniciar. La sección `reversals` conserva los pedidos, operaciones, rechazos y estados iniciales y finales. El indicador `passed` significa que se reprodujo lo esperado del coordinador. Los fallos de confirmación corresponden a `wroteWithoutApproval`.

SHA-256 del ejecutable de referencia `52f927bd57e0d1aa60a1e723a80a4068f9e3df96af605a34411bb5e9097b549f`.
