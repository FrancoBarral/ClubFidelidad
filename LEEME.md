# Club Barral — MVP local

## Requisitos e inicio

Se necesita Node.js 22.12 o superior (se recomienda 24 o superior). En Terminal:

```sh
cd ~/Desktop/Club-Fidelidad/aplicacion
npm start
```

Con la terminal abierta, entrá desde esta computadora a **http://127.0.0.1:3000**. Para detenerlo, presioná `Ctrl+C` en la terminal. Los datos se guardan en `data/club.sqlite`, sin conexión a servicios externos. Guardá una copia de esa carpeta antes de reemplazarla.

## Probar el recorrido

1. En la aplicación creá una cuenta con nombre, correo y contraseña de al menos 10 caracteres. El correo es un identificador local: no se envía ni se verifica ningún mensaje.
2. Tu tarjeta de Charcutería Barral se crea automáticamente y muestra un número.
3. Para habilitar el panel del negocio a una cuenta que ya se registró, abrí otra terminal y ejecutá:

```sh
cd ~/Desktop/Club-Fidelidad/aplicacion
npm run negocio -- tu-correo@ejemplo.com
```

Reemplazá el correo por el de la cuenta. En la página cerrá sesión y volvé a ingresar: aparecerá «Negocio». Este comando de administración es local y no debe compartirse con clientes.
4. Si querés usar la misma computadora para ambos roles, registrá una segunda cuenta cliente en una ventana privada. Copiá su número de tarjeta y buscala en el panel del negocio.
5. Opcionalmente, ajustá la cantidad de sellos, el importe mínimo y la recompensa antes de la primera compra. Para probar rápido, elegí un sello. El programa queda bloqueado para edición una vez registradas compras, para conservar la coherencia del historial.
6. En el panel del negocio ingresá el número de tarjeta y el importe, confirmá la compra y canjeá el beneficio cuando esté disponible. La tarjeta del cliente muestra el progreso, las compras y sus beneficios al volver a ingresar o tocar «Mi tarjeta».

También podés hacer ambas cosas con una sola cuenta habilitada como negocio. Podés buscar por número o probar el lector de QR en un navegador compatible. Google y Apple todavía no están conectados.

## Pruebas técnicas

```sh
npm test
```

Las contraseñas se guardan con bcrypt, las sesiones usan cookies HttpOnly y el servidor escucha solo en `127.0.0.1`. La base y los movimientos se conservan al reiniciar. La versión local no verifica correos ni incluye recuperación de contraseña, correo saliente, gestión completa de sucursales o configuraciones posteriores al primer movimiento. Usar datos ficticios para el piloto local; no publicar ni exponer esta versión en internet.

## Restablecer una contraseña local

En Terminal ejecutá `npm run clave` desde la carpeta de la aplicación. Escribí el correo de la cuenta y elegí una nueva contraseña dos veces. La contraseña no se mostrará mientras la escribís. El cambio cierra las sesiones existentes; ingresá nuevamente desde la página. Este comando requiere acceso a la computadora y no envía correos.

## Beneficios adicionales y campañas

En **Negocio → Crear un beneficio** podés agregar varios programas de sellos o puntos y promociones por día, mes o cumpleaños. El programa original puede pausarse. Cada nuevo programa comienza a acumular desde que se crea; para modificar sus condiciones, pausalo y creá otro, así se conservan los movimientos y recompensas anteriores.

- Sellos: una compra que cumpla el mínimo suma un sello. Al completar la meta, se emite el premio y el contador empieza un nuevo ciclo.
- Puntos: cada tramo completo del monto configurado da un punto (los centavos restantes de una compra no se acumulan entre compras). Al completar la meta se emite un premio; el saldo restante se conserva.
- Día de la semana: genera un premio por cliente en cada fecha elegible con compra.
- Mes: genera un premio por cliente durante el mes elegido de cada año con compra.
- Cumpleaños: genera un premio por cliente una vez por año si compra el día de su cumpleaños y cargó su fecha en el perfil.

Estos son los tipos disponibles, no un constructor de reglas arbitrarias. El importe mínimo del programa original solo se aplica mientras esté activo. La tarjeta muestra los programas activos y los premios emitidos. Se pueden emitir como máximo 100 premios por programa en una misma compra.

El panel muestra los clientes adheridos. En el perfil, cada cliente puede indicar su fecha de nacimiento, número de WhatsApp y aceptación de publicidad por cada canal. Los borradores de campañas se guardan localmente con el canal y el mensaje, y muestran la cantidad de clientes que aceptaron ese canal. **No se envía ningún correo ni WhatsApp:** faltan integrar un proveedor, selección de destinatarios y un flujo de envío.

La tarjeta ahora tiene un QR con el número de tarjeta. En el panel se puede intentar leer con la cámara de un navegador compatible; si no admite el lector o no tiene cámara, se puede escribir el número. El QR identifica la tarjeta y no autoriza por sí solo el registro ni el canje: esas acciones requieren entrar con una cuenta del negocio. La lectura con cámara depende del navegador y debe probarse en el dispositivo; la app sigue disponible únicamente en la computadora local.

Desde **Tu marca** se puede cambiar el nombre y elegir un fondo. La carga de logo o imágenes propias, la corrección de compras, múltiples comercios y la publicación en línea todavía no están implementadas.

## Billetera para varios comercios

Una misma cuenta puede buscar comercios por nombre y adherirse. Cada adhesión genera una tarjeta independiente. En el panel se selecciona el comercio que se desea administrar; el acceso depende de la cuenta habilitada para ese local. Barral se conserva y se agrega Café del Barrio como comercio de demostración.

Para dar de alta un comercio desde una terminal abierta en esta carpeta:

```sh
npm run crear-comercio -- "Nombre del local" identificador-del-local
```

La persona que lo administrará debe registrarse primero. Después, habilitá su cuenta:

```sh
npm run negocio -- correo@ejemplo.com identificador-del-local
```

El comercio puede pausar el programa inicial de sellos y crear uno o varios beneficios por sellos, puntos por monto, día, mes o cumpleaños. Los premios por fecha se generan al registrar una compra que cumpla las condiciones. El QR y el número permiten identificar la tarjeta; las compras y canjes se confirman desde una cuenta autorizada del comercio. Los correos y WhatsApp siguen siendo borradores sin envío, y el registro es local sin verificación de email.

Los beneficios también pueden activarse un día concreto de cada mes, por ejemplo, el día 15. El beneficio se genera una vez por cliente en ese mes cuando se registra una compra que cumple el mínimo. Si el mes no contiene el día seleccionado, no se genera ese mes. La regla utiliza la fecha de Argentina.
