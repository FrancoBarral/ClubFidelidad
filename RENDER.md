# Despliegue en Render

Este paquete contiene la aplicación y un Blueprint de Render. **Aún no se ha desplegado en Render y no se ha validado para operar con clientes reales.** Las pruebas automatizadas locales pasan, pero quedan las verificaciones descritas abajo. Las dependencias declaradas ya no son paquetes internos de Mercado Libre.

## Subir a GitHub

1. Descomprimí el paquete en tu otra computadora y creá un repositorio privado en GitHub con el contenido de la carpeta: `render.yaml` y `package.json` deben quedar en la raíz. No subas `node_modules`, bases de datos, respaldos ni archivos con contraseñas.
2. En esa computadora, instalá Node.js 24 y ejecutá `npm ci` y `npm test` dentro de la carpeta. `npm ci` instala automáticamente las dependencias declaradas; no necesitás agregarlas manualmente. En esta máquina el registro configurado rechazó las descargas, por lo que todavía no se pudo comprobar una instalación limpia. Si falla, conservá el error para corregirlo antes de desplegar.
3. En Render, conectá el repositorio y creá un **Blueprint** seleccionándolo. Revisá el costo antes de confirmar: el servicio Starter y el disco persistente son pagos. No cambies a un servicio sin disco: perderías los datos.

## Configuración obligatoria

Render solicitará estas variables al crear el Blueprint:

- `CLUB_OWNER_EMAIL`: correo del dueño inicial de Charcutería Barral. Registrá una cuenta con ese correo y confirmala desde el enlace recibido; así obtendrá acceso al panel del negocio.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`: datos de un proveedor de correo SMTP autenticado con TLS y remitente verificado. Habitualmente se usa puerto 465 con `SMTP_SECURE=true` o puerto 587 con `SMTP_SECURE=false`; seguí las indicaciones del proveedor. Sin SMTP funcional no se pueden confirmar cuentas ni recuperar contraseñas. Cargá la contraseña directamente en Render, nunca en GitHub ni en el chat.

Render proporciona el puerto y la URL HTTPS. El Blueprint configura una base SQLite en `/var/data/club.sqlite`, en el disco persistente. Inicia una base nueva; no copia las cuentas o compras locales. Se admite una sola instancia. Para usar dominio propio, configurá `CLUB_ORIGIN` con el origen HTTPS exacto, sin barra final.

## Comprobaciones antes de utilizar datos reales

- Abrí `/health` y comprobá que el servicio arranca y que el disco se detecta. La comprobación del montaje fue probada localmente, pero no en Render. Reiniciá el servicio y verificá que los datos persisten.
- Registrá y confirmá el dueño, ingresá al panel y creá una cuenta cliente. Probá adhesión, tarjeta, compra por número y QR, beneficios, canje, salida y recuperación de contraseña. Comprobá la entrega real de los correos.
- El límite de intentos se basa en la dirección de conexión. Detrás del proxy de Render varios usuarios podrían compartir el mismo límite de 10 intentos por 15 minutos. Debe verificarse y corregirse con la configuración de proxy real antes de usar el servicio con clientes; no confiar en cabeceras enviadas por el usuario sin validar.
- Configurá y probá copias externas protegidas. Desde la Shell del servicio en ejecución, `npm run backup -- /var/data/copia-nueva.sqlite` crea una copia consistente, pero esa copia sigue en el mismo disco y no protege por sí sola ante su pérdida. Hay que transferirla a otro almacenamiento y ensayar la restauración.
- Las campañas son borradores, no envían mensajes; Google y Apple no están implementados. El QR identifica la tarjeta y no verifica la identidad de quien lo presenta. Revisá los textos legales y el tratamiento de datos antes de comercializar.

Cambiar `CLUB_OWNER_EMAIL` no revoca automáticamente el acceso del dueño anterior. El acceso a comercios adicionales requiere administración explícita; no se crean automáticamente para otros negocios.

Referencias: [Render Blueprint](https://render.com/docs/blueprint-spec), [discos persistentes](https://render.com/docs/disks), [variables de entorno](https://render.com/docs/environment-variables).
