import { openDatabase } from './database.js';
const email = process.argv[2]?.trim().toLowerCase();
if (!email || email.length > 254 || !email.includes('@')) { console.error('Uso: npm run negocio -- correo@ejemplo.com'); process.exit(1); }
const db = openDatabase();
const user = db.prepare('SELECT id FROM users WHERE email=?').get(email);
const slug = process.argv[3] || 'charcuteria-barral';
const business = db.prepare('SELECT id,name FROM businesses WHERE slug=?').get(slug);
if (!business) { console.error('No existe ese comercio.'); process.exit(1); }
if (!user) { console.error('Primero registrá esa cuenta en la aplicación.'); process.exit(1); }
db.prepare("INSERT INTO business_memberships(user_id,business_id,role) VALUES (?,?,'owner') ON CONFLICT(user_id,business_id) DO UPDATE SET role='owner'").run(user.id,business.id);
console.log(`Cuenta habilitada como administradora de ${business.name}.`);
db.close();
