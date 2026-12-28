# Modelo de trabajo de Pulso

Una persona puede empezar con una tarea suelta, organizar una entrega con varias listas o llevar sus cuentas. La checklist puede existir de forma independiente o pertenecer a un proyecto. Un proyecto puede ser una tesis, una reforma o un encargo profesional. Los datos comerciales son opcionales.

## Empezar con lo necesario

La [bienvenida](docs/publicacion/CIERRE-2.1.md) permite elegir herramientas, omitir el recorrido o restaurar una copia. Las preferencias se pueden revisar desde el perfil. Ocultar una sección conserva sus registros. La autorización de una cuenta y los permisos sobre archivos se administran por separado.

- **Estudio y uso personal.** Guardar una tarea desde Inicio, encontrarla con `Ctrl + K` y asociarle un aviso. La primera captura puede crear la Bandeja de entrada.
- **Trabajo con clientes.** Reunir listas, entregas y renovaciones en un proyecto. Registrar un cobro una sola vez y revisar su efecto en Agenda y Finanzas.
- **Cuentas personales.** Registrar un gasto sin crear un cliente ni incorporar socios. Usar Empresa solo si hace falta.

Los tres recorridos funcionan sin IA. El [mapa técnico](docs/ARQUITECTURA.md) indica dónde se guardan los cambios y cómo verificar cada recorrido.

## Del proyecto al cobro

Un proyecto puede tener varias checklists y estar asociado a servicios o dominios. La ficha permite revisar el avance y abrir cada registro en su sección de origen.

![Ficha de proyecto con sus checklists](docs/proyecto.png)

### Edición

Una checklist agrupa tareas y párrafos en secciones. Al mover un bloque se conserva su identidad, de modo que el editor puede recuperar el foco y el orden. El progreso solo cuenta tareas. Los párrafos sirven para guardar decisiones o información de contexto.

El modo Concentración oculta la navegación secundaria mientras se escribe. La selección del texto se conserva al activarlo y al salir. Las eliminaciones de tareas, párrafos y avisos se pueden deshacer durante cinco segundos.

### Calendario

El calendario combina entregas, cuotas de clientes, renovaciones, suscripciones personales y avisos manuales. Cada evento conserva el vínculo con el registro que lo originó. Una cuota puede vencer en abril y cobrarse en mayo. En ese caso la cuenta del cliente identifica el período de abril y el ingreso se registra en mayo.

### Finanzas

En una cuenta nueva, Empresa comienza sin socios. Los adelantos identifican a quien pagó y se recuperan por antigüedad. El excedente queda en el espacio. En Gestión podés definir otra prioridad de reintegro y un reparto para ingresos futuros. Las reglas distinguen el espacio, la moneda y la fecha de vigencia.

El [acuerdo histórico](docs/publicacion/CIERRE-1.8.md) se conserva para las cuentas anteriores de Empresa en pesos que lo usaban y para la demo con datos de ejemplo.

1. Un gasto adelantado queda pendiente de reintegro.
2. Al ingresar un cobro, se cubren primero los gastos pendientes más antiguos existentes en la fecha del cobro.
3. El excedente se reparte en partes iguales. Cuando sobra un centavo, el destinatario se alterna entre operaciones.

Por ejemplo, con $60 pendientes de reintegro y un cobro de $100, se reintegran $60 y se reparten $20 por persona. El historial del cliente registra un único ingreso de $100. El vencimiento de una cuota por sí solo no modifica el saldo.

La cuenta Personal tiene su propio registro de suscripciones y pagos. Un gasto personal queda fuera del reparto de Empresa.

### Importación inicial

La [planilla de ejemplo](public/ejemplo-carga-inicial.xlsx) muestra los encabezados y los tipos de dato admitidos. La importación distingue los pagos individuales de los acumulados. Si un importe resume varios meses, se registra el total conocido y se confirma el período cubierto antes de generar las próximas cuotas. Así se evita inventar fechas de cobro o volver a contabilizar ingresos ya cargados.

### Asistente

Desde una sección se puede hacer una consulta sobre un proyecto, una checklist, un bloque, una fecha o un período. La referencia se toma al enviar el mensaje. Cambiar de pantalla mientras se procesa la consulta no altera el destino del pedido. El historial es compartido y cada barra conserva su propio borrador.

El acceso a carpetas, la conexión a una cuenta y la confirmación de una operación son decisiones independientes. La [guía de integraciones](docs/INTEGRACIONES.md) explica las diferencias entre la demo y la aplicación instalada.
