# Estado de la versión actual

La aplicación incluye registro e inicio de sesión, perfiles, tarjetas por comercio, QR y búsqueda por número o nombre de cliente adherido, compras, puntos, sellos, promociones por calendario y cumpleaños, límites y topes, edición/pausa/eliminación de beneficios, historial, ventas diarias, métricas comerciales, campañas y configuración de marca.

El panel de métricas calcula actividad sobre compras ingresadas en Club, no sobre toda la caja del comercio. La vista de ejemplo usa valores ficticios en memoria y no modifica datos.

La búsqueda por nombre y el listado de clientes se limitan a tarjetas activas del comercio seleccionado; el servidor verifica nuevamente la pertenencia al registrar operaciones.

Google Maps requiere configurar `GOOGLE_MAPS_BROWSER_KEY` y autorizar cada origen en Google Cloud. Google Wallet requiere las credenciales descritas en `WALLET.md`; Apple Wallet aún no está implementada. Campañas necesitan proveedor configurado: SMTP para correo y Meta Cloud API/plantilla aprobada para WhatsApp.

La suite local tiene 30 pruebas automatizadas. Render no está validado con la configuración real de cuenta, dominio y correo del operador. El servicio usa una sola instancia con SQLite en disco persistente. Hace falta configurar respaldos cifrados externos y ensayar la restauración antes de operar con clientes.

Para publicar, seguir `PAQUETE-RENDER.md` y `RENDER.md`. No subir bases locales, respaldos, `node_modules` ni secretos.
