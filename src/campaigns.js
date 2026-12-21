import nodemailer from 'nodemailer';

export function createCampaignSender(config, fetchImpl = fetch, createTransport = options => nodemailer.createTransport(options)) {
  const smtp = createTransport({
    host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure,
    requireTLS: true, auth: { user: config.smtp.user, pass: config.smtp.pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  return async campaign => {
    const recipients = campaign.recipients;
    let sent = 0, failed = 0;
    for (const recipient of recipients) {
      let ok = false;
      try {
        if (campaign.channel === 'email') {
          await smtp.sendMail({ from: config.smtp.from, to: recipient.address, subject: campaign.subject || campaign.name, text: `${campaign.message}\n\nRecibís este mensaje porque aceptaste recibir novedades de este comercio. Para dejar de recibirlas, actualizá tus preferencias desde tu cuenta.` });
        } else {
          const parameters = campaign.message.split('\n').map(value => value.trim()).filter(Boolean);
          const payload = { messaging_product: 'whatsapp', recipient_type: 'individual', to: recipient.address.replace(/^\+/, ''), type: 'template', template: {
            name: campaign.templateName, language: { code: config.whatsapp.language || 'es_AR' },
            ...(parameters.length ? { components: [{ type: 'body', parameters: parameters.map(text => ({ type: 'text', text: text.slice(0, 500) })) }] } : {}),
          } };
          const response = await fetchImpl(`https://graph.facebook.com/${config.whatsapp.apiVersion}/${config.whatsapp.phoneNumberId}/messages`, {
            method: 'POST', headers: { authorization: `Bearer ${config.whatsapp.accessToken}`, 'content-type': 'application/json' },
            body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) throw new Error('WhatsApp delivery failed');
        }
        ok = true;
      } catch { ok = false; }
      if (ok) sent++; else failed++;
      recipient.record(ok);
    }
    return { sent, failed };
  };
}
