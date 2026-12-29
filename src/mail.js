import nodemailer from 'nodemailer';

export function createMailer(config) {
  const transport = nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure ?? config.smtp.port === 465, requireTLS: true, auth: { user: config.smtp.user, pass: config.smtp.pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  return async (to, purpose, token) => {
    const action = purpose === 'verify' ? 'confirmar tu correo' : 'restablecer tu contraseña';
    const link = `${config.origins[0]}/#${purpose}=${token}`;
    const verify=purpose==='verify',title=verify?'¡Bienvenido a Club!':'Recuperá el acceso a tu cuenta',intro=verify?'Confirmá tu correo para empezar a descubrir comercios y disfrutar sus beneficios.':'Solicitaste crear una nueva contraseña para tu cuenta.',button=verify?'Confirmar mi correo':'Crear nueva contraseña';
    const safeLink=link.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const html=`<!doctype html><html lang="es"><body style="margin:0;background:#f4f5ff;font-family:Arial,sans-serif;color:#242a50"><div style="max-width:560px;margin:32px auto;background:#fff;border-radius:20px;padding:36px"><div style="font-size:24px;font-weight:bold;color:#5955c8">✦ club</div><h1 style="font-size:25px;margin:28px 0 12px">${title}</h1><p style="line-height:1.6;color:#5e6686">${intro}</p><p style="margin:28px 0"><a href="${safeLink}" style="display:inline-block;background:#655ed2;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:bold">${button}</a></p><p style="font-size:13px;line-height:1.6;color:#737b99">El enlace vence en una hora y se puede usar una sola vez. Si no solicitaste este mensaje, podés ignorarlo.</p><p style="font-size:12px;color:#858ba7;word-break:break-all">Si el botón no funciona, copiá este enlace: ${safeLink}</p></div></body></html>`;
    await transport.sendMail({from:config.smtp.from,to,subject:`Club: ${action}`,text:`${title}\n\n${intro}\n\n${button}: ${link}\n\nEl enlace vence en una hora y se puede usar una sola vez. Si no lo solicitaste, ignorá este mensaje.`,html});
  };
}
