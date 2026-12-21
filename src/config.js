import { isAbsolute } from 'node:path';
import { readFileSync } from 'node:fs';

export function requireMountedDisk(mountPath, mountInfo) {
  const entries = mountInfo.split('\n').map(line => line.split(' '));
  if (!entries.some(fields => fields.length > 5 && fields[4] === mountPath)) throw new Error('Falta el disco persistente de Render en /var/data');
}

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const render = env.CLUB_DEPLOYMENT === 'render';
  if (render && !production) throw new Error('Render requiere NODE_ENV=production');
  const port = Number(render ? (env.PORT || 10000) : (env.CLUB_PORT || 3000));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Puerto inválido');
  if (!production) return { production, port, origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`] };
  let origin;
  const originValue=env.CLUB_ORIGIN || (render ? env.RENDER_EXTERNAL_URL : undefined);
  try { origin = new URL(originValue); } catch { throw new Error('Configurá CLUB_ORIGIN con la URL HTTPS pública'); }
  if (origin.protocol !== 'https:' || origin.origin !== originValue || origin.username || origin.password || ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) throw new Error('CLUB_ORIGIN debe ser un origen HTTPS público sin ruta');
  if (!env.CLUB_DATABASE_PATH || !isAbsolute(env.CLUB_DATABASE_PATH)) throw new Error('CLUB_DATABASE_PATH debe ser una ruta absoluta persistente');
  if (render && env.CLUB_DATABASE_PATH !== '/var/data/club.sqlite') throw new Error('Render requiere la base en /var/data/club.sqlite');
  const ownerEmail=env.CLUB_OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail || ownerEmail.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error('Configurá CLUB_OWNER_EMAIL con el correo del dueño inicial');
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) if (!env[key]) throw new Error(`Falta configurar ${key}`);
  const smtpPort = Number(env.SMTP_PORT);
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535 || !['true','false'].includes(env.SMTP_SECURE) || /[\r\n]/.test(env.SMTP_FROM)) throw new Error('Configuración SMTP inválida');
  if ((env.WHATSAPP_PHONE_NUMBER_ID && !/^\d{5,30}$/.test(env.WHATSAPP_PHONE_NUMBER_ID)) || (env.WHATSAPP_API_VERSION && !/^v\d+\.\d+$/.test(env.WHATSAPP_API_VERSION))) throw new Error('Configuración de WhatsApp inválida');
  return { production, render, ownerEmail, host:render?'0.0.0.0':'127.0.0.1', port, origins: [origin.origin], smtp: { host: env.SMTP_HOST, port: smtpPort, secure: env.SMTP_SECURE === 'true', user: env.SMTP_USER, pass: env.SMTP_PASSWORD, from: env.SMTP_FROM }, whatsapp: { accessToken: env.WHATSAPP_ACCESS_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, apiVersion: env.WHATSAPP_API_VERSION, language: env.WHATSAPP_LANGUAGE || 'es_AR' } };
}

export function assertStorage(config) {
  if (!config.render) return;
  let info;
  try { info=readFileSync('/proc/self/mountinfo','utf8'); } catch { throw new Error('No se pudo comprobar el disco persistente'); }
  requireMountedDisk('/var/data',info);
}
