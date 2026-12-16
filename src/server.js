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
import { redeemExtra } from './extras.js';
import { checkLoginLimit } from './login-limit.js';
import { loadConfig, assertStorage } from './config.js';
import { createMailer } from './mail.js';
import { issueToken, consumeToken } from './account-tokens.js';
import { isIP } from 'node:net';

const config = loadConfig();
assertStorage(config);
const db = openDatabase();
const app = express();
app.disable('x-powered-by');
app.use(express.json({limit:'32kb'}));
app.use(cookieParser());
const router = express.Router();
const { port } = config;
const sendMail = config.production ? createMailer(config) : null;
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
 buy: iv.object({number:string(32),amountMinor:iv.number().int().min(1).max(10000000000),key:iv.string().uuid()}).strict(),
 redeem: iv.object({rewardId:iv.string().uuid()}).strict(),
 benefit: iv.object({name:string(80),kind:iv.enum(['stamps','points','weekday','month','monthday','birthday']),reward:string(160),target:iv.number().int().min(1).max(100000),minimumMinor:iv.number().int().min(0).max(10000000000),pointsStepMinor:iv.number().int().min(1).max(10000000000),weekday:iv.number().int().min(0).max(6),month:iv.number().int().min(1).max(12),dayOfMonth:iv.number().int().min(1).max(31)}).strict(),
 appearance: iv.object({name:string(80),theme:iv.enum(['forest','terracotta','sage'])}).strict(),
 baseSetting: iv.object({enabled:iv.boolean()}).strict(),
 toggle: iv.object({id:iv.string().uuid(),active:iv.boolean()}).strict(),
 campaign: iv.object({name:string(80),channel:iv.enum(['email','whatsapp']),subject:iv.string().max(120),message:string(1000)}).strict(),
 profile: iv.object({birthday:iv.string().max(10),phone:iv.string().max(25),emailMarketing:iv.boolean(),whatsappMarketing:iv.boolean()}).strict(),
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
 const extras=db.prepare("SELECT b.name,CASE WHEN d.day_of_month IS NOT NULL THEN 'monthday' ELSE b.kind END AS kind,b.reward,b.target,d.day_of_month,COALESCE(p.balance,0) AS balance FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN extra_progress p ON p.benefit_id=b.id AND p.card_id=? WHERE b.business_id=? AND b.active=1 ORDER BY b.created_at").all(card.id,business.id);
 return {number:card.card_number,progress,target:p.target,reward:p.reward,rewards:[...rewards,...extraRewards],history,extras};
}
function lookup(number) {
 const card=db.prepare("SELECT c.id,c.card_number,u.display_name FROM cards c JOIN users u ON u.id=c.user_id WHERE c.card_number=? AND c.business_id=? AND c.status='active'").get(number,business.id);
 if(!card) throw new Error('No encontramos una tarjeta activa con ese número.');
 const p=program(); const stamps=db.prepare('SELECT stamps FROM progress WHERE card_id=? AND program_id=?').get(card.id,p.id)?.stamps ?? 0;
 const rewards=db.prepare("SELECT id,description FROM rewards WHERE card_id=? AND business_id=? AND status='available' ORDER BY created_at").all(card.id,business.id);
 const more=db.prepare("SELECT id,description FROM extra_rewards WHERE card_id=? AND business_id=? AND status='available' ORDER BY created_at").all(card.id,business.id);
 return {id:card.id,number:card.card_number,name:card.display_name,stamps,target:p.target,rewards:[...rewards,...more]};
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
const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
router.get('/health',(_req,res)=>{db.prepare('SELECT 1').get();res.json({ok:true});});
router.get('/',(_req,res)=>res.type('html').send(page));
router.get('/style.css',(_req,res)=>res.type('css').send(css));
router.get('/app.js',(_req,res)=>res.type('js').send(js));
router.get('/api/card-qr',route(async(req,res)=>{const u=requireUser(req);const card=cardInfo(u.id);if(!card)throw new Error('No se pudo completar la operación.');const png=await QRCode.toBuffer(`CLUB:${card.number}`,{type:'png',width:240,margin:2});res.type('png').send(png);}));
router.get('/api/me',(req,res)=>{ const user=current(req); if(!user)return res.json({user:null}); const role=db.prepare('SELECT role FROM business_memberships WHERE user_id=? AND business_id=?').get(user.id,business.id); const staffBusinesses=db.prepare('SELECT b.id,b.name FROM businesses b JOIN business_memberships m ON m.business_id=b.id WHERE m.user_id=? ORDER BY b.name').all(user.id); res.json({staffBusinesses,selectedBusinessId:business.id,user:{name:user.display_name,email:user.email,role:role?.role??null},business:db.prepare('SELECT name,theme FROM businesses WHERE id=?').get(business.id),card:cardInfo(user.id),program:program(),baseEnabled:db.prepare('SELECT base_program_enabled FROM business_settings WHERE business_id=?').get(business.id)?.base_program_enabled !== 0}); });
function route(handler) { return async(req,res)=>{ try { await handler(req,res); } catch(error) { const safe=['Revisá los datos ingresados.','Ingresá a tu cuenta.','Esta cuenta no tiene acceso al panel del negocio.','No encontramos una tarjeta activa con ese número.','El correo ya está registrado.','Correo o contraseña incorrectos.','La compra no cumple el monto mínimo.','La recompensa ya no está disponible.','No se puede cambiar el programa después de registrar compras.','La contraseña supera el límite de 72 bytes.','Fecha de cumpleaños inválida.','Número de teléfono inválido.','Para WhatsApp ingresá un número válido.','La compra supera el límite del programa.']; const message=safe.includes(error.message)?error.message:'No se pudo completar la operación.'; res.status(400).json({error:message}); } }; }
router.post('/api/register',route(async(req,res)=>{
 if(limit(req,res,'register'))return;
 const d=parse(req,schemas.register); const email=d.email.trim().toLowerCase();
 if(Buffer.byteLength(d.password,'utf8')>72) throw new Error('La contraseña supera el límite de 72 bytes.');
 if(db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new Error('El correo ya está registrado.');
 const userId=getRandomUUID(); const passHash=await bcrypt.hash(d.password,12);
 db.exec('BEGIN IMMEDIATE'); try {
 db.prepare('INSERT INTO users(id,email,display_name,password_hash) VALUES (?,?,?,?)').run(userId,email,d.name.trim(),passHash);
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
router.get('/api/businesses',route(async(req,res)=>{
 const u=requireUser(req);
 const businesses=db.prepare("SELECT b.id,b.name,b.theme,CASE WHEN c.id IS NULL THEN 0 ELSE 1 END AS joined FROM businesses b LEFT JOIN cards c ON c.business_id=b.id AND c.user_id=? AND c.status='active' ORDER BY b.name").all(u.id);
 res.json({businesses});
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
router.post('/api/purchase',route(async(req,res)=>{const staff=requireStaff(req);const d=parse(req,schemas.buy);const card=lookup(d.number.trim().toUpperCase());const p=program();const enabled=db.prepare('SELECT base_program_enabled FROM business_settings WHERE business_id=?').get(business.id)?.base_program_enabled !== 0;if(enabled && d.amountMinor<p.minimum_minor)throw new Error('La compra no cumple el monto mínimo.'); const result=purchase(db,{actorId:staff.id,businessId:business.id,cardId:card.id,programId:p.id,amountMinor:d.amountMinor,purchaseId:getRandomUUID(),rewardId:getRandomUUID(),idempotencyKey:d.key,baseEnabled:enabled});res.json({...result,card:lookup(d.number.trim().toUpperCase())});}));
router.post('/api/redeem',route(async(req,res)=>{const staff=requireStaff(req),d=parse(req,schemas.redeem);try{const extra=db.prepare('SELECT id FROM extra_rewards WHERE id=? AND business_id=?').get(d.rewardId,business.id); if(extra) redeemExtra(db,{actorId:staff.id,businessId:business.id,rewardId:d.rewardId}); else redeem(db,{actorId:staff.id,businessId:business.id,rewardId:d.rewardId});}catch(e){if(e.message==='Recompensa no disponible')throw new Error('La recompensa ya no está disponible.');throw e;}res.json({ok:true});}));
router.post('/api/config',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.config);if(db.prepare('SELECT 1 FROM purchases WHERE business_id=? LIMIT 1').get(business.id))throw new Error('No se puede cambiar el programa después de registrar compras.');db.prepare('UPDATE programs SET target=?,minimum_minor=?,reward=? WHERE id=?').run(d.target,d.minimumMinor,d.reward.trim(),program().id);res.json({ok:true});}));

router.get('/api/business-data',route(async(req,res)=>{
 requireStaff(req);
 const clients=db.prepare("SELECT c.card_number,u.display_name FROM cards c JOIN users u ON u.id=c.user_id WHERE c.business_id=? AND c.status='active' ORDER BY u.display_name").all(business.id);
 const benefits=db.prepare("SELECT b.id,b.name,CASE WHEN d.day_of_month IS NOT NULL THEN 'monthday' ELSE b.kind END AS kind,b.reward,b.target,b.minimum_minor,b.points_step_minor,b.weekday,b.month,b.active,d.day_of_month FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id WHERE b.business_id=? ORDER BY b.created_at DESC").all(business.id);
 const campaigns=db.prepare('SELECT id,name,channel,subject,message,created_at FROM campaigns WHERE business_id=? ORDER BY created_at DESC').all(business.id);
 const eligible=db.prepare("SELECT SUM(CASE WHEN p.email_marketing=1 THEN 1 ELSE 0 END) AS email,SUM(CASE WHEN p.whatsapp_marketing=1 AND p.phone IS NOT NULL AND p.phone<>'' THEN 1 ELSE 0 END) AS whatsapp FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.business_id=? AND c.status='active'").get(business.id);
 const baseEnabled=db.prepare('SELECT base_program_enabled FROM business_settings WHERE business_id=?').get(business.id)?.base_program_enabled !== 0;
 res.json({clients,benefits,campaigns,baseEnabled,eligible:{email:eligible.email||0,whatsapp:eligible.whatsapp||0}});
}));
router.post('/api/benefit',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.benefit);
 const id=getRandomUUID();
 db.exec('BEGIN IMMEDIATE');
 try {
  db.prepare('INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,minimum_minor,points_step_minor,weekday,month) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,business.id,d.name.trim(),d.kind==='monthday'?'month':d.kind,d.reward.trim(),d.target,d.minimumMinor,d.pointsStepMinor,d.weekday,d.month);
  if(d.kind==='monthday') db.prepare('INSERT INTO benefit_month_days(benefit_id,day_of_month) VALUES (?,?)').run(id,d.dayOfMonth);
  db.exec('COMMIT');
 } catch(error) {db.exec('ROLLBACK');throw error;}
 res.json({ok:true});
}));
router.post('/api/appearance',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.appearance);db.prepare('UPDATE businesses SET name=?,theme=? WHERE id=?').run(d.name.trim(),d.theme,business.id);res.json({ok:true});}));
router.post('/api/base-setting',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.baseSetting);db.prepare('INSERT INTO business_settings(business_id,base_program_enabled) VALUES (?,?) ON CONFLICT(business_id) DO UPDATE SET base_program_enabled=excluded.base_program_enabled').run(business.id,d.enabled?1:0);res.json({ok:true});}));
router.post('/api/benefit-toggle',route(async(req,res)=>{const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.toggle);const result=db.prepare('UPDATE extra_benefits SET active=? WHERE id=? AND business_id=?').run(d.active?1:0,d.id,business.id);if(result.changes!==1)throw new Error('No se pudo completar la operación.');res.json({ok:true});}));
router.post('/api/campaign',route(async(req,res)=>{
 const staff=requireStaff(req);if(!['owner','admin'].includes(staff.role))throw new Error('Esta cuenta no tiene acceso al panel del negocio.');const d=parse(req,schemas.campaign);
 db.prepare('INSERT INTO campaigns(id,business_id,name,channel,subject,message,created_by) VALUES (?,?,?,?,?,?,?)').run(getRandomUUID(),business.id,d.name.trim(),d.channel,d.subject.trim(),d.message.trim(),staff.id);res.json({ok:true});
}));
router.get('/api/profile',route(async(req,res)=>{const u=requireUser(req);const p=db.prepare('SELECT birthday,phone,email_marketing,whatsapp_marketing FROM customer_profiles WHERE user_id=?').get(u.id);res.json(p||{birthday:null,phone:null,email_marketing:0,whatsapp_marketing:0});}));
router.post('/api/profile',route(async(req,res)=>{
 const u=requireUser(req),d=parse(req,schemas.profile);
 if(d.birthday && (!/^\d{4}-\d{2}-\d{2}$/.test(d.birthday) || Number.isNaN(Date.parse(d.birthday)) || new Date(d.birthday).toISOString().slice(0,10)!==d.birthday))throw new Error('Fecha de cumpleaños inválida.');
 if(d.phone && !/^\+?[0-9]{7,15}$/.test(d.phone))throw new Error('Número de teléfono inválido.');
 if(d.whatsappMarketing&&!d.phone)throw new Error('Para WhatsApp ingresá un número válido.');
 db.prepare('INSERT INTO customer_profiles(user_id,birthday,phone,email_marketing,whatsapp_marketing) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET birthday=excluded.birthday,phone=excluded.phone,email_marketing=excluded.email_marketing,whatsapp_marketing=excluded.whatsapp_marketing').run(u.id,d.birthday||null,d.phone||null,d.emailMarketing?1:0,d.whatsappMarketing?1:0);res.json({ok:true});
}));

app.use(router);
app.listen(port,config.host || '127.0.0.1',()=>console.log(`Club iniciado en el puerto ${port}.`));
