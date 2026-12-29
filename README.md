**Español** · [English](README.en.md)

# <img src="src-tauri/icons/icon.png" width="40" alt=""> Pulso

Organizá tareas, entregas y cobros en Windows. Tus datos se guardan en tu equipo y podés trabajar sin conexión. El asistente es opcional.

**[Ver recorrido · 54 s](https://youtu.be/HPqm24mA6Ic)** · [Probar la demo](#probar-la-demo) · [Compilar](#compilar-para-windows) · [Arquitectura](#arquitectura) · [Pruebas](docs/VERIFICACION.md)

[![Ver el recorrido en YouTube. Inicio muestra la entrega de Casa Norte en dos días y la checklist del catálogo en Retomar.](docs/portfolio/inicio.webp)](https://youtu.be/HPqm24mA6Ic)

*Recorrido sin audio, con datos ficticios e IA simulada.* [Transcripción y capturas](docs/portfolio/recorrido.md)

## Del catálogo al cobro

Casa Norte necesita el catálogo en dos días. Con `Ctrl + K`, anotá el envío en la checklist del proyecto. Mové la tarea a **Entrega**, agregale un aviso y volvé al texto original desde **Agenda**.

[![La sección Entrega reúne la nota sobre el PDF, la revisión de enlaces y la tarea de enviar el catálogo](docs/portfolio/lista.webp)](docs/portfolio/lista.webp)

Quedan $25.000 por cobrar. Cuando llegue el pago, registrá la cuota de abril con la fecha real de mayo. El resumen del proyecto muestra los $75.000 cobrados y el saldo en cero.

[![Resumen económico de Casa Norte en pesos argentinos con el presupuesto completo cobrado](docs/portfolio/saldo.webp)](docs/portfolio/saldo.webp)

¿Querés hacer un seguimiento? Desde la lista, pedile a Pulso que agregue una tarea para confirmar la recepción. La [propuesta simulada](docs/portfolio/asistente.webp) muestra la lista de destino y espera tu confirmación.

[Ver la presentación de Pulso · 53 s](https://youtu.be/_21kamB08UQ) · Con música instrumental

## Arquitectura

[React 19 y TypeScript](src/App.tsx) gestionan la interfaz. En el escritorio, [Tauri 2 y Rust](src-tauri/src/main.rs) conectan las ventanas y los atajos con SQLite. La demo web usa Vite, almacenamiento del navegador y un auxiliar de Rust para Finanzas. El [mapa técnico](docs/ARQUITECTURA.md) sigue una edición desde el teclado hasta el disco.

<details>
<summary>¿Cómo encuentra Agenda una tarea que cambió de sección?</summary>

El [editor](src/Editor.tsx) trata tareas y párrafos como [bloques con identidad propia](src/checklistContent.ts). Al mover una tarea, su identificador se conserva. El aviso puede volver a ese bloque aunque cambie su posición.

El [recorrido de checklists](scripts/verificar_checklists_configurables.mjs) crea el aviso, mueve la tarea y vuelve desde Agenda. También prueba completar, reabrir y deshacer.

</details>

<details>
<summary>¿Qué evita que un reintento registre dos veces el mismo cobro?</summary>

[La interfaz](src/financeStorage.ts) envía un identificador de operación. [Rust](src-tauri/src/finance/mod.rs) comprueba `finance_requests` dentro de la transacción y registra los importes en centavos enteros. Repetir la misma solicitud evita duplicar el ingreso y su reparto.

En las [pruebas de Finanzas](src-tauri/src/finance/tests.rs), `delayed_receipt_recovers_outstanding_expenses_then_splits_profit_once` verifica un cobro tardío que cubre adelantos y reparte el excedente una sola vez.

</details>

<details>
<summary>¿Cómo se restaura una copia anterior sin perder cambios recientes?</summary>

El editor agrupa escrituras. [SQLite](src-tauri/src/storage.rs) comprueba la revisión del espacio al guardar. Al [restaurar](src-tauri/src/backup.rs), Pulso migra la copia de trabajo y cambia la generación del espacio, de modo que una operación pendiente sobre la versión anterior no pueda sobrescribirlo.

En [copias](src-tauri/src/backup.rs), `old_copy_is_previewed_without_writes_and_only_its_restored_copy_is_upgraded` comprueba que el original quede intacto. En [herramientas](src-tauri/src/pulso_tools/tests.rs), `stale_workspace_and_restored_identity_do_not_overwrite_user_changes` comprueba el rechazo de cambios desactualizados.

</details>

<details>
<summary>¿Cuándo se escribe la tarea que propone el asistente?</summary>

El [asistente](src-tauri/src/pulso) usa [herramientas](src-tauri/src/pulso_tools) según los [permisos habilitados](src-tauri/src/pulso_tools/availability.rs). La [vista previa](src-tauri/src/pulso_tools/preview.rs) identifica el cambio y su destino. Podés descartarlo o [confirmarlo](src-tauri/src/pulso_tools.rs). El [registro local de actividad](src-tauri/src/pulso_tools/review.rs) resume la operación.

La [prueba de propuestas](src-tauri/src/pulso_tools/tests.rs) `a_proposal_does_not_change_the_document_and_a_retry_preserves_order_and_ids` comprueba que la propuesta deje intacto el documento y que un reintento conserve el orden y los identificadores.

</details>

Consultá el [modelo de trabajo](BRIEF.md), las [decisiones de diseño y movimiento](DESIGN.md) y la [guía de pruebas locales](docs/VERIFICACION.md).

## Probar la demo

**La primera prueba se hace en el navegador.** La demo usa ejemplos ficticios, simula las respuestas del asistente, el dictado y la actividad de los agentes. Podés recorrerla sin cuentas externas ni instalar Pulso. Para repetir el [caso del catálogo](docs/portfolio/recorrido.md) prepará un proyecto de ejemplo. Los datos iniciales pueden variar. La primera compilación requiere descargar dependencias si todavía no las tenés.

En Windows x64 necesitás Git, Node.js 22.20 o posterior con npm, Rust estable con Cargo para MSVC y las herramientas de compilación de C++ con Windows SDK. WebView2 se usa al abrir la aplicación de escritorio. Para los [recorridos automáticos](docs/VERIFICACION.md) usá Microsoft Edge y PowerShell 7.

Desde PowerShell, copiá la URL de **Code → HTTPS** del repositorio que querés probar. Si ya tenés el clon, empezá en su raíz con `npm.cmd ci`.

```powershell
$origen = Read-Host 'URL o ruta del repositorio'
git clone -- $origen Pulso
Set-Location -LiteralPath .\Pulso
npm.cmd ci
npm.cmd run dev:pulso
```

1. Abrí [la demo con ejemplos](http://127.0.0.1:5174/). Probá `Ctrl + K`, buscá una checklist y abrila. La primera consulta financiera compila un auxiliar en Rust y puede tardar varios minutos.
2. Para probar el primer uso abrí [la bienvenida](http://127.0.0.1:5174/?perfil-nuevo) en una sesión privada nueva. Escribí una tarea, terminá la bienvenida y recargá la página. La tarea debería seguir ahí. El parámetro respeta los espacios existentes.
3. Detené el servidor con `Ctrl + C`. El navegador conserva los documentos por origen y la demo guarda Finanzas en SQLite temporal. Cerrá todas las ventanas privadas para empezar otra sesión. Usá únicamente datos ficticios.

Si el puerto está ocupado o no abre Finanzas, consultá [cómo diagnosticar la demo](docs/VERIFICACION.md#diagnostico-demo).

## Un recorrido por Pulso

<details>
<summary>Bienvenida, proyectos, checklists, agenda, asistente y finanzas</summary>

Al abrir un espacio nuevo, la [bienvenida](docs/publicacion/CIERRE-2.1.md) te permite elegir herramientas, guardar una primera tarea o restaurar una copia. Podés omitirla y volver desde **Perfil → Personalización → Revisar bienvenida**. Si interrumpís el recorrido, Pulso conserva el paso y el borrador en ese equipo.

En un espacio vacío, [Proyectos y Checklists](docs/publicacion/CIERRE-2.2.md) te ofrecen crear el primer elemento. Podés empezar con **Anotar una tarea** y elegir un proyecto más adelante. En Agenda, el botón **Ver todo** seguido del mes quita el filtro de tipo sin cambiar la fecha. Si falta consultar vencimientos, podés seguir usando los avisos locales y volver a intentarlo.

Podés trabajar sin cuenta de ChatGPT y sin conexión a internet. Con la lupa o `Ctrl + K` podés buscar por texto y abrir el registro original. En **Anotar rápido** podés guardar una nota en una checklist, crear un aviso o registrar un movimiento si usás Finanzas. [Ver el recorrido sin IA](docs/publicacion/CIERRE-2.4.md).

Desde **Perfil → Personalización** podés cambiar las herramientas que usás. Desde [Inicio sin asistente](docs/publicacion/demo-listas-inicio.png) o con `Ctrl + K` podés anotar tu primera tarea. Al guardarla, Pulso crea la **Bandeja de entrada** si todavía no tenés listas. La sección **Agenda** reúne tus turnos y vencimientos.

1. **Abrí un proyecto.** Una [tesis](docs/publicacion/demo-proyecto-tesis.png) muestra sus listas, fechas, avance y próxima tarea. En un [trabajo comercial](docs/publicacion/demo-proyecto-comercial.png) podés sumar clientes, dominios y un presupuesto. Desde **Opciones del proyecto** podés duplicar o archivar la ficha.
2. **Trabajá en una checklist.** Intercalá tareas y párrafos, ordenalos con el mouse o el teclado y activá Concentración para escribir con el progreso a la vista. Si borrás un bloque, tenés cinco segundos para recuperarlo. Podés [buscar en el contenido](docs/publicacion/demo-listas-busqueda.png), vincular un aviso a una tarea o [duplicar la lista](docs/publicacion/demo-listas-copia.png) con las casillas desmarcadas y sin copiar los avisos.
3. **Consultá a Pulso.** Con el asistente habilitado, usá `Alt + P` desde el editor o buscá **Consultar a Pulso** en `Ctrl + K`. Revisá las [referencias del mensaje](docs/publicacion/demo-asistente-referencias.png) antes de enviarlo. Si ocultaste una sección, podés [reactivarla o quitar la referencia](docs/publicacion/demo-asistente-borrador.png) sin perder el borrador. El dictado se controla por separado desde el perfil.
4. **Organizá tu agenda.** En [Calendario](docs/publicacion/demo-agenda-lista.png) podés anotar un turno con hora y duración, un aviso de día completo o una [reunión recurrente](docs/publicacion/demo-agenda-serie.png). En la vista mensual, usá las [flechas para elegir la fecha](docs/publicacion/CIERRE-2.5.md#agenda-con-teclado) y Enter para abrirla. También ves entregas, cuotas, dominios y suscripciones. Podés actualizar la fecha de un dominio sin registrar un gasto. Al registrar un cobro se actualizan el movimiento y su vencimiento en la misma operación.

![Consulta sobre una checklist desde el editor de Pulso](docs/checklist.png)

Finanzas abre en **Personal** cuando empezás con las cuentas vacías. En **Empresa** podés trabajar [sin socios](docs/publicacion/demo-finanzas-gestion.png). Si alguien adelanta un gasto, indicá quién lo pagó. Los cobros cubren primero los adelantos más antiguos y el excedente queda en el espacio hasta que definas una regla para futuros ingresos. Las [cuentas anteriores](docs/publicacion/CIERRE-1.8.md) conservan sus conciliaciones, participantes y repartos.

</details>

## Compilar para Windows

Elegí un comando desde la raíz del clon después de `npm.cmd ci`. **Pulso Pruebas de escritorio puede conectarse a servicios reales.** Para reproducir errores con datos simulados empezá por la demo web. Antes de probar una ventana nativa revisá los [perfiles y modelos](docs/INTEGRACIONES.md#perfiles-y-copias).

| Comando | Resultado |
| --- | --- |
| `npm.cmd run desktop` | Abre la aplicación de escritorio en desarrollo con recarga automática. |
| `npm.cmd run desktop:pulso` | Abre Pulso Pruebas con perfil propio y datos de ejemplo. |
| `npm.cmd run desktop:build` | Genera el ejecutable en `src-tauri/target/release/pulso.exe`. |
| `npm.cmd run desktop:installer` | Genera el instalador NSIS en `src-tauri/target/release/bundle/nsis/`. |
| `npm.cmd run installer:pulso` | Genera el instalador independiente de Pulso Pruebas. |
| `npm.cmd run installer:pulso -- --sin-ejemplos` | Genera Pulso Pruebas para recorrer la bienvenida desde cero en `src-tauri/target-pulso-demo/sin-ejemplos/release/bundle/nsis/`. |

Generar un instalador deja un archivo en disco. Para comprobar ventanas y persistencia sin ejecutarlo, seguí el [recorrido nativo aislado](docs/VERIFICACION.md#windows). Las rutas de compilación suponen el directorio de salida predeterminado. Antes de distribuir revisá los [avisos del instalador](docs/RECURSOS.md#avisos-del-instalador-de-windows-x64).

Las dos variantes de **Pulso Pruebas** comparten la instalación y el perfil de pruebas. Actualizar conserva los datos. Para probar el primer inicio, usá una cuenta de Windows que nunca haya abierto Pulso Pruebas. La variante sin ejemplos empieza con la asistencia desactivada, omite el cliente local de Google y usa su propia carpeta de modelos de voz.

### Datos y funciones opcionales

El editor, el calendario y las finanzas funcionan sin iniciar sesión. La instalación guarda el espacio en `%LOCALAPPDATA%\ar.deltanube.personalworkspace\workspace.sqlite3`. Desde el perfil podés configurar copias de seguridad, restaurar el espacio e importar una [planilla de ejemplo](public/ejemplo-carga-inicial.xlsx).

En [Ajustes → Integraciones](docs/publicacion/CIERRE-2.3.md) podés revisar qué está disponible, qué permisos diste y qué datos se comparten. Podés dejar todo apagado.

- **Asistente.** Podés activarlo e iniciar sesión por separado. Las consultas y los archivos adjuntos se procesan en el servicio conectado. Podés revisar las acciones propuestas antes de confirmarlas.
- **Dictado local.** En un perfil nuevo empieza apagado. Requiere el motor nativo de transcripción y el modelo Parakeet. Los binarios y el modelo se distribuyen por separado.
- **Google.** Gmail, Calendar y Drive requieren un cliente OAuth de escritorio propio. Sin esa configuración, la aplicación compila con esas conexiones deshabilitadas.
- **Agentes.** El panel de Inicio muestra actividad y cuotas de Codex y Antigravity cuando encuentra sus fuentes locales.

Consultá la [configuración de integraciones](docs/INTEGRACIONES.md) para preparar una compilación con estas funciones y conocer qué datos usa cada una.

## Colaborar

Consultá la [guía de contribución](CONTRIBUTING.md) y la [hoja de ruta](docs/HOJA-DE-RUTA.md). Para informar problemas de privacidad o permisos, seguí la [política de seguridad](SECURITY.md).

## Licencia

El código propio de Pulso y los [cinco íconos de navegación](src/icons/SOURCE.md) se distribuyen bajo la [licencia MIT](LICENSE). Las integraciones usan pictogramas de Lucide junto al nombre de cada servicio.

El [inventario de recursos y dependencias](docs/RECURSOS.md) detalla la procedencia de los sonidos, las imágenes, la tipografía y los componentes opcionales.
