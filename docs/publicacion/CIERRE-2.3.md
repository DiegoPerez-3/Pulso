# 2.3 · Configuración inicial de las integraciones

**27 de diciembre de 2026 · [Plan de publicación](../HOJA-DE-RUTA.md#etapa-2)**

Pulso conserva la bienvenida de cuatro pasos. Podés guardar la primera tarea sin conectarte a ningún servicio y decidir más adelante si querés usar el asistente, Google, carpetas, voz o agentes. Las cinco opciones se reúnen en **Ajustes → Integraciones**. Cuenta, Carpetas y Voz y sonidos conservan sus accesos directos.

![Integraciones en un perfil de ejemplo sin permisos](demo-integraciones-inicio.png)

[Asistente desactivado](demo-integraciones-asistente.png) · [Servicios de Google](demo-integraciones-google.png) · [Revisión de descarga](demo-integraciones-descarga.png) · [Ventana de 390 px](demo-integraciones-390.png)

## Qué puede decidir cada persona

| Función | Primera decisión | Cómo volver atrás |
| --- | --- | --- |
| Asistente Pulso | Activar el chat en este equipo. Iniciar sesión es otra acción. Hay un paso adicional si la cuenta necesita autorizar el plan. | Cancelar la autorización en curso, desactivar el asistente conservando la sesión o cerrar la sesión en Cuenta. Si la revocación remota queda sin confirmar, revisar ChatGPT. |
| Servicios de Google | Verificar si la compilación permite conectar. Gmail empieza en lectura. Para habilitar borradores y envíos hay que ampliar el permiso y aprobar cada acción en el chat. En Calendar y Drive hay que elegir qué consultar. | Pausar conserva la selección. Desconectar quita el permiso local y la selección. Revisar los permisos externos en Google. Sin cliente de escritorio se pueden revisar y retirar permisos locales previos. |
| Carpetas locales | Confirmar el titular y el uso de fragmentos con ChatGPT antes de abrir el selector. Cada escritura se revisa por separado. | Cancelar el selector restablece el consentimiento. Revocar requiere confirmación y conserva los archivos. Los permisos locales anteriores siguen disponibles para revisión y revocación sin iniciar sesión. |
| Dictado por voz | Comprobar el motor y revisar el tamaño del modelo antes de descargarlo. Con el modelo disponible, activar el dictado y probarlo son acciones voluntarias. | Cancelar la descarga, cambiar el atajo o desactivar el dictado. Los sonidos de Pulso se configuran por separado. |
| Agentes locales | Activar la lectura de actividad y límites de Codex y Antigravity en este equipo. La configuración explica qué registros usa y la consulta de cuotas. | Reintentar si falta una fuente o falló la lectura. Desactivar detiene las consultas periódicas y los avisos. |

## Decisiones de implementación

- **Navegación.** [SettingsHost](../../src/SettingsHost.tsx) mantiene un diálogo por ventana. [PulsoSettings](../../src/PulsoSettings.tsx) conserva la sección interna `connections`, acepta destinos de detalle y recuerda cada nivel con su fila y desplazamiento. Esc vuelve al nivel anterior y cierra desde la raíz. WebView2 puede emitir un evento de cierre que no admite cancelación después de varios regresos. El diálogo atiende la tecla antes del cierre nativo cuando hay un detalle o una operación bloqueada.
- **Movimiento.** El [índice](../../src/IntegrationHub.tsx) usa los íconos con borde y sombra de la bienvenida y filas rectas con 16 px de margen lateral. En la [versión actual](../RECURSOS.md), correo, calendario y carpeta identifican los servicios de Google. El estado baja a una segunda línea cuando hace falta. La transición de sección dura 150 ms, el detalle 180 ms y la vuelta 160 ms. Se respeta el movimiento reducido. La restauración de foco es inmediata.
- **Perfil.** El asistente y el monitor reutilizan las preferencias del equipo y el control de revisión del perfil. Un borrador pendiente en Personalización impide que otra acción lo sobrescriba. Cambiar de cuenta limpia los controles vinculados al titular. Conectar una cuenta no envía el borrador.
- **Lecturas.** [El comando nativo](../../src-tauri/src/pulso/mod.rs) devuelve indicadores y cantidades al índice. Los recuentos de carpetas y permisos usan SQLite en modo de lectura y no crean conectores. El resumen excluye correos, rutas, contenido de archivos, historial, memorias y credenciales. Los detalles piden el estado de Ajustes sin cargar el historial. Memoria pide sus datos al abrirla. No se agregaron tablas ni migraciones.
- **Permisos.** Cada autorización se identifica por [intento](../../src/useAuthorization.ts) y ventana de origen. Cancelar un intento anterior no interrumpe una consulta ni otra autorización. Google verifica el titular y la versión del permiso al cambiarlo. Una renovación rechazada con `invalid_grant` se distingue de un fallo de red al buscar recursos. El selector de carpetas comprueba el titular otra vez al finalizar.
- **Voz.** [Las preferencias nativas](../../src-tauri/src/voice/settings.rs) dejan el dictado apagado en un perfil nuevo. Un espacio anterior sin archivo conserva su comportamiento previo. Si el archivo es ilegible se informa el error y se evita sobrescribirlo. Un motor ausente impide ofrecer la descarga. El tamaño proviene del motor, unos 705 MiB en esta versión. El índice no abre el micrófono. La prueba de captura es explícita. La combinación predeterminada de Pulso Pruebas sigue siendo Ctrl + Alt + Espacio.
- **Agentes.** [El monitor](../../src/useAgentsMonitor.ts) comparte su lectura con Inicio. La ventana compacta no crea otro ciclo periódico. Una fuente ausente, una lectura fallida y una cuota desconocida se informan por separado. Si falla un proveedor se mantienen sus sesiones previas como pendientes de verificación. Al apagar el monitor se descartan las respuestas tardías.

## Verificación reproducible

Con `npm.cmd run dev:pulso`, abrir cada caso en un contexto temporal distinto. Las preferencias del perfil sobreviven a la recarga. Las autorizaciones web simuladas duran en la pestaña mientras la página permanece abierta.

- [Primer uso](http://127.0.0.1:5174/?perfil-nuevo&integraciones=nuevas) permite cancelar un inicio de sesión, probar el paso de plan y revisar la descarga ficticia.
- [Sin componentes](http://127.0.0.1:5174/?perfil-nuevo&integraciones=faltan) muestra Google sin cliente y dictado sin motor.
- [Recuperación](http://127.0.0.1:5174/?perfil-nuevo&integraciones=recuperar) simula la renovación de Drive, un micrófono bloqueado y una combinación ocupada.
- [Sin micrófono](http://127.0.0.1:5174/?perfil-nuevo&integraciones=microfono) permite revisar el mensaje cuando la causa no se conoce.

El [recorrido de integraciones](../../scripts/verificar_configuracion_integraciones.mjs) usa Edge en 5174. Incluye los estados anteriores, consentimiento, reintento con datos parciales, agentes sin fuentes, fallo de un proveedor, conservación de un borrador y regreso con foco en 320, 390, 560, 660, 680, 736 y 1024 px. Las capturas corresponden a la demo con datos ficticios.

En Windows, [primera apertura](../../scripts/verificar_bienvenida_windows.py) compara permisos y preferencias antes y después de recorrer los detalles y volver por teclado. [Ventanas de Pulso](../../scripts/verificar_pulso_windows.py) cubre el modo compacto, la referencia al cambiar de ventana, los atajos, la bandeja y la independencia del dictado. Ambos usan `pulso-pruebas.exe`, WebView y SQLite descartables.

Se comprobaron las compilaciones de interfaz y el ejecutable de prueba sin instalador. En Rust pasaron 160 pruebas, con una ignorada y dos de la biblioteca de voz excluidas. Las pruebas incluyen perfiles nuevos y anteriores, archivo de ajustes ilegible, recuentos sin crear conectores, versiones de permisos obsoletas y cancelación limitada al intento y ventana correctos.

**Límite de la verificación.** La demo evita autorizaciones y envíos externos. Quedan para una sesión de prueba específica el acceso real a ChatGPT y Google, sus revocaciones remotas, el selector de carpetas personales, las descargas y el audio reales y las fuentes personales de agentes. La instalación de uso diario quedó fuera de estas pruebas.

**Siguiente paso.** En 2.4 se revisará el uso completo sin IA, sin cuenta y sin red, con atención a guardar, buscar, editar y reabrir el trabajo.
