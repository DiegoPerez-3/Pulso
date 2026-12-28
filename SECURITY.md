# Informar un problema de seguridad

Usá un canal privado si encontraste una forma de leer datos de otro perfil, acceder a una carpeta sin permiso, exponer credenciales o ejecutar una acción sin autorización. Si una falla provoca pérdida de datos o no sabés si el caso es sensible, empezá también por esta vía.

## Cómo avisar

El canal elegido para Pulso es el [formulario privado de GitHub](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately). Permite que vos y el equipo responsable revisen el problema antes de compartir detalles públicamente. Su disponibilidad depende de la configuración del repositorio.

1. En el repositorio de Pulso, abrí **Security and quality → Report a vulnerability**. Comprobá que estés en el formulario de reporte privado antes de escribir detalles.
2. Si la opción no está disponible, pedí contacto al responsable. En una incidencia pública escribí únicamente «Necesito un canal privado para un reporte de seguridad». Esperá una vía privada antes de enviar más información.
3. En el informe privado indicá la versión o el commit, el sistema operativo, la variante de Pulso, los permisos necesarios, el comportamiento esperado y observado y el impacto. Incluí pasos mínimos con datos ficticios en un entorno propio o autorizado.

Si ya ocurrió una pérdida de datos, evitá seguir modificando el perfil afectado para demostrar el problema. Para reproducirlo prepará un ejemplo separado. Evitá publicar detalles del informe en incidencias, propuestas de cambios o comentarios.

Conservá bajo tu control las bases SQLite, copias, conversaciones, archivos de configuración, claves, tokens, enlaces privados y registros sin depurar. Para un error de uso común consultá la [guía de contribución](CONTRIBUTING.md).
