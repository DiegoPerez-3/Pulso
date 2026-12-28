# Integraciones de escritorio

La aplicación base guarda el espacio y las finanzas en SQLite. Estas funciones amplían la instalación de Windows. La demo del navegador usa datos de ejemplo y respuestas simuladas.

| Para probar… | Entorno recomendado | Qué esperar |
| --- | --- | --- |
| Interfaz y permisos simulados | [Demo web](../README.md#probar-la-demo) | Sin cuentas ni claves. La restauración se simula. Finanzas usa el motor real con datos temporales. |
| Primer uso, guardado y reapertura | [Pulso Pruebas sin ejemplos](VERIFICACION.md#windows) | SQLite y WebView2 reales con perfiles descartables. El proceso de compilación omite el cliente de Google. |
| Una conexión externa | Escritorio con un perfil separado y una cuenta de prueba | El consentimiento y las acciones son reales. Revisá los alcances y desconectá la cuenta al terminar. |

## Primera configuración

Entrá en [Ajustes → Integraciones](publicacion/CIERRE-2.3.md). Podés trabajar con todas las opciones apagadas. El resumen consulta estados locales y cantidades. Para ver qué datos usa cada función, elegí **Qué se comparte y cuándo**. Con **Esc** volvés a la fila de origen.

## Cuenta y asistente

En **Asistente Pulso** podés activar el chat en este equipo. Abrí **Ajustes → Cuenta** para iniciar sesión. Si falta autorizar el plan, Pulso te lo indica. Desactivar el chat conserva la sesión y los permisos. Para cerrar la sesión usá **Administrar cuenta → Desconectar**. El cliente de escritorio gestiona la autorización y el servicio del asistente recibe el contenido de las consultas. La conversación local y las autorizaciones de carpetas se separan por titular.

- `Alt + P` abre la consulta en la sección actual. La etiqueta del editor permite quitar el contexto de esa sección.
- `Ctrl + Alt + P` es el atajo global predeterminado de la ventana compacta. Se puede cambiar desde Ajustes.
- Para agregar una carpeta en **Ajustes → Carpetas**, iniciá sesión y confirmá el consentimiento. Los permisos locales anteriores pueden revisarse y revocarse sin cuenta. Revocar mantiene los archivos en su ubicación. Al responder sobre un archivo se pueden compartir fragmentos con el modelo. Revisá las carpetas autorizadas y los adjuntos antes de enviar una consulta.

Los módulos de [autorización](../src-tauri/src/pulso_cloud/auth.rs), [archivos](../src-tauri/src/pulso_files) y [operaciones](../src-tauri/src/pulso_tools) separan el acceso a los datos de la ejecución de acciones.

## Gmail, Calendar y Drive

La integración usa credenciales OAuth de escritorio de quien realiza la compilación. Los datos de autorización del usuario se obtienen después, al conectar una cuenta. La app se puede compilar sin configurar estos servicios.

1. Prepará un proyecto de Google Cloud y configurá la pantalla de consentimiento y los usuarios de prueba. Habilitá las API de Gmail, Calendar y Drive junto con sus [servicios MCP](https://developers.google.com/workspace/guides/configure-mcp-servers).
2. Creá un cliente de tipo **Aplicación de escritorio** para el agente. Descargá su archivo JSON sin modificar el objeto `installed`.
3. Guardá el archivo en `.local/google-desktop.json` o indicá la ruta completa en `PULSO_GOOGLE_DESKTOP_FILE` antes de compilar.
4. Compilá la aplicación y abrí **Ajustes → Integraciones → Servicios de Google**. Autorizá por separado los servicios que vayas a usar.

| Servicio | Alcances solicitados |
| --- | --- |
| Identidad de cada conexión | `openid` y `userinfo.email` |
| Gmail en lectura | `gmail.readonly` |
| Gmail al ampliar el permiso | `gmail.readonly` y `gmail.compose` |
| Calendar | `calendar.calendarlist.readonly`, `calendar.events.readonly` |
| Drive | `drive.readonly` |

El [cliente OAuth](../src-tauri/src/pulso_integrations/oauth.rs) agrega el prefijo `https://www.googleapis.com/auth/` a cada alcance excepto `openid`. Gmail empieza en lectura. El permiso ampliado permite preparar borradores y enviar mensajes. Cada acción requiere aprobación.

La configuración se lee en [build.rs](../src-tauri/build.rs). El archivo local está excluido de Git, pero **los datos del cliente se incorporan al ejecutable**. Para distribuir una compilación, usá un cliente preparado para esa distribución o compilá sin el archivo ni la variable de entorno.

Pausar conserva la selección. Desconectar quita el acceso y la selección en Pulso. Para revisar los permisos externos, usá tu cuenta de Google. Si esta compilación carece del cliente para conectar servicios nuevos, siguen disponibles la revisión y la retirada de permisos anteriores.

## Dictado

En instalaciones nuevas el dictado empieza apagado. Revisá el tamaño antes de descargar. Una vez instalado el modelo, elegí si querés activarlo. El dictado se ejecuta en el equipo. Requiere el modelo Parakeet TDT 0.6B v3 y una versión compatible de `transcribe.dll` con sus bibliotecas de cómputo. Estos archivos se omiten del repositorio.

- En desarrollo, la compilación de depuración también puede leer las DLL compatibles de `src-tauri/transcribe-libs/`. El instalador base excluye esta carpeta. Para usar un motor que ya tenés, indicá la carpeta de las bibliotecas mediante `WEEKORA_TRANSCRIBE_LIBS_DIR` antes de abrir Pulso.
- El [adaptador nativo](../src-tauri/src/voice/ffi.rs) especifica los símbolos y tamaños de estructura esperados.
- En **Ajustes → Voz y sonidos** se configura el dictado y se gestiona el modelo. La instalación principal lo guarda en la subcarpeta `models` de su perfil. El atajo predeterminado es `Ctrl + Espacio` en Pulso y `Ctrl + Alt + Espacio` en Pulso Pruebas.

## Agentes locales

La opción de este equipo habilita lecturas de los registros de Codex y Antigravity. El [monitor](../src-tauri/src/agents/mod.rs) consulta bases de sesiones y partes de registros de actividad para obtener títulos, proyectos, estados y uso. Para las cuotas de Antigravity puede ejecutar [`agy /usage`](../src-tauri/src/agents/antigravity_quota.rs). La ausencia de una cuota no indica que esté agotada. Al desactivar el monitor se detienen los sondeos y los avisos.

## Perfiles y copias

| Entorno | Ubicación |
| --- | --- |
| Pulso instalado | `%LOCALAPPDATA%\ar.deltanube.personalworkspace` |
| Desarrollo de escritorio | Subcarpeta `development` del perfil correspondiente |
| Pulso Pruebas | `%LOCALAPPDATA%\ar.deltanube.pulso.pruebas` |
| Demo web | Almacenamiento del navegador y bases de prueba en `%TEMP%\weekora-finance-preview` |

La [elección del perfil](../src-tauri/src/voice/settings.rs) depende de la compilación. Pulso Pruebas acepta `PULSO_DEMO_DATA_DIR`. La edición principal usa `WEEKORA_DATA_DIR`. La variable de la edición principal no aísla Pulso Pruebas. Usá una carpeta nueva para cada ensayo y conservá la misma al probar la reapertura.

La variante con ejemplos puede reutilizar el modelo de voz de la instalación principal. Para aislarlo usá la variante sin ejemplos o definí `WEEKORA_MODELS_DIR` con una carpeta descartable en la sesión de prueba. Los [recorridos nativos](VERIFICACION.md#windows) también separan los datos del navegador mediante `WEBVIEW2_USER_DATA_FOLDER`.

Los respaldos del espacio y el historial del asistente se administran por separado. No incluyas archivos de perfil, credenciales, registros de sesiones o planillas reales al enviar cambios o reportar problemas.
