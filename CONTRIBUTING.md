# Colaborar con Pulso

Para conocer el alcance mirá la [hoja de ruta](docs/HOJA-DE-RUTA.md). Los problemas de privacidad, pérdida de datos o acceso indebido tienen un [canal de reporte propio](SECURITY.md).

## Reproducir y proponer

1. Prepará un clon y seguí el [inicio de la demo](README.md#probar-la-demo). Para los ejemplos usá únicamente información ficticia. No hace falta iniciar sesión.
2. Indicá qué querías hacer, qué pasó, cómo reproducirlo, la versión y si estabas en el navegador o en Windows. Si proponés una función, explicá qué tarea resulta difícil hoy.
3. Usá la plantilla de [error](.github/ISSUE_TEMPLATE/error.md) o [mejora](.github/ISSUE_TEMPLATE/mejora.md). Un ejemplo útil sería «Guardé una tarea desde la bienvenida en un perfil nuevo. Al recargar esperaba verla en Inicio y apareció la bienvenida otra vez».
4. Antes de cambiar el código revisá el [modelo de trabajo](BRIEF.md), la [arquitectura](docs/ARQUITECTURA.md), el [diseño](DESIGN.md) y los [permisos de integraciones](docs/INTEGRACIONES.md). Acordá el alcance de las migraciones y de los cambios de interacción en la incidencia.

## Elegir las pruebas

Ejecutá los comandos desde la raíz del clon. La [guía de verificación](docs/VERIFICACION.md) explica los requisitos y cómo interpretar los resultados.

| Cambio | Comprobación inicial |
| --- | --- |
| Documentación y capturas | `python -B scripts/verificar_documentacion.py` y revisión visual de los datos ficticios. |
| Interfaz | `npm.cmd run build`, `npm.cmd run build:pulso` y el [recorrido de Edge correspondiente](docs/VERIFICACION.md#interfaz). Probá foco, teclado y movimiento reducido. |
| SQLite y reglas financieras | [Pruebas de Rust](docs/VERIFICACION.md#compilación-y-pruebas-locales) con una base nueva y una copia ficticia anterior. Probá reintentos, rechazo de cambios simultáneos y reapertura. |
| Comandos nativos, ventanas y permisos | [Pulso Pruebas en Windows](docs/VERIFICACION.md#windows) con un perfil temporal. Indicá qué partes se simularon. |
| Dependencias y recursos | Actualizá el archivo de bloqueo que corresponda, revisá las atribuciones y ejecutá `npm.cmd run notices`. Para cambios de npm revisá también `npm.cmd audit`. |

## Enviar un cambio

- Trabajá en una rama propia. Mantené la propuesta centrada en un problema y agregá una prueba que muestre el comportamiento esperado.
- Usá la [plantilla de propuesta de cambios](.github/pull_request_template.md). Indicá los pasos para comparar el comportamiento anterior y el nuevo.
- Describí cómo comprobar el resultado y qué quedó fuera de la prueba. Si agregaste recursos, incluí su origen y condiciones en el [inventario](docs/RECURSOS.md).
- Revisá el diff y las capturas antes de enviarlos. Evitá adjuntar perfiles, planillas reales, conversaciones, rutas personales o configuraciones de cuentas.
