# Club — versión actual

Para publicar esta versión en Render, seguí primero [PAQUETE-RENDER.md](PAQUETE-RENDER.md) y después consultá [RENDER.md](RENDER.md) para configuración y comprobaciones operativas. Esas guías reflejan el estado actual del proyecto.

Para ejecutar localmente desde esta carpeta:

```sh
npm ci
npm test
npm start
```

Abrí http://127.0.0.1:3000. La primera cuenta queda como cliente; en modo local se habilita el panel del comercio con:

```sh
npm run negocio -- correo-de-la-cuenta@ejemplo.com
```

Reiniciá sesión después de asignar el rol. `npm test` ejecuta la suite automatizada. Para el despliegue, Render instala dependencias desde `package-lock.json`; no incluyas `node_modules`, bases locales, archivos `.env`, respaldos ni credenciales.

## Funciones principales

- Una cuenta puede adherirse a comercios; cada comercio mantiene su propia tarjeta.
- El cliente muestra QR, beneficios activos, progreso y compras.
- El negocio busca clientes adheridos por nombre, número o QR; registra compras y consulta clientes, historial y ventas.
- El resumen del negocio incluye clientes activos, recurrentes, primeras compras, inactivos recientes, ticket promedio y gráfico semanal. «Ver datos de ejemplo» usa valores ficticios solo en pantalla.
- Se pueden crear beneficios de puntos, sellos, primera compra, días/fechas y cumpleaños, con límites, fechas habilitadas y tope porcentual. Se pueden editar, pausar, activar o eliminar; los premios emitidos y el historial se preservan.
- El mapa requiere `GOOGLE_MAPS_BROWSER_KEY`, Maps JavaScript API activa, facturación y restricciones de origen correctas en Google Cloud.
- Correo necesita SMTP. WhatsApp necesita Meta Cloud API y una plantilla aprobada. Google Wallet necesita credenciales de emisor; Apple Wallet aún no está implementada.

La persistencia actual usa SQLite en un disco. En Render se usa una sola instancia. Antes de operar con clientes reales, configurá copias cifradas fuera del servidor y verificá la restauración. El contenido local no se copia al servicio de Render.
