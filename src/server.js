import express from 'express';
import cookieParser from 'cookie-parser';
import { z as iv } from 'zod';
import { randomUUID as getRandomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { randomBytes, createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { openDatabase } from './database.js';
import { purchase, redeem } from './store.js';
import { discountPercent } from './discounts.js';
import { redeemExtra, temporalPeriod, usageAvailability, scheduleAllows } from './extras.js';
import { checkLoginLimit } from './login-limit.js';
import { loadConfig, assertStorage } from './config.js';
import { createMailer } from './mail.js';
import { createCampaignSender } from './campaigns.js';
import { issueToken, consumeToken } from './account-tokens.js';
import { isIP } from 'node:net';
import { googleWalletConfig, googleWalletLink } from './wallet-google.js';
import { businessMetrics } from './metrics.js';

const config = loadConfig();
assertStorage(config);
const db = openDatabase();
const app = express();
app.disable('x-powered-by');
app.use(express.json({limit:'400kb'}));
app.use(cookieParser());
const router = express.Router();
const { port } = config;
const sendMail = config.production ? createMailer(config) : null;
const sendCampaign = config.production ? createCampaignSender(config) : null;
function clientAddress(req) {
 const peer=req.socket.remoteAddress || '';
 // The server is loopback-only; nginx must overwrite X-Real-IP, never append it.
 const forwarded=req.get('x-real-ip');
 return config.production && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(peer) && isIP(forwarded) ? forwarded : peer;
}
function limit(req, res, scope) {
 if(checkLoginLimit(db,clientAddress(req),Date.now(),scope)) return false;
 res.status(429).json({error:'Demasiados intentos. Volvé a intentar en unos minutos.'});return true;
}
const context = new AsyncLocalStorage();
const business = new Proxy({}, {get(_target, key) { return context.getStore()?.business?.[key]; }});
// Text is stored with parameterized SQL and rendered via textContent, never as HTML.
const string = (max=100) => iv.string().min(1).max(max);
// Passwords may contain arbitrary symbols; they are hashed and never rendered or interpolated.
const password = iv.string().min(10).max(72);
const schemas = {
 businessSelection: iv.object({businessId:iv.string().uuid()}).strict(),
 register: iv.object({name:string(80),email:iv.string().email().max(254),password}).strict(),
 login: iv.object({email:iv.string().email().max(254),password:iv.string().min(1).max(72)}).strict(),
 email: iv.object({email:iv.string().email().max(254)}).strict(),
 token: iv.object({token:iv.string().min(43).max(43)}).strict(),
 reset: iv.object({token:iv.string().min(43).max(43),password}).strict(),
 lookup: iv.object({number:string(32)}).strict(),
 buy: iv.object({number:string(32),amountMinor:iv.number().int().min(1).max(10000000000),key:iv.string().uuid(),discountBenefitId:iv.string().uuid().optional(),discountRewardId:iv.string().uuid().optional()}).strict(),
 redeem: iv.object({rewardId:iv.string().uuid()}).strict(),
 benefit: iv.object({name:string(80),kind:iv.enum(['stamps','points','weekday','month','monthday','birthday','birthday_month','first_purchase']),reward:string(160),target:iv.number().int().min(1).max(100000),minimumMinor:iv.number().int().min(0).max(10000000000),pointsStepMinor:iv.number().int().min(1).max(10000000000),weekday:iv.number().int().min(0).max(6),month:iv.number().int().min(1).max(12),dayOfMonth:iv.number().int().min(1).max(31),maxPerDay:iv.number().int().min(0).max(1000).optional(),discountCapMinor:iv.number().int().min(1).max(10000000000).nullable().optional(),startsOn:iv.string().nullable().optional(),endsOn:iv.string().nullable().optional(),weekdays:iv.number().int().min(1).max(127).optional()}).strict(),
 appearance: iv.object({name:string(80),theme:iv.enum(['forest','terracotta','sage']),address:iv.string().max(200).optional(),category:iv.string().max(60).optional(),latitude:iv.number().min(-90).max(90).nullable().optional(),longitude:iv.number().min(-180).max(180).nullable().optional()}).strict(),
 baseSetting: iv.object({enabled:iv.boolean()}).strict(),
 toggle: iv.object({id:iv.string().uuid(),active:iv.boolean()}).strict(),
 campaign: iv.object({name:string(80),channel:iv.enum(['email','whatsapp']),subject:iv.string().max(120),message:iv.string().max(1000),templateName:iv.string().max(100)}).strict(),
 profile: iv.object({name:string(80).optional(),birthday:iv.string().max(10),phone:iv.string().max(25),emailMarketing:iv.boolean(),whatsappMarketing:iv.boolean()}).strict(),
 config: iv.object({target:iv.number().int().min(1).max(100),minimumMinor:iv.number().int().min(0).max(10000000000),reward:string(160)}).strict(),
};
const hash = token => createHash('sha256').update(token).digest('hex');
function parse(req, schema) { const result=schema.safeParse(req.body); if(!result.success) throw new Error('Revisá los datos ingresados.'); for (const field of ['name','reward','message']) if (typeof result.data[field] === 'string' && !result.data[field].trim()) throw new Error('Revisá los datos ingresados.'); return result.data; }
function newSession(res,userId) {
 const token=randomBytes(32).toString('base64url');
 db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now());
 db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').run(hash(token),userId,Date.now()+86400000);
 res.cookie('club_session',token,{httpOnly:true,sameSite:'strict',secure:config.production,path:'/',maxAge:86400000});
}
function current(req) {
 const token=req.cookies?.club_session;
 if(typeof token!=='string' || token.length>128) return null;
 return db.prepare('SELECT u.id,u.display_name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND (?=0 OR u.email_verified=1)').get(hash(token),Date.now(),config.production?1:0) || null;
}
function requireUser(req) { const user=current(req); if(!user) throw new Error('Ingresá a tu cuenta.'); return user; }
function assignInitialOwner(userId) {
 if(!config.production) return;
 const u=db.prepare('SELECT email,email_verified FROM users WHERE id=?').get(userId);
 if(!u || !u.email_verified || u.email.toLowerCase()!==config.ownerEmail) return;
 const first=db.prepare('SELECT id FROM businesses WHERE slug=?').get('charcuteria-barral');
 if(first) db.prepare("INSERT INTO business_memberships(user_id,business_id,role) VALUES (?,?,'owner') ON CONFLICT(user_id,business_id) DO NOTHING").run(userId,first.id);
}
function requireStaff(req) {
 const user=requireUser(req);
 const role=db.prepare('SELECT role FROM business_memberships WHERE user_id=? AND business_id=?').get(user.id,business.id);
 if(!role) throw new Error('Esta cuenta no tiene acceso al panel del negocio.');
 return {...user,role:role.role};
}
function program() { return db.prepare('SELECT id,name,target,minimum_minor,reward FROM programs WHERE business_id=? AND active=1').get(business.id); }
function cardInfo(userId) {
 const card=db.prepare('SELECT id,card_number FROM cards WHERE user_id=? AND business_id=? AND status=?').get(userId,business.id,'active');
 if(!card) return null;
 const p=program();
 const progress=db.prepare('SELECT stamps FROM progress WHERE card_id=? AND program_id=?').get(card.id,p.id)?.stamps ?? 0;
 const rewards=db.prepare('SELECT id,description,status,created_at FROM rewards WHERE card_id=? AND business_id=? ORDER BY created_at DESC').all(card.id,business.id);
 const history=db.prepare('SELECT amount_minor,created_at FROM purchases WHERE card_id=? AND business_id=? ORDER BY rowid DESC LIMIT 20').all(card.id,business.id);
 const extraRewards=db.prepare('SELECT id,description,status,created_at FROM extra_rewards WHERE card_id=? AND business_id=? ORDER BY created_at DESC').all(card.id,business.id);
 const extras=db.prepare("SELECT b.name,CASE WHEN EXISTS(SELECT 1 FROM benefit_first_purchase fp WHERE fp.benefit_id=b.id) THEN 'first_purchase' WHEN d.day_of_month IS NOT NULL THEN 'monthday' WHEN bp.period='month' AND b.kind='birthday' THEN 'birthday_month' ELSE b.kind END AS kind,b.reward,b.target,b.minimum_minor,b.points_step_minor,b.weekday,b.month,d.day_of_month,ul.max_per_day,(SELECT starts_on FROM benefit_schedule WHERE benefit_id=b.id) AS starts_on,(SELECT ends_on FROM benefit_schedule WHERE benefit_id=b.id) AS ends_on,COALESCE((SELECT weekdays FROM benefit_schedule WHERE benefit_id=b.id),127) AS weekdays,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS discount_cap_minor,COALESCE(p.balance,0) AS balance FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id LEFT JOIN benefit_usage_limits ul ON ul.benefit_id=b.id LEFT JOIN extra_progress p ON p.benefit_id=b.id AND p.card_id=? WHERE b.business_id=? AND b.active=1 ORDER BY b.created_at").all(card.id,business.id);
 return {number:card.card_number,progress,target:p.target,reward:p.reward,baseMinimum:p.minimum_minor,rewards:[...rewards,...extraRewards],history,extras};
}
function lookup(number) {
 const card=db.prepare("SELECT c.id,c.card_number,u.display_name FROM cards c JOIN users u ON u.id=c.user_id WHERE c.card_number=? AND c.business_id=? AND c.status='active'").get(number,business.id);
 if(!card) throw new Error('No encontramos una tarjeta activa con ese número.');
 const p=program(); const stamps=db.prepare('SELECT stamps FROM progress WHERE card_id=? AND program_id=?').get(card.id,p.id)?.stamps ?? 0;
 const rewards=db.prepare("SELECT id,description FROM rewards WHERE card_id=? AND business_id=? AND status='available' ORDER BY created_at").all(card.id,business.id);
 const more=db.prepare("SELECT id,description FROM extra_rewards WHERE card_id=? AND business_id=? AND status='available' ORDER BY created_at").all(card.id,business.id);
 const enabled=false;
 const extras=db.prepare("SELECT b.name,CASE WHEN EXISTS(SELECT 1 FROM benefit_first_purchase fp WHERE fp.benefit_id=b.id) THEN 'first_purchase' WHEN d.day_of_month IS NOT NULL THEN 'monthday' WHEN bp.period='month' AND b.kind='birthday' THEN 'birthday_month' ELSE b.kind END AS kind,b.reward,b.target,b.minimum_minor,b.points_step_minor,b.weekday,b.month,d.day_of_month,ul.max_per_day,(SELECT starts_on FROM benefit_schedule WHERE benefit_id=b.id) AS starts_on,(SELECT ends_on FROM benefit_schedule WHERE benefit_id=b.id) AS ends_on,COALESCE((SELECT weekdays FROM benefit_schedule WHERE benefit_id=b.id),127) AS weekdays,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS discount_cap_minor,COALESCE(p.balance,0) AS balance FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id LEFT JOIN benefit_usage_limits ul ON ul.benefit_id=b.id LEFT JOIN extra_progress p ON p.benefit_id=b.id AND p.card_id=? WHERE b.business_id=? AND b.active=1 ORDER BY b.created_at").all(card.id,business.id);
 const birthday=db.prepare('SELECT p.birthday FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.id=? AND c.business_id=?').get(card.id,business.id)?.birthday;
 const temporal=db.prepare("SELECT b.id,b.name,b.kind,b.reward,b.minimum_minor,b.weekday,b.month,d.day_of_month,bp.period AS birthday_period,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS discount_cap_minor FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id WHERE b.business_id=? AND b.active=1 AND b.kind IN ('weekday','month','birthday') AND NOT EXISTS(SELECT 1 FROM benefit_first_purchase fp WHERE fp.benefit_id=b.id) ORDER BY b.created_at").all(business.id);
 const promotions=temporal.filter(b=>{const period=temporalPeriod(b,birthday);const schedule=db.prepare('SELECT starts_on,ends_on,weekdays FROM benefit_schedule WHERE benefit_id=?').get(b.id);return scheduleAllows(schedule)&&period&&usageAvailability(db,card.id,b.id,period).allowed}).map(b=>({id:b.id,name:b.name,reward:b.reward,minimum_minor:b.minimum_minor,discount_cap_minor:b.discount_cap_minor,percent:discountPercent(b.reward)}));
 const hasPurchases=!!db.prepare('SELECT 1 FROM purchases p JOIN cards old ON old.id=p.card_id WHERE old.user_id=(SELECT user_id FROM cards WHERE id=?) AND p.business_id=? LIMIT 1').get(card.id,business.id);
 if(!hasPurchases){const first=db.prepare("SELECT b.id,b.name,b.reward,b.minimum_minor,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS discount_cap_minor FROM extra_benefits b JOIN benefit_first_purchase fp ON fp.benefit_id=b.id WHERE b.business_id=? AND b.active=1").all(business.id);for(const b of first)if(scheduleAllows(db.prepare('SELECT starts_on,ends_on,weekdays FROM benefit_schedule WHERE benefit_id=?').get(b.id)))promotions.push({...b,percent:discountPercent(b.reward)});}
 const discountRewards=db.prepare("SELECT r.id AS reward_id,b.id AS benefit_id,b.name,r.description AS reward,b.minimum_minor,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS discount_cap_minor FROM extra_rewards r JOIN extra_benefits b ON b.id=r.benefit_id AND b.business_id=r.business_id WHERE r.card_id=? AND r.business_id=? AND r.status='available'").all(card.id,business.id).filter(b=>discountPercent(b.reward)).map(b=>({...b,id:b.reward_id,percent:discountPercent(b.reward)}));
 const discountIds=new Set(discountRewards.map(r=>r.reward_id));
 return {id:card.id,number:card.card_number,name:card.display_name,stamps,target:p.target,baseEnabled:enabled,extras,promotions:[...promotions,...discountRewards],rewards:[...rewards,...more.filter(r=>!discountIds.has(r.id))]};
}
router.use((req,res,next)=>{
 const token=req.cookies?.club_session;
 const session=typeof token==='string' && token.length<=128 ? db.prepare('SELECT selected_business_id FROM sessions WHERE token_hash=? AND expires_at>?').get(hash(token),Date.now()) : null;
 const selected=session?.selected_business_id && db.prepare('SELECT id,name FROM businesses WHERE id=?').get(session.selected_business_id);
 const fallback=db.prepare('SELECT id,name FROM businesses WHERE slug=?').get('charcuteria-barral');
 context.run({business:selected || fallback}, next);
});
router.use((req,res,next)=>{
 if (req.method !== 'GET' && req.method !== 'HEAD') {
   const origin=req.get('origin');
   if(!config.origins.includes(origin)) return res.status(403).json({error:'Origen no permitido.'});
 }
 next();
});
const sourcePage=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const page=config.production ? sourcePage.replace('<div class="notice">VERSIÓN LOCAL DE PRUEBA · Los datos quedan en esta computadora.</div>','') : sourcePage;
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const favicon=readFileSync(new URL('../public/favicon.svg',import.meta.url),'utf8');
const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const qrReader=readFileSync(new URL('../node_modules/jsqr/dist/jsQR.js',import.meta.url),'utf8');
router.get('/api/maps-config',(_req,res)=>{res.set('Cache-Control','no-store');res.json({apiKey:process.env.GOOGLE_MAPS_BROWSER_KEY||''});});
router.get('/health',(_req,res)=>{db.prepare('SELECT 1').get();res.json({ok:true});});
router.get('/',(_req,res)=>res.type('html').send(page));
router.get('/style.css',(_req,res)=>res.type('css').send(css));
router.get('/favicon.svg',(_req,res)=>res.type('image/svg+xml').send(favicon));
router.get('/app.js',(_req,res)=>res.type('js').send(js));
router.get('/qr-reader.js',(_req,res)=>res.type('js').send(qrReader));
router.get('/api/wallet/status',route(async(req,res)=>{requireUser(req);res.set('Cache-Control','no-store');res.json({google:!!googleWalletConfig(),apple:false});}));
router.post('/api/wallet/google',route(async(req,res)=>{const u=requireUser(req),wallet=googleWalletConfig();res.set('Cache-Control','no-store');if(!wallet)return res.status(503).json({error:'Google Wallet todavía no está configurado.'});const card=db.prepare("SELECT c.id,c.card_number,b.name AS business_name FROM cards c JOIN businesses b ON b.id=c.business_id WHERE c.user_id=? AND c.business_id=? AND c.status='active'").get(u.id,business.id);if(!card)return res.status(404).json({error:'No encontramos una tarjeta activa.'});const origin=config.origins[0];res.json({url:googleWalletLink(wallet,{cardId:card.id,cardNumber:card.card_number,businessName:card.business_name,customerName:u.display_name,origin})});}));
router.get('/api/card-qr',route(async(req,res)=>{const u=requireUser(req);const card=cardInfo(u.id);if(!card)throw new Error('No se pudo completar la operación.');const png=await QRCode.toBuffer(`CLUB:${card.number}`,{type:'png',width:240,margin:2});res.type('png').send(png);}));
router.get('/api/me',(req,res)=>{ const user=current(req); if(!user)return res.json({user:null}); const role=db.prepare('SELECT role FROM business_memberships WHERE user_id=? AND business_id=?').get(user.id,business.id); const staffBusinesses=db.prepare('SELECT b.id,b.name FROM businesses b JOIN business_memberships m ON m.business_id=b.id WHERE m.user_id=? ORDER BY b.name').all(user.id); res.json({staffBusinesses,selectedBusinessId:business.id,user:{id:user.id,name:user.display_name,email:user.email,role:role?.role??null,onboardingComplete:!!db.prepare('SELECT onboarding_complete FROM users WHERE id=?').get(user.id).onboarding_complete,locationPreference:(()=>{const v=db.prepare('SELECT location_preference FROM users WHERE id=?').get(user.id).location_preference;return v===null?null:!!v})()},business:db.prepare("SELECT b.name,b.theme,COALESCE(d.address,'') AS address,COALESCE(d.category,'') AS category,d.latitude,d.longitude,CASE WHEN d.banner IS NULL THEN 0 ELSE 1 END AS has_banner,CASE WHEN d.photo IS NULL THEN 0 ELSE 1 END AS has_photo FROM businesses b LEFT JOIN business_details d ON d.business_id=b.id WHERE b.id=?").get(business.id),card:cardInfo(user.id),program:program(),baseEnabled:false}); });
function route(handler) { return async(req,res)=>{ try { await handler(req,res); } catch(error) { const safe=['Revisá los datos ingresados.','Ingresá a tu cuenta.','Esta cuenta no tiene acceso al panel del negocio.','No encontramos una tarjeta activa con ese número.','El correo ya está registrado.','Correo o contraseña incorrectos.','La compra no cumple el monto mínimo.','La recompensa ya no está disponible.','No se puede cambiar el programa después de registrar compras.','La contraseña supera el límite de 72 bytes.','Fecha de cumpleaños inválida.','Número de teléfono inválido.','Para WhatsApp ingresá un número válido.','La compra supera el límite del programa.','El descuento ya no está disponible o no cumple las condiciones.']; const message=safe.includes(error.message)?error.message:'No se pudo completar la operación.'; res.status(400).json({error:message}); } }; }
router.post('/api/register',route(async(req,res)=>{
 if(limit(req,res,'register'))return;
 const d=parse(req,schemas.register); const email=d.email.trim().toLowerCase();
 if(Buffer.byteLength(d.password,'utf8')>72) throw new Error('La contraseña supera el límite de 72 bytes.');
 if(db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new Error('El correo ya está registrado.');
 const userId=getRandomUUID(); const passHash=await bcrypt.hash(d.password,12);
 db.exec('BEGIN IMMEDIATE'); try {
 db.prepare('INSERT INTO users(id,email,display_name,password_hash,onboarding_complete) VALUES (?,?,?,?,0)').run(userId,email,d.name.trim(),passHash);
 db.exec('COMMIT'); }catch(e){db.exec('ROLLBACK');throw e;}
 if(config.production) {
   try { await sendMail(email,'verify',issueToken(db,userId,'verify')); } catch { return res.json({ok:true,verificationRequired:true,deliveryFailed:true}); }
   return res.json({ok:true,verificationRequired:true});
 }
 newSession(res,userId); res.json({ok:true});
}));
router.post('/api/account-email',route(async(req,res)=>{
 if(limit(req,res,'account-email'))return;
 const d=parse(req,schemas.email);
 if(config.production) {
   const user=db.prepare('SELECT id,email,email_verified FROM users WHERE email=?').get(d.email.trim().toLowerCase());
   if(user) {const purpose=user.email_verified?'reset':'verify';try {await sendMail(user.email,purpose,issueToken(db,user.id,purpose));} catch { /* Generic response prevents account disclosure. */ }}
 }
 res.json({ok:true});
}));
router.post('/api/verify-email',route(async(req,res)=>{
 if(limit(req,res,'verify'))return;
 const d=parse(req,schemas.token);const id=consumeToken(db,d.token,'verify');
 if(!id) return res.status(400).json({error:'El enlace es inválido o venció. Pedí uno nuevo.'});
 assignInitialOwner(id);newSession(res,id);res.json({ok:true});
}));
router.post('/api/reset-password',route(async(req,res)=>{
 if(limit(req,res,'reset'))return;
 const d=parse(req,schemas.reset);
 if(Buffer.byteLength(d.password,'utf8')>72) throw new Error('La contraseña supera el límite de 72 bytes.');
 const passHash=await bcrypt.hash(d.password,12);const id=consumeToken(db,d.token,'reset',passHash);
 if(!id)return res.status(400).json({error:'El enlace es inválido o venció. Pedí uno nuevo.'});
 res.json({ok:true});
}));
router.post('/api/location-preference',route(async(req,res)=>{const u=requireUser(req);if(typeof req.body.enabled!=='boolean')throw new Error('Preferencia de ubicación inválida.');db.prepare('UPDATE users SET location_preference=? WHERE id=?').run(req.body.enabled?1:0,u.id);res.json({ok:true});}));
router.post('/api/onboarding-complete',route(async(req,res)=>{const u=requireUser(req);db.prepare('UPDATE users SET onboarding_complete=1 WHERE id=?').run(u.id);res.json({ok:true});}));
router.get('/api/businesses',route(async(req,res)=>{
 const u=requireUser(req);
 const businesses=db.prepare("SELECT b.id,b.name,b.theme,COALESCE(d.address,'') AS address,COALESCE(d.category,'') AS category,d.latitude,d.longitude,CASE WHEN d.banner IS NULL THEN 0 ELSE 1 END AS has_banner,CASE WHEN d.photo IS NULL THEN 0 ELSE 1 END AS has_photo,CASE WHEN c.id IS NULL THEN 0 ELSE 1 END AS joined FROM businesses b LEFT JOIN business_details d ON d.business_id=b.id LEFT JOIN cards c ON c.business_id=b.id AND c.user_id=? AND c.status='active' ORDER BY b.name").all(u.id);
 const benefits=db.prepare('SELECT business_id,name,reward FROM extra_benefits WHERE active=1 ORDER BY created_at DESC').all();const grouped=new Map();for(const benefit of benefits){if(!grouped.has(benefit.business_id))grouped.set(benefit.business_id,[]);const list=grouped.get(benefit.business_id);if(list.length<3)list.push({name:benefit.name,reward:benefit.reward});}
 res.json({businesses:businesses.map(b=>({...b,benefits:grouped.get(b.id)||[]}))});
}));
router.post('/api/join',route(async(req,res)=>{
 const u=requireUser(req),d=parse(req,schemas.businessSelection);
 if(!db.prepare('SELECT id FROM businesses WHERE id=?').get(d.businessId))throw new Error('No se pudo completar la operación.');
 const card=db.prepare('SELECT id,status FROM cards WHERE user_id=? AND business_id=?').get(u.id,d.businessId);
 if(card && card.status!=='active')throw new Error('No se pudo completar la operación.');
 if(!card)db.prepare('INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES (?,?,?,?,?)').run(getRandomUUID(),u.id,d.businessId,randomBytes(8).toString('hex').toUpperCase(),hash(randomBytes(32).toString('base64url')));
 db.prepare('UPDATE sessions SET selected_business_id=? WHERE token_hash=? AND user_id=?').run(d.businessId,hash(req.cookies.club_session),u.id);
 res.json({ok:true});
}));
router.post('/api/select-business',route(async(req,res)=>{
 const u=requireUser(req),d=parse(req,schemas.businessSelection);
 const allowed=db.prepare("SELECT 1 FROM cards WHERE user_id=? AND business_id=? AND status='active' UNION SELECT 1 FROM business_memberships WHERE user_id=? AND business_id=?").get(u.id,d.businessId,u.id,d.businessId);
 if(!allowed)throw new Error('No se pudo completar la operación.');
 db.prepare('UPDATE sessions SET selected_business_id=? WHERE token_hash=? AND user_id=?').run(d.businessId,hash(req.cookies.club_session),u.id);res.json({ok:true});
}));
router.post('/api/login',route(async(req,res)=>{if(limit(req,res,'login'))return;const d=parse(req,schemas.login); if(Buffer.byteLength(d.password,'utf8')>72) throw new Error('Correo o contraseña incorrectos.'); const u=db.prepare('SELECT id,password_hash,email_verified FROM users WHERE email=?').get(d.email.trim().toLowerCase()); if(!u || !await bcrypt.compare(d.password,u.password_hash) || (config.production && !u.email_verified))throw new Error('Correo o contraseña incorrectos.'); assignInitialOwner(u.id);newSession(res,u.id);res.json({ok:true});}));
router.post('/api/logout',route(async(req,res)=>{const token=req.cookies?.club_session;if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(token));res.clearCookie('club_session',{path:'/'});res.json({ok:true});}));
router.post('/api/lookup',route(async(req,res)=>{requireStaff(req);const d=parse(req,schemas.lookup);res.json(lookup(d.number.trim().toUpperCase()));}));
router.post('/api/purchase',route(async(req,res)=>{const staff=requireStaff(req);const d=parse(req,schemas.buy);const card=lookup(d.number.trim().toUpperCase());const p=program();const enabled=false;const result=purchase(db,{actorId:staff.id,businessId:business.id,cardId:card.id,programId:p.id,amountMinor:d.amountMinor,purchaseId:getRandomUUID(),rewardId:getRandomUUID(),idempotencyKey:d.key,baseEnabled:enabled,discountBenefitId:d.discountBenefitId,discountRewardId:d.discountRewardId});res.json({...result,card:lookup(d.number.trim().toUpperCase())});}));
router.post('/api/redeem',route(async(req,res)=>{const staff=requireStaff(req),d=parse(req,schemas.redeem);try{const extra=db.prepare('SELECT r.id,r.description,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=r.benefit_id) AS cap FROM extra_rewards r WHERE r.id=? AND r.business_id=?').get(d.rewardId,business.id); if(extra?.cap!=null&&discountPercent(extra.description))throw new Error('Aplicá este descuento al registrar la compra para respetar el tope.'); if(extra) redeemExtra(db,{actorId:staff.id,businessId:business.id,rewardId:d.rewardId}); else redeem(db,{actorId:staff.id,businessId:business.id,rewardId:d.rewardId});}catch(e){if(e.message==='Recompensa no disponible')throw new Error('La recompensa ya no está disponible.');throw e;}res.json({ok:true});}));

router.get('/api/business-data',route(async(req,res)=>{
 requireStaff(req);
 const clients=db.prepare("SELECT c.card_number,c.id AS card_id,u.display_name FROM cards c JOIN users u ON u.id=c.user_id WHERE c.business_id=? AND c.status='active' ORDER BY u.display_name").all(business.id);
 const benefits=db.prepare("SELECT b.id,b.name,CASE WHEN EXISTS(SELECT 1 FROM benefit_first_purchase fp WHERE fp.benefit_id=b.id) THEN 'first_purchase' WHEN d.day_of_month IS NOT NULL THEN 'monthday' WHEN bp.period='month' AND b.kind='birthday' THEN 'birthday_month' ELSE b.kind END AS kind,b.reward,b.target,b.minimum_minor,b.points_step_minor,b.weekday,b.month,b.active,d.day_of_month,ul.max_per_day,(SELECT starts_on FROM benefit_schedule WHERE benefit_id=b.id) AS starts_on,(SELECT ends_on FROM benefit_schedule WHERE benefit_id=b.id) AS ends_on,COALESCE((SELECT weekdays FROM benefit_schedule WHERE benefit_id=b.id),127) AS weekdays,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS discount_cap_minor FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id LEFT JOIN benefit_usage_limits ul ON ul.benefit_id=b.id WHERE b.business_id=? AND NOT EXISTS (SELECT 1 FROM benefit_deleted x WHERE x.benefit_id=b.id) ORDER BY b.created_at DESC").all(business.id);
 const campaigns=db.prepare("SELECT c.id,c.name,c.channel,c.subject,c.message,c.created_at,COALESCE(SUM(d.status='sent'),0) AS sent,COALESCE(SUM(d.status='failed'),0) AS failed,COALESCE(SUM(d.status='pending')+SUM(d.status='sending'),0) AS pending,COALESCE(SUM(d.status='skipped'),0) AS skipped FROM campaigns c LEFT JOIN campaign_deliveries d ON d.campaign_id=c.id WHERE c.business_id=? GROUP BY c.id ORDER BY c.created_at DESC").all(business.id);
 const eligible=db.prepare("SELECT SUM(CASE WHEN p.email_marketing=1 THEN 1 ELSE 0 END) AS email,SUM(CASE WHEN p.whatsapp_marketing=1 AND p.phone IS NOT NULL AND p.phone<>'' THEN 1 ELSE 0 END) AS whatsapp FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.business_id=? AND c.status='active'").get(business.id);
 const baseEnabled=false;
 res.json({clients,benefits,campaigns,baseEnabled,eligible:{email:eligible.email||0,whatsapp:eligible.whatsapp||0}});
}));
router.post('/api/benefit',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.benefit);
 const validDate=value=>!value||(/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(`${value}T12:00:00Z`))&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value);
 if(!validDate(d.startsOn)||!validDate(d.endsOn)||(d.startsOn&&d.endsOn&&d.startsOn>d.endsOn))throw new Error('Revisá las fechas de vigencia.');
 if(d.discountCapMinor!=null&&!discountPercent(d.reward))throw new Error('El tope requiere un descuento porcentual válido.');
 if(d.kind==='first_purchase'&&!discountPercent(d.reward))throw new Error('Para primera compra ingresá un porcentaje, por ejemplo: 20% de descuento.');
 const id=getRandomUUID();
 db.exec('BEGIN IMMEDIATE');
 try {
  db.prepare('INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,minimum_minor,points_step_minor,weekday,month) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,business.id,d.name.trim(),['monthday','first_purchase'].includes(d.kind)?'month':d.kind==='birthday_month'?'birthday':d.kind,d.reward.trim(),d.target,d.minimumMinor,d.pointsStepMinor,d.weekday,d.month);
  if(d.startsOn||d.endsOn||d.weekdays!==undefined)db.prepare('INSERT INTO benefit_schedule(benefit_id,starts_on,ends_on,weekdays) VALUES (?,?,?,?)').run(id,d.startsOn||null,d.endsOn||null,d.weekdays??127);
  if(d.kind==='first_purchase')db.prepare('INSERT INTO benefit_first_purchase(benefit_id) VALUES (?)').run(id);
  if(d.discountCapMinor!=null)db.prepare('INSERT INTO benefit_discount_caps(benefit_id,cap_minor) VALUES (?,?)').run(id,d.discountCapMinor);
  if(d.kind==='monthday') db.prepare('INSERT INTO benefit_month_days(benefit_id,day_of_month) VALUES (?,?)').run(id,d.dayOfMonth);
  if(d.kind==='birthday_month') db.prepare("INSERT INTO benefit_birthday_periods(benefit_id,period) VALUES (?,'month')").run(id);
  if(['weekday','month','monthday','birthday','birthday_month'].includes(d.kind)&&d.maxPerDay!==undefined) db.prepare('INSERT INTO benefit_usage_limits(benefit_id,max_per_day) VALUES (?,?)').run(id,d.maxPerDay);
  db.exec('COMMIT');
 } catch(error) {db.exec('ROLLBACK');throw error;}
 res.json({ok:true});
}));
router.post('/api/benefit-edit',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');
 const d=parse(req,schemas.benefit.extend({id:iv.string().uuid()}));
 const validDate=value=>!value||(/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(`${value}T12:00:00Z`))&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value);
 if(!validDate(d.startsOn)||!validDate(d.endsOn)||(d.startsOn&&d.endsOn&&d.startsOn>d.endsOn))throw new Error('Revisá las fechas de vigencia.');
 if(d.discountCapMinor!=null&&!discountPercent(d.reward))throw new Error('El tope requiere un descuento porcentual válido.');
 db.exec('BEGIN IMMEDIATE');try{
  const b=db.prepare(`SELECT b.*,d.day_of_month,bp.period AS birthday_period,EXISTS(SELECT 1 FROM benefit_first_purchase fp WHERE fp.benefit_id=b.id) AS is_first,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=b.id) AS cap FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id WHERE b.id=? AND b.business_id=? AND NOT EXISTS(SELECT 1 FROM benefit_deleted x WHERE x.benefit_id=b.id)`).get(d.id,business.id);
  if(!b)throw new Error('Beneficio no encontrado.');
  const kind=b.is_first?'first_purchase':b.day_of_month!=null?'monthday':b.kind==='birthday'&&b.birthday_period==='month'?'birthday_month':b.kind;
  if(kind!==d.kind)throw new Error('No se puede cambiar el tipo de un beneficio existente.');
  if(kind==='first_purchase'&&!discountPercent(d.reward))throw new Error('Para primera compra ingresá un porcentaje válido.');
  const hasRewards=!!db.prepare('SELECT 1 FROM extra_rewards WHERE benefit_id=? LIMIT 1').get(d.id);
  if(hasRewards&&(b.reward!==d.reward.trim()||b.minimum_minor!==d.minimumMinor||(b.cap??null)!==(d.discountCapMinor??null)))throw new Error('Ya existen premios emitidos: para cambiar premio, mínimo o tope creá otro beneficio.');
  const maxBalance=db.prepare('SELECT COALESCE(MAX(balance),0) AS balance FROM extra_progress WHERE benefit_id=?').get(d.id).balance;
  if(['stamps','points'].includes(kind)&&maxBalance>=d.target)throw new Error('La nueva meta debe superar el progreso actual de todos los clientes.');
  db.prepare('UPDATE extra_benefits SET name=?,reward=?,target=?,minimum_minor=?,points_step_minor=?,weekday=?,month=? WHERE id=? AND business_id=?').run(d.name.trim(),d.reward.trim(),d.target,d.minimumMinor,d.pointsStepMinor,d.weekday,d.month,d.id,business.id);
  if(kind==='monthday')db.prepare('UPDATE benefit_month_days SET day_of_month=? WHERE benefit_id=?').run(d.dayOfMonth,d.id);
  db.prepare('INSERT INTO benefit_schedule(benefit_id,starts_on,ends_on,weekdays) VALUES (?,?,?,?) ON CONFLICT(benefit_id) DO UPDATE SET starts_on=excluded.starts_on,ends_on=excluded.ends_on,weekdays=excluded.weekdays').run(d.id,d.startsOn||null,d.endsOn||null,d.weekdays??127);
  if(d.discountCapMinor==null)db.prepare('DELETE FROM benefit_discount_caps WHERE benefit_id=?').run(d.id);else db.prepare('INSERT INTO benefit_discount_caps(benefit_id,cap_minor) VALUES (?,?) ON CONFLICT(benefit_id) DO UPDATE SET cap_minor=excluded.cap_minor').run(d.id,d.discountCapMinor);
  if(['weekday','monthday','month','birthday','birthday_month'].includes(kind)&&d.maxPerDay!==undefined)db.prepare('INSERT INTO benefit_usage_limits(benefit_id,max_per_day) VALUES (?,?) ON CONFLICT(benefit_id) DO UPDATE SET max_per_day=excluded.max_per_day').run(d.id,d.maxPerDay);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 res.json({ok:true});
}));
router.post('/api/benefit-delete',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');
 const d=parse(req,iv.object({id:iv.string().uuid()}).strict());db.exec('BEGIN IMMEDIATE');try{
  const result=db.prepare('UPDATE extra_benefits SET active=0 WHERE id=? AND business_id=? AND NOT EXISTS(SELECT 1 FROM benefit_deleted x WHERE x.benefit_id=extra_benefits.id)').run(d.id,business.id);
  if(!result.changes)throw new Error('Beneficio no encontrado.');
  db.prepare('INSERT INTO benefit_deleted(benefit_id) VALUES (?)').run(d.id);db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}res.json({ok:true});
}));
router.post('/api/appearance',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.appearance);if((d.latitude==null)!==(d.longitude==null))throw new Error('Revisá los datos ingresados.');db.prepare('UPDATE businesses SET name=?,theme=? WHERE id=?').run(d.name.trim(),d.theme,business.id);if(d.address!==undefined)db.prepare("INSERT INTO business_details(business_id,address,category,latitude,longitude) VALUES (?,?,?,?,?) ON CONFLICT(business_id) DO UPDATE SET address=excluded.address,category=excluded.category,latitude=excluded.latitude,longitude=excluded.longitude").run(business.id,d.address.trim(),(d.category||'').trim(),d.latitude??null,d.longitude??null);res.json({ok:true});}));
router.post('/api/card-theme',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const theme=req.body?.theme;if(!['forest','terracotta','sage'].includes(theme))throw new Error('Revisá los datos ingresados.');db.prepare('UPDATE businesses SET theme=? WHERE id=?').run(theme,business.id);res.json({ok:true});}));
router.post('/api/benefit-usage-limit',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');
 const d=parse(req,iv.object({id:iv.string().uuid(),maxPerDay:iv.number().int().min(0).max(1000)}).strict());
 const benefit=db.prepare("SELECT id FROM extra_benefits WHERE id=? AND business_id=? AND kind IN ('weekday','month','birthday') AND NOT EXISTS(SELECT 1 FROM benefit_deleted x WHERE x.benefit_id=extra_benefits.id)").get(d.id,business.id);
 if(!benefit)return res.status(404).json({error:'Beneficio no encontrado.'});
 db.prepare('INSERT INTO benefit_usage_limits(benefit_id,max_per_day) VALUES (?,?) ON CONFLICT(benefit_id) DO UPDATE SET max_per_day=excluded.max_per_day').run(d.id,d.maxPerDay);
 res.json({ok:true});
}));
router.post('/api/benefit-discount-cap',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');
 const d=parse(req,iv.object({id:iv.string().uuid(),capMinor:iv.number().int().min(1).max(10000000000).nullable()}).strict());
 const b=db.prepare("SELECT reward,(SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=extra_benefits.id) AS cap FROM extra_benefits WHERE id=? AND business_id=? AND NOT EXISTS(SELECT 1 FROM benefit_deleted x WHERE x.benefit_id=extra_benefits.id)").get(d.id,business.id);
 if(!b||!discountPercent(b.reward))throw new Error('El beneficio no admite un tope de descuento.');
 if((b.cap??null)!==d.capMinor && db.prepare('SELECT 1 FROM extra_rewards WHERE benefit_id=? LIMIT 1').get(d.id))throw new Error('Ya existen premios emitidos: para cambiar el tope creá otro beneficio.');
 if(d.capMinor===null)db.prepare('DELETE FROM benefit_discount_caps WHERE benefit_id=?').run(d.id);else db.prepare('INSERT INTO benefit_discount_caps(benefit_id,cap_minor) VALUES (?,?) ON CONFLICT(benefit_id) DO UPDATE SET cap_minor=excluded.cap_minor').run(d.id,d.capMinor);res.json({ok:true});
}));
router.post('/api/benefit-toggle',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.toggle);const result=db.prepare('UPDATE extra_benefits SET active=? WHERE id=? AND business_id=? AND NOT EXISTS(SELECT 1 FROM benefit_deleted x WHERE x.benefit_id=extra_benefits.id)').run(d.active?1:0,d.id,business.id);if(result.changes!==1)throw new Error('No se pudo completar la operación.');res.json({ok:true});}));
router.post('/api/campaign',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');
 const d=parse(req,schemas.campaign);
 if(!d.message.trim())return res.status(400).json({error:'Escribí el mensaje de la campaña.'});
 if(/[\r\n]/.test(d.subject))return res.status(400).json({error:'El asunto no puede contener saltos de línea.'});
 if(!sendCampaign)return res.status(400).json({error:'El envío de campañas está disponible en el entorno de producción con el proveedor configurado.'});
 if(d.channel==='whatsapp'){
  if(!config.whatsapp.accessToken||!config.whatsapp.phoneNumberId||!config.whatsapp.apiVersion)return res.status(400).json({error:'Falta configurar WhatsApp Business Platform en las variables del servicio.'});
  if(!/^[a-z0-9_]{1,100}$/.test(d.templateName))return res.status(400).json({error:'Ingresá el nombre válido de una plantilla de WhatsApp aprobada.'});
 }
 const rows=d.channel==='email'
  ? db.prepare("SELECT DISTINCT u.id AS user_id,u.email AS address FROM cards c JOIN users u ON u.id=c.user_id JOIN customer_profiles p ON p.user_id=u.id WHERE c.business_id=? AND c.status='active' AND p.email_marketing=1").all(business.id)
  : db.prepare("SELECT DISTINCT u.id AS user_id,p.phone AS address FROM cards c JOIN users u ON u.id=c.user_id JOIN customer_profiles p ON p.user_id=u.id WHERE c.business_id=? AND c.status='active' AND p.whatsapp_marketing=1 AND p.phone IS NOT NULL AND p.phone<>''").all(business.id).filter(x=>/^\+?[1-9][0-9]{7,14}$/.test(x.address));
 if(!rows.length)return res.status(400).json({error:'No hay clientes adheridos con autorización y datos válidos para este canal.'});
 if(rows.length>500)return res.status(400).json({error:'La campaña supera el límite de 500 destinatarios por envío.'});
 const id=getRandomUUID();
 db.exec('BEGIN IMMEDIATE');try{
  db.prepare('INSERT INTO campaigns(id,business_id,name,channel,subject,message,created_by,template_name) VALUES (?,?,?,?,?,?,?,?)').run(id,business.id,d.name.trim(),d.channel,d.subject.trim(),d.message.trim(),staff.id,d.templateName.trim());
  const insert=db.prepare("INSERT INTO campaign_deliveries(campaign_id,user_id,status) VALUES (?,?, 'pending')");
  for(const row of rows)insert.run(id,row.user_id);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 setImmediate(processCampaignQueue);
 res.json({ok:true,queued:rows.length,total:rows.length});
}));
router.get('/api/client-history',route(async(req,res)=>{
 requireStaff(req);const number=String(req.query.number||'').trim().toUpperCase();
 if(!/^[A-F0-9]{16}$/.test(number))return res.status(400).json({error:'Número de tarjeta inválido.'});
 const card=db.prepare("SELECT id,user_id FROM cards WHERE card_number=? AND business_id=? AND status='active'").get(number,business.id);
 if(!card)return res.status(404).json({error:'No encontramos una tarjeta activa con ese número.'});
 const purchases=db.prepare('SELECT p.amount_minor,p.created_at,u.display_name AS staff_name FROM purchases p JOIN users u ON u.id=p.actor_id WHERE p.card_id=? AND p.business_id=? ORDER BY p.created_at DESC LIMIT 250').all(card.id,business.id);
 res.json({purchases});
}));
router.get('/api/metrics',route(async(req,res)=>{requireStaff(req);res.set('Cache-Control','no-store');res.json(businessMetrics(db,business.id));}));
router.get('/api/sales-day',route(async(req,res)=>{
 requireStaff(req);const day=String(req.query.day||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||Number.isNaN(Date.parse(`${day}T12:00:00Z`))||new Date(`${day}T12:00:00Z`).toISOString().slice(0,10)!==day)return res.status(400).json({error:'Elegí una fecha válida.'});
 const purchases=db.prepare("SELECT p.id,p.created_at,p.amount_minor,p.points_recorded,u.display_name,pd.gross_minor,pd.discount_minor,pd.percent,pd.benefit_name AS discount_name FROM purchases p LEFT JOIN purchase_discounts pd ON pd.purchase_id=p.id AND pd.business_id=p.business_id JOIN cards c ON c.id=p.card_id AND c.business_id=p.business_id JOIN users u ON u.id=c.user_id WHERE p.business_id=? AND date(p.created_at,'-3 hours')=? ORDER BY p.created_at DESC,p.rowid DESC").all(business.id,day);
 const points=db.prepare("SELECT pp.purchase_id,pp.benefit_name,pp.points FROM purchase_points pp JOIN purchases p ON p.id=pp.purchase_id AND p.business_id=pp.business_id WHERE pp.business_id=? AND date(p.created_at,'-3 hours')=? ORDER BY pp.benefit_name").all(business.id,day);
 const byPurchase=new Map();for(const point of points){if(!byPurchase.has(point.purchase_id))byPurchase.set(point.purchase_id,[]);byPurchase.get(point.purchase_id).push({name:point.benefit_name,points:point.points});}
 res.json({purchases:purchases.map(({id,...row})=>({...row,points:byPurchase.get(id)||[]}))});
}));
router.get('/api/sales',route(async(req,res)=>{
 requireStaff(req);const from=String(req.query.from||''),to=String(req.query.to||'');
 const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(`${d}T12:00:00Z`))&&new Date(`${d}T12:00:00Z`).toISOString().slice(0,10)===d;
 if(!valid(from)||!valid(to)||from>to||(Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/86400000>366)return res.status(400).json({error:'Elegí un rango válido de hasta un año.'});
 const rows=db.prepare("SELECT date(created_at,'-3 hours') AS day,COUNT(*) AS purchases,COUNT(DISTINCT card_id) AS customers,SUM(amount_minor) AS total_minor FROM purchases WHERE business_id=? AND date(created_at,'-3 hours') BETWEEN ? AND ? GROUP BY date(created_at,'-3 hours') ORDER BY day DESC").all(business.id,from,to);
 res.json({days:rows});
}));
// Images are resized and re-encoded in the browser, stored on the persistent database.
function photoBytes(value) {
 if(typeof value!=='string'||value.length>350000||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Revisá los datos ingresados.');
 const bytes=Buffer.from(value,'base64');if(bytes.length<4||bytes.length>250000||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw new Error('Revisá los datos ingresados.');return bytes;
}
function sendPhoto(res,row){if(!row?.photo)return res.status(404).end();res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','private, no-store');res.type('image/jpeg').send(Buffer.from(row.photo));}
router.get('/api/profile-photo',route(async(req,res)=>{const u=requireUser(req);sendPhoto(res,db.prepare('SELECT photo FROM user_photos WHERE user_id=?').get(u.id));}));
router.post('/api/profile-photo',route(async(req,res)=>{const u=requireUser(req);const photo=photoBytes(req.body.photo);db.prepare('INSERT INTO user_photos(user_id,photo) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET photo=excluded.photo').run(u.id,photo);res.json({ok:true});}));
router.get('/api/business-banner/:id',route(async(req,res)=>{requireUser(req);sendPhoto(res,db.prepare('SELECT banner AS photo FROM business_details WHERE business_id=?').get(req.params.id));}));
router.post('/api/business-banner',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const photo=photoBytes(req.body.photo);db.prepare("INSERT INTO business_details(business_id,banner) VALUES (?,?) ON CONFLICT(business_id) DO UPDATE SET banner=excluded.banner").run(business.id,photo);res.json({ok:true});}));
router.post('/api/business-banner-remove',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');db.prepare('UPDATE business_details SET banner=NULL WHERE business_id=?').run(business.id);res.json({ok:true});}));
router.get('/api/business-photo/:id',route(async(req,res)=>{requireUser(req);sendPhoto(res,db.prepare('SELECT photo FROM business_details WHERE business_id=?').get(req.params.id));}));
router.post('/api/business-photo',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const photo=photoBytes(req.body.photo);db.prepare("INSERT INTO business_details(business_id,photo) VALUES (?,?) ON CONFLICT(business_id) DO UPDATE SET photo=excluded.photo").run(business.id,photo);res.json({ok:true});}));
router.get('/api/profile',route(async(req,res)=>{const u=requireUser(req);const p=db.prepare('SELECT birthday,phone,email_marketing,whatsapp_marketing FROM customer_profiles WHERE user_id=?').get(u.id);res.json({name:u.display_name,email:u.email,has_photo:!!db.prepare('SELECT 1 FROM user_photos WHERE user_id=?').get(u.id),...(p||{birthday:null,phone:null,email_marketing:0,whatsapp_marketing:0})});}));
router.post('/api/profile',route(async(req,res)=>{
 const u=requireUser(req),d=parse(req,schemas.profile);
 if(d.name!==undefined && !d.name.trim())throw new Error('Revisá los datos ingresados.');
 if(d.birthday && (!/^\d{4}-\d{2}-\d{2}$/.test(d.birthday) || Number.isNaN(Date.parse(d.birthday)) || new Date(d.birthday).toISOString().slice(0,10)!==d.birthday))throw new Error('Fecha de cumpleaños inválida.');
 if(d.phone && !/^\+?[0-9]{7,15}$/.test(d.phone))throw new Error('Número de teléfono inválido.');
 if(d.whatsappMarketing&&!d.phone)throw new Error('Para WhatsApp ingresá un número válido.');
 if(d.name!==undefined)db.prepare('UPDATE users SET display_name=? WHERE id=?').run(d.name.trim(),u.id);
 db.prepare('INSERT INTO customer_profiles(user_id,birthday,phone,email_marketing,whatsapp_marketing) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET birthday=excluded.birthday,phone=excluded.phone,email_marketing=excluded.email_marketing,whatsapp_marketing=excluded.whatsapp_marketing').run(u.id,d.birthday||null,d.phone||null,d.emailMarketing?1:0,d.whatsappMarketing?1:0);res.json({ok:true});
}));

