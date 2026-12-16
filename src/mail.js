import nodemailer from 'nodemailer';

export function createMailer(config) {
  const transport = nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure ?? config.smtp.port === 465, requireTLS: true, auth: { user: config.smtp.user, pass: config.smtp.pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  return async (to, purpose, token) => {
    const action = purpose === 'verify' ? 'confirmar tu correo' : 'restablecer tu contraseña';
    const link = `${config.origins[0]}/#${purpose}=${token}`;
    await transport.sendMail({ from: config.smtp.from, to, subject: `Club de fidelidad: ${action}`, text: `Para ${action}, abrí este enlace:\n\n${link}\n\nEl enlace vence en una hora y se puede usar una sola vez. Si no lo solicitaste, ignorá este mensaje.` });
  };
}
