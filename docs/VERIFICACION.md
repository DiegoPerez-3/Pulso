# Verificación de Pulso

Los comandos de esta guía se ejecutan desde la raíz del proyecto en PowerShell. Usá datos ficticios para las pruebas de interfaz. Para los requisitos del entorno, consultá el [README](../README.md).

Para elegir un recorrido concreto, mirá [qué probar según el cambio](../CONTRIBUTING.md#elegir-las-pruebas). Los controles de documentación y privacidad requieren Git y Python 3.11 o posterior. La interfaz automatizada usa Edge y las dependencias instaladas por npm. El bloque de Windows nativo requiere además WebView2 y Playwright para Python.

## Documentación

```powershell
python -B scripts/verificar_documentacion.py
```

El [verificador local](../scripts/verificar_documentacion.py) recorre los Markdown que Git incluiría, incluidas las plantillas. Comprueba destinos de enlaces e imágenes, anclas de Markdown y referencias a comandos npm y archivos de prueba. No abre enlaces externos ni ejecuta los ejemplos. Antes de publicar, repetí la comprobación en el clon seleccionado. Revisá por separado el acceso público, las capturas y el formulario de [seguridad](../SECURITY.md) desde una cuenta sin permisos de administración y sin enviar un reporte de prueba.

## Revisión previa a la publicación

Usá Python 3.11 o posterior y un clon con el historial completo. Desde la raíz ejecutá

```powershell
python -B scripts/test_auditar_publicacion.py
python -B scripts/auditar_publicacion.py
```

El [control local](../scripts/auditar_publicacion.py) revisa las referencias Git disponibles, el índice y los archivos del directorio de trabajo que Git incluiría, incluidos los nuevos. Los archivos ignorados que nunca se versionaron quedan fuera. El informe indica el tipo de coincidencia, la revisión y los primeros doce caracteres de la huella SHA-256 de la ruta relativa en UTF-8 con barras simples. Usá `git ls-tree -r <commit>` para ubicar un objeto por su identificador sin publicar el contenido de la alerta.

Comprobá las capturas, los ejemplos y los metadatos de forma manual. Si cambia la planilla ficticia, revisá también las hojas ocultas, propiedades, relaciones externas y comentarios antes de actualizar su huella aceptada. Repetí los controles sobre el commit definitivo y verificá por separado los recursos del instalador.

## Compilación y pruebas locales

```powershell
npm.cmd ci
npm.cmd audit
npm.cmd run notices
npm.cmd run build
npm.cmd run build:pulso
node --experimental-strip-types --test scripts/verificar_planilla.test.mjs
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --manifest-path src-tauri/Cargo.toml --locked -- --skip voice::ffi::tests
```

La auditoría de npm consulta el registro configurado y puede cambiar con nuevos avisos. Si falla por conexión, queda pendiente. Si informa un problema, revisá la versión fijada y el alcance antes de modificar dependencias. Conservá el servidor de desarrollo en la interfaz local.

La batería de Rust comprueba la migración de un espacio previo vacío, la revisión y la generación del perfil, la configuración de asistencia local y la restauración de copias válidas e incompatibles. Los casos de perfil usan bases descartables. Para comprobar también la variante de escritorio de prueba sin instalarla, ejecutá `cargo check --manifest-path src-tauri/Cargo.toml --locked --features pulso-demo`.

La última orden del bloque excluye las pruebas que cargan el motor opcional de dictado. Si tenés las [bibliotecas de transcripción](INTEGRACIONES.md#dictado), ejecutá también `cargo test --manifest-path src-tauri/Cargo.toml --locked`. La prueba de Parakeet usa audio de silencio cuando encuentra el modelo instalado.

## Automatización en Windows

El [flujo de GitHub Actions](../.github/workflows/verificacion.yml) usa el historial completo y permisos de lectura. Ejecuta los controles de privacidad, las dos compilaciones web, las pruebas de importación y Rust y cuatro recorridos de Edge. Para reproducir la última parte localmente, dejá libre el puerto 5174 y ejecutá desde PowerShell 7

```powershell
cargo build --manifest-path src-tauri/Cargo.toml --locked --example finance-preview
./scripts/verificar_demo.ps1
```

La prueba inicia una demo aislada, recorre bienvenida, navegación, productividad del asistente y modelo financiero, y cierra el proceso que abrió. La validación con lectores de pantalla, ventanas nativas, conexiones reales, motor de voz e instalador requiere recorridos aparte. Antes de distribuir, verificá los [avisos del instalador y sus exclusiones](RECURSOS.md#avisos-del-instalador-de-windows-x64).

## Interfaz

Los recorridos usan Playwright con Microsoft Edge en modo sin ventana. Arrancá la demo en una terminal y esperá a que termine de compilar el auxiliar de Finanzas antes de ejecutar las pruebas con límites de tiempo cortos.

```powershell
npm.cmd run dev:pulso
```

En otra terminal, indicá la URL de la demo para los recorridos que admiten cambiar de servidor y ejecutá los que correspondan al cambio.

```powershell
$env:WEEKORA_TEST_URL = 'http://127.0.0.1:5174/'
node scripts/verificar_iconos.mjs
```

<a id="diagnostico-demo"></a>

### Si la demo no arranca como esperabas

| Síntoma | Qué comprobar |
| --- | --- |
| El puerto 5174 está en uso | Si ya ejecutaste `npm.cmd run dev:pulso`, usá esa sesión para los recorridos individuales. Para `verificar_demo.ps1`, detené antes tu propio servidor con `Ctrl + C`. El script inicia uno y se detiene si el puerto estaba ocupado. |
| Aparecen datos anteriores al abrir `?perfil-nuevo` | Cerrá todas las ventanas privadas y abrí el enlace de bienvenida en una sesión privada nueva. El parámetro respeta el perfil local. |
| Finanzas demora o devuelve un error al iniciar | Revisá la salida de Vite. Ejecutá el comando de Cargo de [automatización](#automatización-en-windows) para ver el diagnóstico completo de Rust, MSVC y Windows SDK. Reiniciá el servidor después de recompilar. |
| La interfaz funciona pero falta una ventana nativa | Probá en [Pulso Pruebas](#windows). La demo web simula las integraciones y no registra atajos de Windows. |

### Recorridos individuales

| Prueba | Cobertura |
| --- | --- |
| `node scripts/verificar_accesibilidad.mjs` | [Teclado y accesibilidad](publicacion/CIERRE-2.5.md) en la demo de 5174. Colores forzados claros y oscuros, orden y retorno del foco, guardar y deshacer, navegación mensual, validación financiera, movimiento reducido y conversación flotante. `PROFILE_SCREENSHOTS` permite guardar las capturas en una carpeta externa. |
| `node scripts/verificar_sin_ia.mjs` | [Trabajo local](publicacion/CIERRE-2.4.md), captura, foco, preferencias entre ventanas, series y avisos de tareas, consulta interrumpida, cinco anchos y dos modos de movimiento en la demo de 5174. |
| `node scripts/verificar_configuracion_integraciones.mjs` | [Integraciones](publicacion/CIERRE-2.3.md) en 5174. Cuenta y plan simulados, autorizaciones cancelables, selección, carpetas, descarga y micrófono ficticios, atajo ocupado, preferencias, fallos recuperables, siete anchos y dos modos de movimiento. |
| `node scripts/verificar_ajustes_pulso.mjs` y `node scripts/verificar_integraciones.mjs` | Accesos, permisos de ejemplo, selector de recursos, pausa, desconexión, envío y vista compacta. |
| `node scripts/verificar_estados_vacios.mjs` | [Estados vacíos y recuperación](publicacion/CIERRE-2.2.md) en 5174 con un perfil nuevo y fecha controlada. Comprueba primeras acciones, cancelación, filtros, foco, teclado, movimiento, lecturas demoradas y fuera de orden, errores, reintentos y permisos ficticios. Guardá capturas opcionales con `PROFILE_SCREENSHOTS`. |
| `node scripts/verificar_iconos.mjs` | En 5174, comprueba tamaño, gesto y regreso al reposo en los cinco destinos, teclado y foco, búsqueda, perfil, movimiento reducido y uso táctil con Finanzas oculta. |
| `node scripts/verificar_bienvenida.mjs` | En 5174, [primera apertura](publicacion/CIERRE-2.1.md) con perfiles descartables. Recorre los tres usos, comprueba el acabado de los íconos, las seis opciones, la reanudación, un error de escritura, el reintento, la omisión, los formularios, la revisión, conflictos y copia simulada. Incluye teclado, cuatro tamaños y movimiento reducido. `PROFILE_SCREENSHOTS` indica la carpeta opcional para las capturas. |
| `node scripts/verificar_finanzas_configurables.mjs` | [Finanzas con y sin socios](publicacion/CIERRE-1.8.md) en 5174. Usa cuatro perfiles temporales de Edge con SQLite. Comprueba adelantos y reintegros, reglas, moneda, vistas independientes, activación, recarga, dominio, carga inicial y movimiento reducido. `PROFILE_SCREENSHOTS` permite guardar las capturas en una carpeta externa. |
| `node scripts/verificar_agenda_configurable.mjs` | [Agenda y avisos](publicacion/CIERRE-1.7.md) en 5174. Turnos y día completo, captura, errores de guardado, medianoche, cambio de mes, año bisiesto, cuatro frecuencias, omisión y recuperación, Deshacer, tarea vinculada, filtros y seis anchos. Verifica con el auxiliar de la demo una renovación de dominio sin gasto. `PROFILE_SCREENSHOTS` permite guardar las capturas en una carpeta externa. |
| `node scripts/verificar_checklists_configurables.mjs` | [Captura y checklists](publicacion/CIERRE-1.6.md) en 5174. Primer guardado desde Inicio y Ctrl + K, cancelación, error, reintento, recarga, búsqueda entre listas homónimas, foco, avisos vinculados, movimiento, pausa, recuperación, copias con y sin proyecto y cinco anchos. `PROFILE_SCREENSHOTS` permite guardar capturas fuera del repositorio. |
| `node scripts/verificar_proyectos_configurables.mjs` | [Tesis y trabajo comercial](publicacion/CIERRE-1.5.md) en 5174. Estados nuevos e históricos, avance, foco, entrega, archivo y recuperación, preferencias, contacto sin cobro, duplicación con fallo de escritura, datos financieros y seis tamaños. Para guardar capturas, indicá una carpeta externa en `PROFILE_SCREENSHOTS`. |
| `node scripts/verificar_proyectos.mjs` | Con `WEEKORA_TEST_URL` en `http://127.0.0.1:5174/`, prueba dos proyectos para un cliente, servicios independientes, historial, renovación y entrega reversible en Agenda. |
| `node scripts/verificar_grupos.mjs` | Migración de un espacio anterior, creación explícita de grupos, filtros, plegado y recarga en la demo. |
| `node scripts/verificar_inicio_configurable.mjs` | Inicio en 5174. Perfil vacío, estudio y profesional, guardado fallido y reintento, selección y foco de checklist, Agenda, aviso, herramienta oculta, resumen financiero, movimiento reducido y diez tamaños. `PROFILE_SCREENSHOTS` permite guardar [capturas](publicacion/CIERRE-1.4.md). |
| `node scripts/verificar_perfil.mjs` | Personalización en 5174. Prueba las seis opciones, el nombre opcional, dependencias, dos ventanas, cancelación, conflictos, reintentos, recarga, borradores y anchos de 390 a 1360 px. Usá `PROFILE_SCREENSHOTS` para guardar las [capturas](publicacion/CIERRE-1.3.md) en una carpeta de pruebas. |
| `node scripts/verificar_asistente_configurable.mjs` | En 5174, dos ventanas prueban el [asistente configurable](publicacion/CIERRE-1.9.md), la paleta, el dictado independiente, los borradores y las referencias ocultas o eliminadas. Comprueba la desconexión simulada y la recarga. `PROFILE_SCREENSHOTS` permite guardar las capturas. |
| `node scripts/verificar_barra_pulso.mjs` | Envío, escritura progresiva, cancelación, teclado y dictado simulado. |
| `node scripts/verificar_pulso_centro.mjs` | Composición de Inicio y estados del asistente. |
| `node scripts/verificar_presencia_pulso.mjs` | Contexto, historial, adjuntos y confirmaciones entre secciones. |
| `node scripts/verificar_panel_pulso.mjs` | Barra lateral, referencias de otras pantallas, borradores en Inicio y destino de acciones al navegar. |
| `node scripts/verificar_destino_pulso.mjs` | Dos checklists de proyectos distintos con el mismo nombre. Comprueba el contexto automático y manual y dónde se guardan las tareas al navegar antes y después del envío. |
| `node scripts/verificar_arrastre_pulso.mjs` | Arrastre de imágenes y documentos, cancelación, formatos, límites y conservación del borrador en las cuatro vistas del chat. |
| `node scripts/verificar_funciones.mjs` | Vista previa, concentración, foco de fila, recuperación de bloques y avisos. |
| `node scripts/verificar_etapa_1.mjs` | Campos, controles compartidos y ajustes. |
| `node scripts/verificar_etapa_2.mjs` | Navegación, filtros, arrastre y edición de listas largas. |
| `node scripts/verificar_etapa_3.mjs` | Calendario, fechas y vencimientos. Comprueba navegación, foco en avisos homónimos, animación de mes y pestañas, débito, renovación con gasto y cobro. |
| `node scripts/verificar_cobros_inicio.mjs` | Cobros de hoy en Inicio, cuotas atrasadas del mismo cliente, registro del cobro y cambio de día con Pulso abierto. |
| `node scripts/verificar_etapa_4.mjs` | Cuentas, cambio de mes, movimientos y recuperación de errores. |
| `node scripts/verificar_finanzas_modelo.mjs` | Perfil nuevo en 5174. Apertura al cierre, sueldo, compra por Ctrl + K con respuesta perdida, transferencia, gasto operativo, vínculo de Meridiano, protección de Casa Norte y contexto de Pulso en USD al cambiar de espacio. |
| `node scripts/verificar_finanzas_informes.mjs` | Perfil nuevo en 5174. Compara períodos, abre una barra con teclado y una categoría con el puntero, revisa CSV y XLSX, detecta duplicados y verifica conversión, cotización, filtros por proyecto y categoría, Pulso lateral y descargas leídas de nuevo. |
| `node scripts/verificar_finanzas_planificacion.mjs` | Perfil nuevo en 5174. Proyección, cambio de mes, agenda, presupuesto excedido, ahorro con respuesta perdida, USD, tarjeta, devolución, préstamos, compensación, desglose de deuda pendiente, historial, teclado, contraste, movimiento reducido y Pulso lateral. |
| `node scripts/verificar_finanzas_profesional.mjs` | Perfil nuevo en 5174. Altura y separación de los selectores de mes y proyecto, fondo de filas con esquinas rectas y contenido fijo al pasar el puntero, abonos parciales, corrección de Casa Norte, Atlas, proveedor, consulta desde Inicio y Vencimientos, entrega, regla, Pulso lateral, recarga, USD sin socios, teclado y movimiento reducido. |
| `node scripts/verificar_finanzas_vistas.mjs` | Perfil nuevo en 5174. Resumen, cambio de nombre de Empresa, visibilidad de vistas por espacio, curva diaria, selección, duplicación, retorno de foco, transferencias y anulación, archivo, barra lateral, contraste, teclado, lectura fallida y movimiento reducido. |
| `node scripts/verificar_etapa_5.mjs` | Estados vacíos, finalización y errores de guardado. |

Para revisar las dos indicaciones de foco de la versión 0.5.9, mantené el puntero sobre la pestaña al pasar de Resumen a Movimientos. La línea debe permanecer visible durante todo el recorrido. Después, editá una tarea y un párrafo. El contorno debe abarcar la fila sin desplazar las acciones. Recorré los botones con Tab y repetí la prueba con movimiento reducido.

### Modelo de Finanzas

Los recorridos del [modelo](finanzas/CIERRE-1.md), las [tres vistas](finanzas/CIERRE-2.md), la [gestión profesional](finanzas/CIERRE-3.md) y la [planificación personal](finanzas/CIERRE-4.md) usan SQLite temporal. Para la prueba integral de altas, cambios y bajas, definí `$env:WEEKORA_TEST_URL='http://127.0.0.1:5174'` antes de ejecutar `node scripts/verificar_crud_completo.mjs`. Para guardar evidencia visual, definí `PULSO_FINANCE_SCREENSHOTS` con una carpeta de pruebas fuera del repositorio antes de ejecutar el script. Si cambia el motor Rust mientras Vite está abierto, reiniciá la demo o recompilá el auxiliar con `cargo build --manifest-path src-tauri/Cargo.toml --locked --example finance-preview`.

Las pruebas de Rust del bloque inicial incluyen la validación de copias v6 y la migración a v7 con proveedor y medio de pago, la restauración sobre otra base descartable, dos escritores simultáneos, el rechazo de una edición desactualizada y una interrupción entre la transferencia y su comprobante. Para revisar solo el nuevo modelo, usá `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib finance::account_tests`.

Para el esquema 11, la batería de Rust contrasta una economía vacía y otra con historial personal con una copia anterior de Empresa. El caso `v5_receipts_open_balances_and_transfers_survive_two_restores` conserva la cuota y el reparto de $60 más $20 por persona de un cobro de $100. El caso `neutral_opening_preserves_each_contributor_surplus_and_installments_after_restore` compara la carga inicial, los aportantes, el excedente y las cuotas tras restaurar y rechaza una copia con un centavo de diferencia.

Para el esquema 10, ejecutá `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib finance::analysis_tests`. La batería completa también consulta Informes con la herramienta nativa de Pulso usando un historial extenso y una carga sin fechas desglosadas. Para guardar las capturas del recorrido de navegador, definí `PULSO_FINANCE_SCREENSHOTS` con la ruta de una carpeta de pruebas. Consultá el [cierre de la etapa 5](finanzas/CIERRE-5.md) para cotejar los importes y los archivos.

Para el esquema 9, ejecutá `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib finance::planning_tests`. La prueba de restauración abre una copia ficticia de la versión 8, confirma un débito de mayo en junio y verifica que un cambio de precio conserve el precio original de ese pago. La batería completa comprueba además la consulta de Planificación y la confirmación del presupuesto desde Pulso.

Para el esquema 8, ejecutá `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib finance::professional_tests`. La batería completa también comprueba el historial importado al cambiar reglas y las confirmaciones de Pulso sobre una base en memoria. La aplicación de escritorio instalada no interviene en estas pruebas.

## Windows

Para verificar persistencia sin instalar Pulso, abrí otra sesión de PowerShell en la raíz del clon. Con las dependencias de npm instaladas, prepará un entorno temporal de Python y compilá la variante sin ejemplos. El comando de Tauri genera el ejecutable y omite el instalador.

```powershell
$temporal = Join-Path $env:TEMP ("pulso-qa-" + [guid]::NewGuid())
python -m venv $temporal
$python = Join-Path $temporal 'Scripts/python.exe'
& $python -m pip install playwright
$env:CARGO_TARGET_DIR = Join-Path $PWD 'src-tauri/target-pulso-demo/sin-ejemplos'
$env:WEEKORA_MODELS_DIR = Join-Path $temporal 'models'
npm.cmd run tauri -- build --no-bundle --features pulso-demo-empty --config src-tauri/tauri.pulso-demo.conf.json
if ($LASTEXITCODE) { throw 'Falló la compilación de Pulso Pruebas.' }
$demo = Join-Path $env:CARGO_TARGET_DIR 'release/pulso-pruebas.exe'
& $python -B scripts/verificar_sin_ia_windows.py $demo
```

El recorrido abre WebView2 sin conexión con datos descartables y comprueba la persistencia tras reabrir. Con el mismo ejecutable podés usar `& $python -B scripts/verificar_accesibilidad_windows.py $demo` o `& $python -B scripts/verificar_bienvenida_windows.py $demo`. Cerrá esa sesión de PowerShell al terminar para descartar las variables de entorno. Para las pruebas que requieren ejemplos usá la compilación de Pulso Pruebas con ejemplos, en la ruta indicada en cada caso.

- **[Accesibilidad en WebView2](publicacion/CIERRE-2.5.md).** Con la demo compilada y Playwright para Python, ejecutá `python scripts/verificar_accesibilidad_windows.py src-tauri/target-pulso-demo/release/pulso-pruebas.exe`. Cada ejecución usa perfiles temporales y cambia la escala de WebView2 solo dentro de la demo. Prueba 100 %, 125 %, 150 % y 200 %, incluida la ventana compacta al 200 %. Para la lectura en voz alta, seguí el recorrido manual del informe.

- **[Trabajo local en Windows](publicacion/CIERRE-2.4.md).** Con Playwright para Python y la compilación de prueba sin empaquetar, ejecutá `python scripts/verificar_sin_ia_windows.py src-tauri/target-pulso-demo/release/pulso-pruebas.exe`. Usa una base temporal, WebView2 sin conexión y proxies inaccesibles solo para el proceso de prueba. Comprueba una nota, una tarea, un aviso y dos movimientos tras dos reaperturas de SQLite.
- **[Bienvenida en Windows](publicacion/CIERRE-2.1.md).** Con Playwright para Python y la compilación aislada sin empaquetar, ejecutá `python scripts/verificar_bienvenida_windows.py src-tauri/target-pulso-demo/release/pulso-pruebas.exe`. El script usa `PULSO_DEMO_NEW_PROFILE=1`, un `PULSO_DEMO_DATA_DIR` temporal y un directorio de WebView2 propio. Verifica el cierre y la reapertura, los permisos del equipo, una falla y reintento de asistencia, el selector de Windows, restauración de SQLite y la primera tarea desde Retomar. También recorre Proyectos, la lista de Agenda e Informes sin datos y guarda una única tarea desde Checklists. Después de reiniciar comprueba la persistencia y el foco al limpiar una búsqueda. Registra el arranque por separado del primer minuto automatizado.
- **[Asistente en Windows](publicacion/CIERRE-1.9.md).** Con el ejecutable de Pulso Pruebas y Playwright para Python, ejecutá `python scripts/verificar_pulso_windows.py src-tauri/target-pulso-demo/release/pulso-pruebas.exe`. Crea su propio perfil temporal y comprueba la ventana compacta, los agentes de ejemplo, la desactivación, el atajo, el acceso flotante, el cierre a la bandeja y la reapertura. Para la prueba aislada dejá fuera la opción de modelo compartido.
- **Cierre a la bandeja.** Ejecutá `python scripts/verificar_cierre_pulso.py <ejecutable-de-pruebas>` con la compilación de Pulso Pruebas. Comprueba la X después de volver a iniciar el ejecutable desde Windows, la recuperación del borrador y las escrituras pendientes al ocultar o salir.
- **Persistencia.** En un perfil de prueba, creá una checklist, escribí en el último párrafo, cerrá la ventana y volvé a abrirla. Verificá el orden, el texto y las tareas completadas.
- **Finanzas.** Registrá una cuota, comprobá que el ingreso se cuente una vez y verificá el próximo vencimiento. Repetí el recorrido en el límite entre dos meses.
- **Integraciones.** Usá una cuenta de prueba, revisá los permisos de cada servicio y descartá una acción antes de confirmar otra. El navegador simula esas integraciones.
- **Instalador.** Para ensayar instalación y desinstalación, usá una cuenta de Windows descartable sin instalaciones anteriores. [El script de instalación](../scripts/verificar_instalador.py) verifica las claves de registro y los accesos antes de empezar. Cambiar solo la carpeta de destino no aísla el registro del usuario.

Las capturas, bases de prueba, modelos, credenciales e instaladores generados durante las verificaciones se mantienen fuera del control de versiones.
