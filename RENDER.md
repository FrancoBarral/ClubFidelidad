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
- Las campañas por correo usan el SMTP del servicio; WhatsApp requiere su configuración adicional descrita abajo. Google y Apple no están implementados. El QR identifica la tarjeta y no verifica la identidad de quien lo presenta. Revisá los textos legales y el tratamiento de datos antes de comercializar.

Cambiar `CLUB_OWNER_EMAIL` no revoca automáticamente el acceso del dueño anterior. El acceso a comercios adicionales requiere administración explícita; no se crean automáticamente para otros negocios.

Referencias: [Render Blueprint](https://render.com/docs/blueprint-spec), [discos persistentes](https://render.com/docs/disks), [variables de entorno](https://render.com/docs/environment-variables).

## Campañas y reportes

El panel permite enviar campañas por correo con el SMTP configurado. La audiencia se limita a clientes adheridos al comercio que dieron permiso para ese canal; se verifica otra vez el consentimiento al procesar cada envío. El envío queda en cola y el historial muestra enviados, pendientes, fallidos y omitidos. El límite es 500 destinatarios por campaña. Usá un proveedor SMTP que permita envíos comerciales y respete sus límites; Gmail personal puede limitar o bloquear campañas.

Para WhatsApp se requiere una cuenta de **WhatsApp Business Platform / Meta Cloud API** con un número y una plantilla de marketing aprobada. Cargá `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` y `WHATSAPP_LANGUAGE` en Environment del servicio Render; el token se guarda allí como secreto. La aplicación envía solamente a clientes adheridos con teléfono válido y consentimiento WhatsApp activo. La pantalla solicita el nombre aprobado y sus valores variables en el orden definido por la plantilla. Una cuenta de WhatsApp personal por sí sola no permite envíos automáticos.

El detalle de compras por cliente y el resumen de ventas por día consultan únicamente compras registradas mediante la tarjeta de fidelidad; no reemplazan ni pretenden ser un sistema de caja o facturación.

## Google Maps (opcional)

Para habilitar el mapa, configurá `GOOGLE_MAPS_BROWSER_KEY` en Environment del Web Service. Es una clave de navegador: se envía al cliente y no puede considerarse secreta. En Google Cloud activá Maps JavaScript API, vinculá una cuenta de facturación y restringí la clave a esa API y a los orígenes web autorizados (la URL de Render y, si corresponde, el dominio propio y localhost). Revisá las cuotas y precios de Google Maps. Sin clave, las búsquedas y tarjetas funcionan y el mapa informa que aún no está configurado. No guardes claves de servidor en esta variable.
