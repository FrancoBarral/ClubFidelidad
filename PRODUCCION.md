# Instalación de la primera versión en un servidor

Esta versión está preparada para una única instancia de Node.js en Linux, detrás de Nginx con HTTPS y con SQLite en un disco persistente. No admite varias instancias compartiendo el archivo ni alta disponibilidad. El comercio piloto inicial es Charcutería Barral; Café del Barrio solo se crea en modo local. Las campañas se envían a clientes adheridos con consentimiento vigente: correo mediante SMTP y WhatsApp mediante Meta Cloud API con una plantilla aprobada. El panel incluye historial de compras por cliente y un resumen de compras por día; no es un sistema de caja.

La configuración, el correo y los flujos se probaron localmente, incluido SMTP cifrado de prueba. **No se probó aún la instalación en un servidor Linux real ni con tu proveedor SMTP, porque todavía no existen esos servicios.** Antes de operar con clientes reales hay que hacer la prueba final indicada abajo, configurar copia externa y revisar los textos y obligaciones aplicables con los datos del responsable.

## Antes de instalar

- Un servidor Linux con disco persistente y una sola instancia; dominio apuntando al servidor; puertos 80 y 443 accesibles, y SSH restringido.
- Node.js 22.16 o posterior, Nginx y Certbot con plugin webroot. Los ejemplos usan `/usr/bin/node`; ajustar las unidades si está en otra ruta. Configurar la zona horaria del servidor y sincronización horaria.
- SMTP autenticado con TLS: host, puerto, usuario, contraseña y dirección remitente verificada. El puerto 465 suele usar `SMTP_SECURE=true`; para STARTTLS, normalmente 587 y `SMTP_SECURE=false`. En ambos casos la conexión exige TLS.
- Acceso a un registro npm que proporcione las dependencias declaradas. La instalación limpia todavía no se pudo verificar en esta computadora; consultar `RENDER.md`.
- No reutilizar la base de pruebas como base comercial sin una migración y consentimiento adecuados. Las cuentas locales previas no figuran con correo verificado.

## Instalación

Estos comandos son una guía para una distribución Linux con systemd, Nginx y Certbot ya instalados. Revisar los cambios de infraestructura antes de ejecutarlos. Sustituir el dominio y datos de ejemplo por los reales.

1. Crear un usuario de sistema `club`, los directorios `/opt/club/app`, `/etc/club`, `/var/lib/club` y `/var/lib/club/backups`. Dar acceso al código al usuario `club`, propiedad de `/var/lib/club` y sus respaldos a `club:club` y permisos 0700. El archivo `/etc/club/club.env` debe ser propiedad de root y accesible solo a root (0600); systemd lo lee y entrega las variables al proceso. No guardarlo en el repositorio.
2. Copiar el proyecto a `/opt/club/app` sin la carpeta `data`, archivos de entorno, backups ni `node_modules`. Desde allí ejecutar `npm ci --omit=dev` con acceso al registro configurado. Verificar `node --version` y `npm test` antes del lanzamiento, instalando también dependencias necesarias para pruebas si aplica. El servicio necesita el paquete `openssl` para la prueba de correo y puerto local disponible durante las pruebas.
3. Copiar `deploy/club.env.example` a `/etc/club/club.env` y completar `CLUB_ORIGIN` con el origen HTTPS exacto sin barra final, la ruta absoluta en disco persistente y los datos SMTP. No usar valores de ejemplo ni compartir la contraseña. El proceso escucha en `127.0.0.1:3000`, por lo que el puerto de aplicación no debe exponerse públicamente.
4. Copiar `deploy/club.service`, `deploy/club-backup.service` y `deploy/club-backup.timer` a `/etc/systemd/system/`; ajustar rutas de Node y aplicación cuando corresponda. Ejecutar `systemctl daemon-reload`, `systemctl enable --now club.service` y comprobar `systemctl status club.service` y `curl http://127.0.0.1:3000/health` desde el servidor.
5. Obtener el certificado: crear `/var/www/letsencrypt`, activar primero `deploy/nginx-inicial.conf.example` con el dominio real, validar con `nginx -t` y recargar Nginx. Emitir el certificado mediante `certbot certonly --webroot -w /var/www/letsencrypt -d TU_DOMINIO`. Después reemplazar la configuración inicial con `deploy/nginx.conf.example`, sustituir dominio y rutas del certificado, validar y recargar. Verificar que la renovación automática de Certbot esté activada y probar `certbot renew --dry-run`.
6. Nginx debe ser el único proxy de entrada y sobrescribir `X-Real-IP` con `$remote_addr`, como muestra la plantilla. Si se incorpora un CDN u otro proxy, hay que ajustar y verificar la IP confiable antes de usar los límites por dirección. No abrir el puerto 3000 a Internet.
7. Activar el respaldo diario con `systemctl enable --now club-backup.timer`; verificar `systemctl list-timers club-backup.timer` y ejecutar `systemctl start club-backup.service` para probar. Se generan copias locales sin sobrescritura en `/var/lib/club/backups`. Configurar por separado una copia cifrada fuera del servidor, retención y alertas de fallos y de espacio; el temporizador no hace eso ni elimina copias antiguas.
8. Registrar y confirmar la cuenta de quien administrará el comercio. Desde el servidor, con las variables del archivo de entorno disponibles, ejecutar el comando `npm run negocio -- correo@ejemplo.com charcuteria-barral` con permisos de acceso a la base. Para otro comercio: `npm run crear-comercio -- "Nombre" identificador`, registrar y confirmar su cuenta y luego asignarla con `npm run negocio -- correo@ejemplo.com identificador`. Estos comandos requieren acceso administrativo al servidor y no deben quedar expuestos a clientes.

