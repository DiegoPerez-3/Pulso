# Cómo funciona Pulso

Si querés probar un cambio, empezá por la [demo web](../README.md#probar-la-demo). Si querés entender una escritura, seguí el recorrido de una tarea o de un cobro. Ambos llegan a SQLite en escritorio, pero usan controles de concurrencia distintos.

## Puntos de entrada

| Si vas a cambiar… | Empezá en… | Revisá también… |
| --- | --- | --- |
| Primer inicio y herramientas visibles | [Arranque de React](../src/main.tsx), [bienvenida](../src/WelcomeEntry.tsx) y [perfil local](../src/localProfile.ts) | [Preferencias y confirmación de bienvenida](../src-tauri/src/profile.rs) |
| Proyectos, listas y avisos | [Espacio de trabajo](../src/App.tsx), [modelo](../src/model.ts) y [bloques](../src/checklistContent.ts) | [Persistencia de la interfaz](../src/storage.ts) y [validación del documento](../src-tauri/src/workspace.rs) |
| Cuentas, movimientos e informes | [Pantalla de Finanzas](../src/FinancePage.tsx) y [adaptador de datos](../src/financeStorage.ts) | [Motor financiero](../src-tauri/src/finance/mod.rs), [acciones](../src-tauri/src/finance/actions.rs) e [informes](../src-tauri/src/finance/report.rs) |
| Ventanas, atajos y cierre | [Arranque de Tauri](../src-tauri/src/main.rs) y [escritorio](../src-tauri/src/pulso_desktop.rs) | [Ventana compacta](../src/pulsoCompact.tsx) y [acceso flotante](../src/pulsoDot.tsx) |
| Consultas del asistente | [Interfaz del agente](../src/pulsoAgentApi.ts) y [contexto del espacio](../src/usePulsoWorkspaceBridge.ts) | [Conversaciones](../src-tauri/src/pulso), [herramientas](../src-tauri/src/pulso_tools) y [servicios externos](INTEGRACIONES.md) |

## De una edición al disco

1. El editor modifica el documento en memoria. En [storage.ts](../src/storage.ts), `persist` programa el guardado y `flush` serializa las escrituras. Si se edita mientras hay una escritura pendiente, el ciclo vuelve a tomar el estado más reciente.
2. En escritorio, el comando `save_workspace` de [main.rs](../src-tauri/src/main.rs) pasa el documento a [WorkspaceDb](../src-tauri/src/storage.rs). El documento, su revisión y las tablas financieras viven en `workspace.sqlite3`.
3. La revisión permite detectar si otro escritor guardó primero. La generación distingue el espacio abierto de uno restaurado. Ante un conflicto, conservá el error y ofrecé recuperar el estado vigente antes de volver a escribir.
4. La ventana oculta y la salida desde la bandeja tienen recorridos propios de guardado. Para cambiar ese comportamiento, probá también una escritura fallida y la reapertura.

## De un cobro al saldo

La interfaz envía `apply_finance` con la acción y un identificador de operación. El [motor](../src-tauri/src/finance/mod.rs) valida la sesión, actualiza el calendario de vencimientos y consulta `finance_requests` dentro de una transacción. Al recibir otra vez el mismo identificador con la misma acción, evita repetir el movimiento y devuelve el estado vigente. Si cambió el contenido, rechaza la operación.

Los importes se registran en centavos enteros. Al cambiar una regla de reparto, verificá también la moneda, la fecha de vigencia y las operaciones anteriores. El [ejemplo de reintegro](../BRIEF.md#finanzas) distingue una cuenta nueva de una con acuerdos previos.

## Qué cambia en el navegador

La [configuración de Vite](../vite.config.ts) y el [modo de demo](../.env.pulso-demo) permiten recorrer la interfaz sin abrir Tauri. Los documentos usan `localStorage`. El asistente se simula en [PulsoWebDemo](../src/preview/PulsoWebDemo.tsx). Los permisos reales, los atajos globales y la bandeja se verifican en Windows.

Finanzas sí ejecuta el motor de Rust. El [adaptador web](../scripts/finance-preview.ts) recibe las operaciones en `/__weekora/finance`, compila [finance-preview](../src-tauri/examples/finance-preview.rs) y le pasa una base temporal separada por clon y perfil. Al cambiar de clon con el mismo navegador y puerto, el documento web puede persistir aunque cambie la base financiera. Usá una sesión privada nueva con datos ficticios para cada ensayo.

## Restauración y pruebas

El [módulo de copias](../src-tauri/src/backup.rs) inspecciona la copia y comprueba que el archivo que se va a restaurar siga siendo el que se revisó. Tras la restauración se renueva la generación del espacio. Probá una copia anterior, una incompatible y una sesión abierta antes de restaurar. La simulación de la bienvenida web no valida la recuperación de archivos reales.

Para elegir pruebas según el cambio, seguí la [guía de contribución](../CONTRIBUTING.md#elegir-las-pruebas). Consultá [perfiles y copias](INTEGRACIONES.md#perfiles-y-copias) antes de trabajar con la compilación nativa.
