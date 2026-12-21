# Informe de pruebas — 21 de diciembre de 2026

## Alcance

Se ejecutó `npm test` sobre el código local: 24 pruebas, 24 aprobadas. Además se usó una base local aislada y se probó en el navegador el registro de una cuenta ficticia, el estado sin tarjetas, descubrir comercios, adherirse a Charcutería Barral, abrir la tarjeta con su número y QR, consultar Mis tarjetas y Mi perfil, y cerrar sesión. Estas pruebas no alteraron la base habitual del proyecto.

## Comportamientos cubiertos por pruebas automatizadas

- Registro, adhesión, sesión, autorización y operaciones por HTTP.
- Foto de perfil, foto y dirección del comercio por HTTP y rechazo de operaciones de un cliente sobre el negocio. No se probó la selección de una fotografía real desde el navegador.
- Compras, repetición de solicitudes, puntos, sellos, beneficios, descuentos y canje; fechas y cumpleaños con horario de Argentina; límite diario de promociones.
- Consulta de ventas y compras por cliente mediante HTTP.
- Generación y lectura de un QR mediante la biblioteca; no equivale a probar cámaras reales de iPhone o Android.
- Enlaces de cuenta, configuración de producción, respaldo SQLite y lógica de envío SMTP/WhatsApp mediante dobles de prueba. No se verificó un proveedor real.

## Limitaciones y tareas anteriores a operar con clientes reales

1. No se probó esta versión en Render, ni la instalación limpia de dependencias, ni la persistencia del disco después de reiniciar. Hay que comprobarlos en el despliegue real.
2. En producción el alta requiere verificación por correo. La entrega real, recuperación de contraseña y campañas de correo dependen de SMTP; no se probaron con una cuenta real.
3. Campañas WhatsApp requieren Meta Cloud API, credenciales y plantilla aprobada; no se envió ningún mensaje real. En modo local el envío de campañas está deshabilitado.
4. No se comprobó el escaneo mediante las cámaras de iPhone y Android en HTTPS con esta versión; sí se probó la lectura programática del QR. El número de tarjeta permite registrar la compra como alternativa.
5. El control de intentos en Render puede agrupar usuarios detrás del mismo proxy; se debe validar con el proxy real y corregir si corresponde, sin confiar en cabeceras manipulables.
6. El QR es un identificador de tarjeta; no demuestra la identidad de quien lo presenta. Una fotografía o copia del código puede servir para identificar la tarjeta.
7. Las promociones temporales elegibles se generan al registrar la compra y consumen el límite diario incluso si no se selecciona el descuento; múltiples promociones elegibles pueden generarse en una compra. Verificar que esa regla coincida con la política comercial antes de usarla.
8. El cálculo automático del descuento solo reconoce descripciones porcentuales compatibles (por ejemplo, «20% de descuento»); otros beneficios requieren gestión manual.
9. Los reportes de ventas reflejan solamente operaciones registradas mediante la aplicación, no todas las ventas ni facturación. Los puntos por compra se registran desde que se incorporó esa función.
10. La configuración admite una instancia con disco persistente. Las copias en el mismo disco no protegen frente a la pérdida del disco; preparar copias externas y ensayar su restauración.
11. Google y Apple no están implementados. La administración de comercios adicionales y los permisos de dueño se realizan mediante las herramientas administrativas, no desde un alta pública de negocios.
12. No se realizaron pruebas completas de carga, accesibilidad, navegador móvil, seguridad integral ni de todos los escenarios posibles. Las pruebas aprobadas no certifican que el producto esté listo para comercialización.

## Archivo a subir

El ZIP generado el 18 de diciembre se creó antes de los últimos cambios de fotos y separación de pantallas. No usarlo como versión actual sin generar una nueva entrega. Las credenciales y la base local no deben subirse a GitHub.
