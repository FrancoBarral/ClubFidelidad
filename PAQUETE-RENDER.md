# Paquete actual para Render

Este paquete incluye la versión local más reciente de Club, pruebas automatizadas, Dockerfile y Blueprint de Render. Al extraerlo, `render.yaml` y `package.json` deben quedar en la raíz del repositorio conectado a Render.

## Qué incluye esta versión

- Búsqueda de clientes adheridos por nombre en el panel de compras.
- Panel de métricas para el comercio: clientes activos, recurrentes, primeras compras, sin visita reciente, compras, ticket promedio y actividad semanal. Incluye datos ficticios solo de visualización, que no se guardan en la base.
- Beneficios por sellos, puntos, primera compra, calendario y cumpleaños, con fechas, días permitidos, límites y topes de descuento.
- Edición, pausa, activación y eliminación lógica de beneficios. Los movimientos y premios emitidos se conservan.
- Estado de mapa con mensajes claros cuando falta el permiso o la configuración de Maps.
- Campañas de correo y WhatsApp, historial, perfiles, compras, ventas, QR y Google Wallet sujeto a configuración.

## Despliegue

1. Extraé todo el contenido en la raíz del repositorio de GitHub. Comprobá que `render.yaml` aparezca al nivel principal.
2. En Render elegí **New → Blueprint** y conectá ese repositorio.
3. Render instalará dependencias con `npm ci` y ejecutará `npm start`. El Blueprint configura un servicio Starter con un disco persistente de 1 GB; revisá el costo antes de crearlo.
4. Completá las variables que Render solicite: correo del dueño y parámetros SMTP. Usá un proveedor SMTP autenticado con TLS; una cuenta Gmail personal puede limitar campañas.
5. Después de crear el servicio, agregá `GOOGLE_MAPS_BROWSER_KEY` en Environment si querés habilitar mapa y búsqueda geográfica. Es una clave de navegador: restringila en Google Cloud a Maps JavaScript API y a los dominios exactos de Render, dominio propio y localhost que uses. La clave no está incluida en este ZIP.
6. Registrá al dueño con el mismo correo configurado en `CLUB_OWNER_EMAIL` y confirmá el correo. La app inicia una base vacía en `/var/data/club.sqlite`; los usuarios y compras locales no se copian.
7. Abrí la URL HTTPS de Render, verificá alta e inicio de sesión, adhesión, compra, beneficios, mapas (si configuraste Maps) y entrega de correo. Revisá [RENDER.md](RENDER.md) antes de usar datos de clientes reales.

## Contenido omitido deliberadamente

El ZIP no contiene `node_modules`, bases SQLite locales, WAL/SHM, respaldos, archivos `.env`, tokens ni claves privadas. Las dependencias se instalan automáticamente desde `package-lock.json` al desplegar.

El servicio usa SQLite en disco persistente y una sola instancia. Configurá copias externas cifradas y probá restauración; el disco por sí solo no es un respaldo. La base local no forma parte del despliegue.

## Comprobación local

En la carpeta extraída, con Node.js 24:

```sh
npm ci
npm test
npm start
```

La suite incluida valida **30 pruebas**. Este resultado no reemplaza la prueba del despliegue con tus propias variables, dominio y proveedor SMTP.
