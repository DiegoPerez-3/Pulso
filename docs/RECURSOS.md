# Recursos y dependencias de Pulso

La [licencia MIT](../LICENSE) corresponde al código propio. Este inventario distingue lo que se versiona de lo que una compilación puede incorporar desde otra carpeta.

## Interfaz y recursos

| Componente | Origen | Qué revisar al distribuir |
| --- | --- | --- |
| Marca de Pulso, íconos de la aplicación, [imagen del asistente](../src/pulse/pulse-front.webp) y [doce sonidos](../public/sounds) | Generados en ChatGPT a pedido del autor para Pulso, según su declaración. | Se incluyen con la aplicación. Conservar el [aviso de procedencia](../src-tauri/notices/Recursos.txt). La licencia del código no concede derechos sobre la marca. |
| [Inter](https://rsms.me/inter/) | Paquete `@fontsource-variable/inter`, SIL Open Font License 1.1. | Conservar el aviso y la licencia del paquete junto con las fuentes distribuidas. |
| [Lucide](https://lucide.dev/license) | Paquete `lucide-react`. El aviso distingue las contribuciones de Lucide y las de Feather. | Mantener ambos avisos al generar el paquete de distribución. |
| [Navegación](../src/icons/SOURCE.md) | Cinco SVG y transiciones CSS propios de Pulso. | Conservar la licencia MIT junto con el código. |
| Gmail, Google Calendar y Google Drive | Pictogramas de correo, calendario y carpeta de Lucide. | Conservar los nombres de los servicios, los avisos de Lucide y Feather y la [captura de la demo](publicacion/demo-integraciones-google.png) actualizada. |

## Avisos del instalador de Windows x64

El [archivo de bloqueo de npm](../package-lock.json) identifica los paquetes y versiones usados por el frontend. En Rust, [Cargo.lock](../src-tauri/Cargo.lock) también incluye plataformas que no se distribuyen en Windows. Para revisar el conjunto de Windows x64 con las dependencias de desarrollo, ejecutá desde la raíz

```powershell
npm.cmd ci
npm.cmd ls --all
cargo metadata --manifest-path src-tauri/Cargo.toml --locked --format-version 1 --filter-platform x86_64-pc-windows-msvc
npm.cmd run notices
```

Contrastá el inventario con los componentes presentes en el instalador y los avisos que los acompañan. Estos comandos incluyen herramientas de desarrollo. Los metadatos de Cargo pueden incluir rutas de tu equipo. Evitá adjuntar el resultado completo a una incidencia.

Los comandos `npm.cmd run installer:pulso` y `npm.cmd run desktop:installer` regeneran los [avisos de dependencias](../scripts/avisos-distribucion.mjs) antes de empaquetar. Usá estos comandos para distribuir. El archivo generado `src-tauri/notices/Dependencias.txt` queda fuera de Git. Reúne las dependencias npm de producción y el árbol de Cargo para Windows, que también incluye herramientas de compilación y pruebas. Cada entrada enlaza a la versión de origen y remite a sus textos. Las fuentes de los componentes MPL 2.0 sin modificar se pueden obtener desde esos enlaces a crates.io.

Cuando actualices dependencias, comprobá las licencias declaradas, los avisos de terceros, los enlaces al código fuente y los [textos complementarios](../scripts/licencias) de las versiones que los requieren. Actualizá también [Inter](../src-tauri/notices/Inter.txt) y [Lucide](../src-tauri/notices/Lucide.txt) si cambian sus paquetes. El generador frena si faltan textos o si las versiones de npm instaladas difieren de las fijadas. La revisión de las condiciones de una dependencia nueva sigue siendo manual.

Antes de publicar, verificá en el [paquete](../src-tauri/tauri.conf.json) la carpeta `licenses` con `Pulso.txt`, `Inter.txt`, `Lucide.txt`, `Recursos.txt` y `Dependencias.txt`. Prepará cada distribución desde un clon limpio sin credenciales locales ni una ruta `PULSO_GOOGLE_DESKTOP_FILE` heredada. Revisá aparte cualquier cliente OAuth que decidas incluir. Descartá para publicación los paquetes de pruebas anteriores.

## Dictado opcional

El [motor de dictado](INTEGRACIONES.md#dictado) y sus DLL quedan fuera de Git y del instalador base. El [proceso de compilación](../src-tauri/build.rs) ya no copia bibliotecas del equipo. Para usarlas localmente, configurá `WEEKORA_TRANSCRIBE_LIBS_DIR` con una versión compatible de procedencia conocida. Para distribuir un motor en el futuro habrá que identificar su versión, origen, licencias y avisos por separado.

El modelo opcional [Parakeet TDT 0.6B v3 en GGUF](https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf) se descarga desde Ajustes. La ficha del modelo indica CC BY 4.0. La [configuración de voz](../src-tauri/src/voice/settings.rs) identifica el archivo usado. El modelo queda fuera del repositorio y de la compilación base.
