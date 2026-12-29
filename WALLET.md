# Billeteras digitales

La integración de Google Wallet genera para cada tarjeta activa un enlace firmado que contiene el mismo QR `CLUB:<número>` usado por el lector del negocio. El pase requiere una sesión de Club, corresponde al negocio seleccionado y usa una identificación estable por tarjeta. El pase solo incluye datos para identificar el comercio y al cliente; no muestra puntos ni los actualiza automáticamente.

## Configuración de Google Wallet

1. Crear una cuenta de emisor en [Google Wallet Business Console](https://pay.google.com/business/console/) y seguir la [guía oficial](https://developers.google.com/wallet/retail/loyalty-cards/getting-started/onboarding-guide).
2. Crear una clase de fidelización aprobada para Club, habilitar Google Wallet API en el proyecto y autorizar la cuenta de servicio del proyecto como usuario del emisor. Para cada comercio el pase muestra su nombre en el detalle. El diseño de marca principal es el de la clase configurada.
3. Crear las credenciales de firma de la cuenta de servicio por el mecanismo de Google y configurar, solo en las variables de entorno secretas del servidor:
   - `GOOGLE_WALLET_ISSUER_ID`: identificador numérico del emisor.
   - `GOOGLE_WALLET_CLASS_ID`: identificador completo de la clase de fidelización, por ejemplo `123456789.club`.
   - `GOOGLE_WALLET_SERVICE_EMAIL`: correo de la cuenta de servicio autorizada.
   - `GOOGLE_WALLET_PRIVATE_KEY`: clave privada PEM, incluidos encabezados; se aceptan saltos de línea reales o `\\n`.
4. Configurar `CLUB_ORIGIN` con la URL HTTPS del sitio en producción y desplegar. Agregarla a los orígenes autorizados en el emisor de Google si corresponde. Sin estas variables el botón se oculta y la aplicación sigue funcionando.
5. En modo de demostración, probar con las cuentas de Google autorizadas como testers; solicitar acceso de publicación antes de distribuir a clientes. La emisión real debe verificarse con una cuenta y dispositivo admitidos.

Nunca subir archivos JSON de credenciales, claves privadas o certificados a GitHub ni incluirlos en ZIPs. El enlace firmado contiene información de la tarjeta y no debe registrarse en logs ni compartirse. El QR usa el número de tarjeta existente y puede copiarse; los comercios deben verificar al cliente antes de registrar operaciones.

## Apple Wallet y otras billeteras

Aún no está implementada la emisión de pases de Apple ni se garantiza compatibilidad con otras billeteras. Apple exige un Pass Type ID y un certificado de firma de una cuenta Apple Developer. Algunas billeteras de terceros admiten `.pkpass`, pero su comportamiento debe comprobarse por proveedor. La instalación de la biblioteca de pases de Apple fue rechazada por el registro npm configurado en este entorno; hay que resolver ese acceso antes de completar y probar la integración.