## Verificación antes de abrir al público

- Abrir el dominio por HTTPS en computadora y celular; crear una cuenta de prueba, confirmar correo y comprobar el inicio de sesión. Pedir recuperación de contraseña y comprobar que el correo llega, el enlace no se reutiliza y la sesión anterior deja de funcionar. Comprobar tanto mensajes recibidos como fallos del proveedor.
- Habilitar una cuenta del comercio y adherir un cliente. Registrar una compra por número, probar el QR si el navegador soporta `BarcodeDetector`, comprobar el beneficio y canjearlo. Revisar que otro comercio no pueda operar esa tarjeta.
- Ensayar la restauración sin sobrescribir la base activa: detener la aplicación de prueba, copiar el respaldo a una ruta nueva, iniciarla apuntando `CLUB_DATABASE_PATH` a esa copia y comprobar cuentas, tarjetas y movimientos. Restaurar la configuración original después. Verificar también la copia externa.
- Verificar monitoreo de disponibilidad, fallos de correo, espacio de disco y respaldos; establecer quién atiende incidentes. Mantener actualizado Node, Nginx, dependencias y sistema operativo.
- Completar y revisar con asesoramiento apropiado los términos de uso, política de privacidad, datos del responsable y tratamiento de datos para Argentina. Las preferencias de marketing se aplican por canal; el envío vuelve a comprobar el consentimiento y la adhesión al comercio justo antes de entregar cada mensaje.

## Operación y límites

La sesión dura 24 horas. En producción la cookie es `Secure`, `HttpOnly` y `SameSite=Strict`; el origen debe coincidir exactamente con `CLUB_ORIGIN`. Los enlaces de cuenta vencen en una hora, son de un uso, y el cambio de clave revoca sesiones. El límite de intentos se almacena en SQLite y es por IP; en una red compartida varios clientes comparten el cupo. El QR contiene un número de tarjeta estático: identifica la tarjeta, no confirma por sí solo la identidad del cliente ni autoriza compras; el comercio debe controlar la operación.

La copia local se puede crear manualmente con `npm run backup -- /ruta/nueva-copia.sqlite`. La operación usa la API de backup de SQLite, comprueba integridad y no sobrescribe un archivo existente. La copia contiene datos personales. Solo una restauración ensayada y una copia externa protegida permiten evaluar la recuperación ante pérdida del servidor.