let campaignQueueRunning=false;
async function processCampaignQueue(){
 if(campaignQueueRunning||!sendCampaign)return;campaignQueueRunning=true;
 try{
  while(true){
   const row=db.prepare("SELECT d.campaign_id,d.user_id,c.business_id,c.channel,c.name,c.subject,c.message,c.template_name,u.email,p.phone,p.email_marketing,p.whatsapp_marketing,EXISTS(SELECT 1 FROM cards x WHERE x.business_id=c.business_id AND x.user_id=d.user_id AND x.status='active') AS joined FROM campaign_deliveries d JOIN campaigns c ON c.id=d.campaign_id JOIN users u ON u.id=d.user_id LEFT JOIN customer_profiles p ON p.user_id=u.id WHERE d.status='pending' ORDER BY c.created_at,d.user_id LIMIT 1").get();
   if(!row)break;
   const claim=db.prepare("UPDATE campaign_deliveries SET status='sending' WHERE campaign_id=? AND user_id=? AND status='pending'").run(row.campaign_id,row.user_id);if(!claim.changes)continue;
   const consent=row.joined&&(row.channel==='email'?row.email_marketing===1:row.whatsapp_marketing===1&&/^\+?[1-9][0-9]{7,14}$/.test(row.phone||''));
   if(!consent){db.prepare("UPDATE campaign_deliveries SET status='skipped' WHERE campaign_id=? AND user_id=? AND status='sending'").run(row.campaign_id,row.user_id);continue;}
   let sent=false;
   try{const result=await sendCampaign({channel:row.channel,name:row.name,subject:row.subject,message:row.message,templateName:row.template_name,recipients:[{address:row.channel==='email'?row.email:row.phone,record:()=>{}}]});sent=result.sent===1;}catch{}
   db.prepare("UPDATE campaign_deliveries SET status=? WHERE campaign_id=? AND user_id=? AND status='sending'").run(sent?'sent':'failed',row.campaign_id,row.user_id);
   await new Promise(resolve=>setTimeout(resolve,750));
  }
 }finally{campaignQueueRunning=false;}
}
if(sendCampaign){db.prepare("UPDATE campaign_deliveries SET status='failed' WHERE status='sending'").run();setInterval(()=>{void processCampaignQueue();},5000).unref();setImmediate(processCampaignQueue);}

app.use(router);
app.listen(port,config.host || '127.0.0.1',()=>console.log(`Club iniciado en el puerto ${port}.`));
