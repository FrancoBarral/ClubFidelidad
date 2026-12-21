const $=id=>document.getElementById(id);let user=null,selected=null,requestKey=null;
let toastTimer;function message(text,error=false){const el=$('message');el.textContent=text;el.classList.toggle('error',error);el.hidden=!text;clearTimeout(toastTimer);if(text&&!error)toastTimer=setTimeout(()=>{el.hidden=true},5000);}
async function api(path,data){const opts=data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{};const res=await fetch(path,opts);const result=await res.json();if(!res.ok)throw new Error(result.error||'No se pudo completar la operación.');return result;}
function show(id){$('session-loading').hidden=true;for(const section of ['landing','auth','client','discover-page','card-page','business','profile-page'])$(section).hidden=id!==section;message('');window.scrollTo(0,0);}
function formData(form){return Object.fromEntries(new FormData(form));}
function money(n){return new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(n/100);}
function pesos(value){const n=Number(value);if(!Number.isFinite(n)||n<0||n>100000000||Math.abs(n*100-Math.round(n*100))>0.00001)throw new Error('Ingresá un importe válido con hasta dos decimales.');return Math.round(n*100);}
function item(container,text,action,label){const row=document.createElement('div');row.className='item';const span=document.createElement('span');span.textContent=text;row.append(span);if(action){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',action);row.append(b)}container.append(row);}
function renderList(container,items,empty){container.replaceChildren();if(!items.length)item(container,empty);}
let businesses=[], staffBusinesses=[], clients=[], clientPage=0;
const clientsPageSize=8;
async function loadBusinesses(){businesses=(await api('/api/businesses')).businesses;renderBusinesses();}
function renderBusinesses(){
 const query=$('business-search').value.trim().toLocaleLowerCase();const available=businesses.filter(b=>(b.name+' '+b.address).toLocaleLowerCase().includes(query));const joined=businesses.filter(b=>b.joined);const list=$('business-list'),mine=$('joined-list');list.replaceChildren();mine.replaceChildren();$('joined-empty').hidden=joined.length>0;
 if(!available.length){const p=document.createElement('p');p.textContent='No encontramos comercios con ese nombre o dirección.';list.append(p);}
 function makeCard(b){const card=document.createElement('article');card.className='business-card';const visual=document.createElement('div');visual.className='business-card-image';if(b.has_photo){const img=document.createElement('img');img.src='/api/business-photo/'+encodeURIComponent(b.id);img.alt='';img.loading='lazy';visual.append(img)}else visual.textContent=b.name.trim().slice(0,1).toLocaleUpperCase();const body=document.createElement('div');body.className='business-card-body';const name=document.createElement('h3');name.textContent=b.name;const address=document.createElement('p');address.textContent=b.address||'Dirección no informada';const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=b.joined?'Ver mi tarjeta':'Adherirme';button.addEventListener('click',async()=>{try{await api(b.joined?'/api/select-business':'/api/join',{businessId:b.id});await refresh();show('card-page');if(!b.joined)message('¡Ya tenés tu tarjeta de este comercio!')}catch(err){message(err.message,true)}});body.append(name,address,button);card.append(visual,body);return card;}
 for(const b of available)list.append(makeCard(b));for(const b of joined)mine.append(makeCard(b));
}
$('business-search').addEventListener('input',renderBusinesses);
async function refresh(){const data=await api('/api/me');user=data.user;$('nav').hidden=!user;if(!user){show('landing');return} staffBusinesses=data.staffBusinesses;$('nav-business').hidden=!staffBusinesses.length;$('nav-card').hidden=!!staffBusinesses.length;$('nav-discover').hidden=!!staffBusinesses.length;const selector=$('staff-business');selector.replaceChildren();for(const b of data.staffBusinesses){const opt=document.createElement('option');opt.value=b.id;opt.textContent=b.name;selector.append(opt)}if(data.staffBusinesses.some(b=>b.id===data.selectedBusinessId))selector.value=data.selectedBusinessId;$('greeting').textContent=user.name.split(' ')[0];if(!staffBusinesses.length)await loadBusinesses();$('card-details').hidden=!data.card;if(data.card){$('business-name').textContent=data.business.name;$('main-card').className='card '+data.business.theme;$('card-name').textContent=user.name;$('card-number').textContent=data.card.number;$('card-qr').src='/api/card-qr?'+Date.now();renderPrograms(data.card, data.baseEnabled);const available=data.card.rewards.filter(r=>r.status==='available');renderList($('client-rewards'),available,'Todavía no tenés beneficios disponibles.');for(const r of available)item($('client-rewards'),r.description+' · Disponible');renderList($('history'),data.card.history,'Todavía no registraste compras.');for(const h of data.card.history)item($('history'),`${money(h.amount_minor)} · ${h.created_at.slice(0,10)}`);} $('appearance').elements.name.value=data.business.name;$('appearance').elements.theme.value=data.business.theme;$('appearance').elements.address.value=data.business.address||'';setPhotoPreview('business',data.business.has_photo?'/api/business-photo/'+encodeURIComponent(data.selectedBusinessId)+'?v='+Date.now():'');const f=$('config');f.elements.target.value=data.program.target;f.elements.minimum.value=data.program.minimum_minor/100;f.elements.reward.value=data.program.reward;}
function benefitConditions(b){
 const days=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
 const months=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
 let rule='';
 if(b.kind==='points')rule=`Sumás 1 punto por cada ${money(b.points_step_minor)} en cada compra. Las fracciones no se acumulan.`;
 if(b.kind==='stamps')rule='Sumás 1 sello por cada compra que cumpla las condiciones.';
 if(b.kind==='weekday')rule=`Disponible los ${days[b.weekday]}.`;
 if(b.kind==='monthday')rule=`Disponible el día ${b.day_of_month} de cada mes.`;
 if(b.kind==='month')rule=`Disponible durante ${months[b.month-1]}.`;
 if(b.kind==='birthday')rule='Disponible el día de tu cumpleaños. Completá tu fecha de nacimiento en tu perfil.';
 if(b.kind==='birthday_month')rule='Disponible durante tu mes de cumpleaños. Completá tu fecha de nacimiento en tu perfil.';
 if(['weekday','monthday','month','birthday','birthday_month'].includes(b.kind))rule+=b.max_per_day===null?' Límite: una vez por período.':b.max_per_day===0?' Sin límite diario.':` Límite: ${b.max_per_day} ${b.max_per_day===1?'uso':'usos'} por día.`;
 if(b.minimum_minor>0)rule+=` Compra mínima: ${money(b.minimum_minor)}.`;
 return rule;
}
function renderPrograms(card,baseEnabled){
 const container=$('client-programs');container.replaceChildren();
 const programs=[...(baseEnabled?[{name:'Programa de sellos',kind:'stamps',balance:card.progress,target:card.target,reward:card.reward,minimum_minor:card.baseMinimum}]:[]),...card.extras];
 if(!programs.length){const p=document.createElement('p');p.className='program-empty';p.textContent='Este comercio todavía no tiene programas activos.';container.append(p);return;}
 for(const b of programs){
  const section=document.createElement('article');section.className='program-card';
  const head=document.createElement('div');head.className='program-head';const name=document.createElement('strong');name.textContent=b.name;const badge=document.createElement('span');badge.className='program-badge';badge.textContent=({points:'Puntos',stamps:'Sellos',weekday:'Día semanal',monthday:'Día del mes',month:'Mes',birthday:'Cumpleaños',birthday_month:'Mes de cumpleaños'})[b.kind]||'Beneficio';head.append(name,badge);section.append(head);
  if(['points','stamps'].includes(b.kind)){const progress=document.createElement('p');progress.className='program-progress';progress.textContent=`${b.balance} de ${b.target} ${b.kind==='points'?'puntos':'sellos'}`;section.append(progress);const bar=document.createElement('div');bar.className='bar';const fill=document.createElement('span');fill.style.width=`${Math.min(100,Math.max(0,b.balance/b.target*100))}%`;bar.append(fill);section.append(bar);}
  const rule=document.createElement('p');rule.className='program-rule';rule.textContent=benefitConditions(b);section.append(rule);
  const reward=document.createElement('p');reward.className='program-reward';reward.textContent=`Beneficio: ${b.reward}`;section.append(reward);container.append(section);
 }
}
$('auth-home').addEventListener('click',()=>show('landing'));
$('landing-login').addEventListener('click',()=>{show('auth');authView('login')});
$('landing-business-login').addEventListener('click',()=>{show('auth');authView('login')});
for(const id of ['landing-register','landing-benefits-register','landing-cta-register'])$(id).addEventListener('click',()=>{show('auth');authView('register');window.scrollTo(0,0)});
$('footer-login').addEventListener('click',()=>{show('auth');authView('login');window.scrollTo(0,0)});
$('footer-year').textContent=String(new Date().getFullYear());
function authView(view){for(const id of ['register','login','account-email','reset-password'])$(id).hidden=id!==view;$('auth-title').textContent=({register:'Creá tu cuenta',login:'Ingresá a tu cuenta','account-email':'Recuperá tu acceso','reset-password':'Elegí una contraseña'})[view];$('auth-switch').textContent=view==='register'?'¿Ya tenés cuenta? Ingresá':'¿Primera vez? Creá tu cuenta';$('account-help').hidden=view==='account-email'||view==='reset-password';message('');}
$('auth-switch').addEventListener('click',()=>authView($('register').hidden?'register':'login'));
$('account-help').addEventListener('click',()=>authView('account-email'));
$('account-email').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/account-email',formData(e.target));e.target.reset();message('Si existe una cuenta para ese correo, recibirás un enlace para recuperar el acceso.')}catch(err){message(err.message,true)}});
let resetToken='';
$('reset-password').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/reset-password',{token:resetToken,password:e.target.elements.password.value});resetToken='';e.target.reset();authView('login');message('Contraseña actualizada. Ya podés ingresar.')}catch(err){message(err.message,true)}});
$('register').addEventListener('submit',async e=>{e.preventDefault();try{const result=await api('/api/register',formData(e.target));e.target.reset();if(result.verificationRequired){authView('login');message(result.deliveryFailed?'No pudimos enviar el correo. Solicitá un enlace nuevo.':'Revisá tu correo y confirmá tu cuenta para ingresar.');return}await refresh();show('client');await loadProfile();message('¡Bienvenido! Elegí un comercio para obtener tu primera tarjeta.')}catch(err){message(err.message,true)}});
$('login').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/login',formData(e.target));e.target.reset();await enterAccount()}catch(err){message(err.message,true)}});
$('logout').addEventListener('click',async()=>{stopScanner();try{await api('/api/logout',{});selected=null;$('found').hidden=true;await refresh()}catch(err){message(err.message,true)}});
function openDiscovery(){show('discover-page');}
$('nav-discover').addEventListener('click',openDiscovery);$('empty-discover').addEventListener('click',openDiscovery);$('back-cards').addEventListener('click',()=>show('client'));
$('nav-profile').addEventListener('click',async()=>{try{stopScanner();await loadProfile();show('profile-page')}catch(err){message(err.message,true)}});
$('nav-card').addEventListener('click',async()=>{stopScanner();await refresh();await loadProfile();show('client')});$('nav-business').addEventListener('click',async()=>{try{await refresh();await api('/api/select-business',{businessId:$('staff-business').value});await refresh();await loadBusiness();show('business')}catch(err){message(err.message,true)}});
$('staff-business').addEventListener('change',async e=>{try{await api('/api/select-business',{businessId:e.target.value});selected=null;$('found').hidden=true;await refresh();await loadBusiness()}catch(err){message(err.message,true)}});
let selectedDiscount='';
function renderDiscountSummary(){
 const box=$('discount-summary');box.hidden=true;box.replaceChildren();if(!selected||!selectedDiscount)return;
 const benefit=selected.promotions.find(p=>p.id===selectedDiscount);if(!benefit)return;
 let gross;try{gross=pesos($('buy').elements.amount.value)}catch{return}if(!gross)return;
 const line=document.createElement('div');line.className='discount-line';
 if(gross<benefit.minimum_minor){line.textContent=`Para ${benefit.reward}, la compra mínima es ${money(benefit.minimum_minor)}.`;box.append(line);box.hidden=false;return;}
 const discount=Math.round(gross*benefit.percent/100);line.textContent=`Importe ${money(gross)} · ${benefit.reward}: −${money(discount)}`;
 const total=document.createElement('strong');total.textContent=`Total a pagar: ${money(gross-discount)}`;box.append(line,total);box.hidden=false;
}
$('buy').elements.amount.addEventListener('input',renderDiscountSummary);
function renderFound(c){
 selected=c;selectedDiscount='';$('discount-summary').hidden=true;$('found').hidden=false;$('found-name').textContent=c.name;
 $('found-progress').textContent=[`Tarjeta ${c.number}`,...(c.baseEnabled?[`${c.stamps} de ${c.target} sellos`]:[]),...c.extras.filter(b=>['points','stamps'].includes(b.kind)).map(b=>`${b.name}: ${b.balance} de ${b.target} ${b.kind==='points'?'puntos':'sellos'}`)].join(' · ');
 const list=$('staff-rewards');renderList(list,[...c.rewards,...c.promotions],'No tiene beneficios disponibles.');
 for(const promotion of c.promotions){
  const row=document.createElement('div');row.className='item';const label=document.createElement('label');label.className='discount-option';
  if(promotion.percent){const input=document.createElement('input');input.type='radio';input.name='discount-selection';input.value=promotion.id;input.addEventListener('change',()=>{selectedDiscount=promotion.id;renderDiscountSummary()});label.append(input);}
  const text=document.createElement('span');text.textContent=`${promotion.name}: ${promotion.reward}${promotion.minimum_minor>0?` · Compra mínima ${money(promotion.minimum_minor)}`:''}${promotion.percent?' · Aplicar a esta compra':' · Se genera al registrar una compra que cumpla las condiciones'}`;label.append(text);row.append(label);list.append(row);
 }
 for(const reward of c.rewards)item(list,reward.description,async()=>{if(!confirm('¿Confirmar el canje de este beneficio?'))return;try{await api('/api/redeem',{rewardId:reward.id});renderFound(await api('/api/lookup',{number:selected.number}));message('Beneficio canjeado correctamente.')}catch(err){message(err.message,true)}},'Canjear');
}
$('lookup').addEventListener('submit',async e=>{e.preventDefault();try{renderFound(await api('/api/lookup',formData(e.target)));message('')}catch(err){$('found').hidden=true;selected=null;message(err.message,true)}});
$('buy').addEventListener('submit',async e=>{e.preventDefault();try{if(!selected)return;const n=pesos(e.target.elements.amount.value);if(n===0)throw new Error('Ingresá un importe mayor que cero.');const promo=selected.promotions.find(p=>p.id===selectedDiscount);if(promo&&n<promo.minimum_minor)throw new Error(`La compra mínima es ${money(promo.minimum_minor)}.`);const discount=promo?Math.round(n*promo.percent/100):0;if(!confirm(`¿Registrar la compra para ${selected.name}?\nImporte: ${money(n)}${promo?`\nDescuento (${promo.percent}%): −${money(discount)}`:''}\nTotal: ${money(n-discount)}`))return;requestKey ||= crypto.randomUUID();const r=await api('/api/purchase',{number:selected.number,amountMinor:n,key:requestKey,...(promo?{discountBenefitId:promo.id}:{})});requestKey=null;renderFound(r.card);e.target.reset();await loadSales();await loadSalesDay();message(r.repeated?'La compra ya estaba registrada.':`Compra registrada. Total: ${money(r.totalMinor)}${r.rewardCreated?' · Hay un nuevo beneficio.':''}`)}catch(err){message(err.message,true)}});
$('config').addEventListener('submit',async e=>{e.preventDefault();try{const f=e.target;await api('/api/config',{target:Number(f.elements.target.value),minimumMinor:pesos(f.elements.minimum.value),reward:f.elements.reward.value});await refresh();message('Programa actualizado.')}catch(err){message(err.message,true)}});
async function enterAccount(){
 await refresh();
 if(!user)return;
 if(staffBusinesses.length){
   await api('/api/select-business',{businessId:$('staff-business').value});
   await refresh();
   await loadBusiness();
   show('business');
 }else{await loadProfile();show('client');}
}
async function startApp(){const params=new URLSearchParams(location.hash.slice(1));const verify=params.get('verify');resetToken=params.get('reset')||'';if(verify||resetToken)history.replaceState(null,'',location.pathname);if(verify){show('auth');try{await api('/api/verify-email',{token:verify});await enterAccount();message('Correo confirmado.')}catch(err){authView('login');message(err.message,true)}return}if(resetToken){show('auth');authView('reset-password');return}await enterAccount();}
startApp().catch(()=>{$('session-loading').hidden=true;$('nav').hidden=true;show('auth');message('No pudimos comprobar tu sesión. Revisá que la aplicación esté abierta y recargá la página.',true)});

async function loadProfile(){const p=await api('/api/profile');const f=$('profile');setPhotoPreview('profile',p.has_photo?'/api/profile-photo?v='+Date.now():'');f.elements.name.value=p.name;f.elements.email.value=p.email;f.elements.birthday.value=p.birthday||'';f.elements.phone.value=p.phone||'';f.elements.emailMarketing.checked=!!p.email_marketing;f.elements.whatsappMarketing.checked=!!p.whatsapp_marketing;}
$('profile').addEventListener('submit',async e=>{e.preventDefault();try{const f=e.target;await api('/api/profile',{name:f.elements.name.value.trim(),birthday:f.elements.birthday.value,phone:f.elements.phone.value.trim(),emailMarketing:f.elements.emailMarketing.checked,whatsappMarketing:f.elements.whatsappMarketing.checked});await refresh();message('Perfil actualizado.')}catch(err){message(err.message,true)}});
function setPhotoPreview(kind,url){const image=$(kind+'-photo-preview');image.hidden=!url;$(kind+'-photo-placeholder').hidden=!!url;if(url)image.src=url;}
async function resizedPhoto(file){if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10000000)throw new Error('Elegí una imagen JPG, PNG o WebP de hasta 10 MB.');const bitmap=await createImageBitmap(file);try{const canvas=document.createElement('canvas');const scale=Math.min(1,500/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',0.8).split(',')[1];}finally{bitmap.close();}}
for(const kind of ['profile','business'])$(kind+'-photo-save').addEventListener('click',async()=>{try{const photo=await resizedPhoto($(kind+'-photo').files[0]);await api('/api/'+kind+'-photo',{photo});$(kind+'-photo').value='';if(kind==='profile')await loadProfile();else await refresh();message('Foto actualizada.');}catch(err){message(err.message,true)}});
const kinds={stamps:'Sellos',points:'Puntos',weekday:'Día de semana',month:'Mes',monthday:'Día del mes',birthday:'Día de cumpleaños',birthday_month:'Mes de cumpleaños'};
function updateBenefitFields(){const f=$('benefit'),kind=f.elements.kind.value;$('target-field').hidden=!['stamps','points'].includes(kind);$('step-field').hidden=kind!=='points';$('weekday-field').hidden=kind!=='weekday';$('monthday-field').hidden=kind!=='monthday';$('month-field').hidden=kind!=='month';$('usage-limit-field').hidden=!['weekday','monthday','month','birthday','birthday_month'].includes(kind);$('target-label').firstChild.textContent=kind==='points'?'¿Cuántos puntos necesita?':'¿Cuántos sellos necesita?';for(const button of document.querySelectorAll('.benefit-option')){const active=button.dataset.kind===kind;button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active));}updateBenefitPreview();}
function updateBenefitPreview(){const f=$('benefit'),kind=f.elements.kind.value;const reward=f.elements.reward.value.trim()||'el premio que definas';let when='';if(kind==='stamps')when=`Al completar ${f.elements.target.value||'…'} sellos`;if(kind==='points')when=`Al completar ${f.elements.target.value||'…'} puntos (1 punto cada $${f.elements.step.value||'…'})`;if(kind==='weekday')when=`Los ${f.elements.weekday.selectedOptions[0].textContent.toLocaleLowerCase()}`;if(kind==='monthday')when=`El día ${f.elements.dayOfMonth.value||'…'} de cada mes`;if(kind==='month')when=`En ${f.elements.month.selectedOptions[0].textContent}`;if(kind==='birthday')when='El día de cumpleaños del cliente';if(kind==='birthday_month')when='Durante el mes de cumpleaños del cliente';const temporal=['weekday','monthday','month','birthday','birthday_month'].includes(kind);const limit=Number(f.elements.maxPerDay.value);const usage=temporal?(limit===0?' Sin límite de usos por cliente por día.':` Hasta ${limit} ${limit===1?'uso':'usos'} por cliente por día.`):'';$('benefit-preview-text').textContent=`${when}, el cliente recibe ${reward}.${usage}`;}
function renderDayPicker(){const selected=Number($('benefit').elements.dayOfMonth.value);$('day-selected').textContent=`Día ${selected}`;for(const button of $('day-grid').children){const active=Number(button.dataset.day)===selected;button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active));}}
for(let day=1;day<=31;day++){const button=document.createElement('button');button.type='button';button.className='day-choice';button.dataset.day=String(day);button.textContent=String(day);button.setAttribute('aria-label',`Día ${day} de cada mes`);button.addEventListener('click',()=>{$('benefit').elements.dayOfMonth.value=String(day);renderDayPicker();updateBenefitPreview()});$('day-grid').append(button)}
renderDayPicker();
for(const button of document.querySelectorAll('.benefit-option'))button.addEventListener('click',()=>{$('benefit').elements.kind.value=button.dataset.kind;updateBenefitFields()});
$('benefit').addEventListener('input',updateBenefitPreview);$('benefit').addEventListener('change',updateBenefitPreview);updateBenefitFields();
function renderClients(){
 const query=$('clients-search').value.trim().toLocaleLowerCase();
 const filtered=clients.filter(c=>c.display_name.toLocaleLowerCase().includes(query)||c.card_number.toLocaleLowerCase().includes(query));
 const pages=Math.max(1,Math.ceil(filtered.length/clientsPageSize));clientPage=Math.min(clientPage,pages-1);
 const start=clientPage*clientsPageSize, visible=filtered.slice(start,start+clientsPageSize), table=$('clients-list');table.replaceChildren();
 $('clients-total').textContent=String(clients.length);
 $('clients-empty').hidden=filtered.length>0;
 $('clients-empty').textContent=clients.length?'No encontramos clientes con esa búsqueda.':'Todavía no hay clientes adheridos.';
 $('clients-range').textContent=filtered.length?`${start+1}–${start+visible.length} de ${filtered.length}`:'0 resultados';
 $('clients-prev').disabled=clientPage===0;$('clients-next').disabled=clientPage>=pages-1;
 $('client-history-panel').hidden=true;
 for(const client of visible){
  const tr=document.createElement('tr'), name=document.createElement('td'), number=document.createElement('td'), action=document.createElement('td');action.className='client-actions';
  const person=document.createElement('div');person.className='client-person';const avatar=document.createElement('span');avatar.className='client-avatar';avatar.setAttribute('aria-hidden','true');avatar.textContent=client.display_name.trim().charAt(0).toLocaleUpperCase();
  const label=document.createElement('span');label.textContent=client.display_name;person.append(avatar,label);name.append(person);number.className='client-number';number.textContent=client.card_number;
  const button=document.createElement('button');button.type='button';button.textContent='Registrar compra';button.setAttribute('aria-label',`Registrar compra para ${client.display_name}`);const historyButton=document.createElement('button');historyButton.type='button';historyButton.textContent='Ver compras';historyButton.className='history-button';historyButton.setAttribute('aria-label',`Ver compras de ${client.display_name}`);historyButton.addEventListener('click',()=>showClientHistory(client));
  button.addEventListener('click',async()=>{try{$('lookup').elements.number.value=client.card_number;renderFound(await api('/api/lookup',{number:client.card_number}));$('found').scrollIntoView({behavior:'smooth',block:'center'});$('buy').elements.amount.focus({preventScroll:true});message('Cliente seleccionado. Ingresá el importe de la compra.')}catch(err){message(err.message,true)}});
  action.append(button,historyButton);tr.append(name,number,action);table.append(tr);
 }
}
$('clients-search').addEventListener('input',()=>{clientPage=0;renderClients()});
$('clients-prev').addEventListener('click',()=>{clientPage--;renderClients()});
$('clients-next').addEventListener('click',()=>{clientPage++;renderClients()});

function displayDateTime(value){const date=new Date(value.includes('T')?value:`${value.replace(' ','T')}Z`);return new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Argentina/Buenos_Aires'}).format(date)}
async function showClientHistory(client){
 try{const result=await api(`/api/client-history?number=${encodeURIComponent(client.card_number)}`);$('client-history-title').textContent=`Compras de ${client.display_name}`;const body=$('client-history-list');body.replaceChildren();$('client-history-empty').hidden=result.purchases.length>0;for(const purchase of result.purchases){const row=document.createElement('tr');for(const value of [displayDateTime(purchase.created_at),money(purchase.amount_minor),purchase.staff_name]){const cell=document.createElement('td');cell.textContent=value;row.append(cell)}body.append(row)}$('client-history-panel').hidden=false;$('client-history-panel').scrollIntoView({behavior:'smooth',block:'center'});}catch(err){message(err.message,true)}
}
function localDateValue(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`}
async function loadSales(){
 const today=new Date();if(!$('sales-to').value)$('sales-to').value=localDateValue(today);if(!$('sales-from').value){const from=new Date(today);from.setDate(from.getDate()-30);$('sales-from').value=localDateValue(from)}
 const params=new URLSearchParams({from:$('sales-from').value,to:$('sales-to').value});const result=await api(`/api/sales?${params}`);const body=$('sales-list');body.replaceChildren();$('sales-empty').hidden=result.days.length>0;
 for(const day of result.days){const row=document.createElement('tr');const date=document.createElement('td');date.textContent=new Intl.DateTimeFormat('es-AR',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(`${day.day}T12:00:00Z`));row.append(date);for(const value of [day.purchases,day.customers,money(day.total_minor)]){const cell=document.createElement('td');cell.textContent=String(value);row.append(cell)}body.append(row)}
}
async function loadSalesDay(){
 if(!$('sales-day').value)$('sales-day').value=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const result=await api(`/api/sales-day?day=${encodeURIComponent($('sales-day').value)}`);const body=$('sales-day-list');body.replaceChildren();$('sales-day-empty').hidden=result.purchases.length>0;
 const total=result.purchases.reduce((sum,p)=>sum+p.amount_minor,0);$('sales-day-summary').textContent=`${result.purchases.length} ${result.purchases.length===1?'compra':'compras'} · Total ${money(total)}`;
 for(const purchase of result.purchases){const row=document.createElement('tr');const points=purchase.points_recorded?(purchase.points.length?purchase.points.map(p=>`${p.name}: +${p.points}`).join(' · '):'0 puntos'):'Sin registro histórico';for(const value of [new Intl.DateTimeFormat('es-AR',{timeStyle:'short',timeZone:'America/Argentina/Buenos_Aires'}).format(new Date(`${purchase.created_at.replace(' ','T')}Z`)),purchase.display_name,purchase.discount_minor!=null?`${money(purchase.amount_minor)} (antes ${money(purchase.gross_minor)} · −${money(purchase.discount_minor)})`:money(purchase.amount_minor),points]){const cell=document.createElement('td');cell.textContent=value;row.append(cell)}body.append(row)}
}
$('sales-day').addEventListener('change',async()=>{try{await loadSalesDay()}catch(err){message(err.message,true)}});
$('sales-refresh').addEventListener('click',async()=>{try{await loadSales()}catch(err){message(err.message,true)}});
$('campaign-refresh').addEventListener('click',async()=>{try{await loadBusiness();message('Estado de campañas actualizado.')}catch(err){message(err.message,true)}});
async function loadBusiness(){const d=await api('/api/business-data');$('base-enabled').checked=d.baseEnabled;clients=d.clients;clientPage=0;$('clients-search').value='';renderClients();renderList($('benefit-list'),d.benefits,'Todavía no creaste beneficios adicionales.');for(const b of d.benefits){
 const container=$('benefit-list');const row=document.createElement('div');row.className='benefit-manage';const info=document.createElement('div');info.className='benefit-manage-top';const text=document.createElement('span');text.textContent=`${b.name} · ${kinds[b.kind]} · ${b.active?'Activo':'Pausado'}`;const toggle=document.createElement('button');toggle.type='button';toggle.textContent=b.active?'Pausar':'Activar';toggle.addEventListener('click',async()=>{try{await api('/api/benefit-toggle',{id:b.id,active:!b.active});await loadBusiness();message('Estado del beneficio actualizado.')}catch(err){message(err.message,true)}});info.append(text,toggle);row.append(info);
 if(['weekday','monthday','month','birthday','birthday_month'].includes(b.kind)){
  const form=document.createElement('form');form.className='usage-edit';const label=document.createElement('label');label.textContent='Usos por cliente por día';const input=document.createElement('input');input.type='number';input.min='0';input.max='1000';input.step='1';input.required=true;input.value=b.max_per_day===null?'1':String(b.max_per_day);label.append(input);const save=document.createElement('button');save.type='submit';save.textContent='Guardar límite';const note=document.createElement('small');note.textContent=b.max_per_day===null?'Límite anterior: una vez por período. Guardá una cantidad para cambiarlo; 0 significa ilimitado.':b.max_per_day===0?'Actualmente: ilimitado por día.':`Actualmente: ${b.max_per_day} ${b.max_per_day===1?'uso':'usos'} por día.`;form.append(label,save,note);form.addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/benefit-usage-limit',{id:b.id,maxPerDay:Number(input.value)});await loadBusiness();message('Límite de usos actualizado.')}catch(err){message(err.message,true)}});row.append(form);
 }
 container.append(row);
}$('audience').dataset.email=String(d.eligible.email);$('audience').dataset.whatsapp=String(d.eligible.whatsapp);$('audience').textContent=`Audiencia de este comercio · ${d.eligible.email} clientes autorizaron correo · ${d.eligible.whatsapp} autorizaron WhatsApp. Solo se envía a clientes adheridos que dieron su consentimiento.`;renderList($('campaign-list'),d.campaigns,'Todavía no se enviaron campañas.');for(const c of d.campaigns)item($('campaign-list'),`${c.name} · ${c.channel==='email'?'Correo':'WhatsApp'} · ${c.sent} enviados · ${c.pending} pendientes · ${c.failed} fallidos · ${c.skipped} omitidos · ${c.created_at.slice(0,10)}`);await loadSales();await loadSalesDay();}
$('benefit').addEventListener('submit',async e=>{e.preventDefault();try{const f=e.target;await api('/api/benefit',{name:f.elements.name.value,kind:f.elements.kind.value,reward:f.elements.reward.value,target:Number(f.elements.target.value),minimumMinor:pesos(f.elements.minimum.value),pointsStepMinor:pesos(f.elements.step.value),weekday:Number(f.elements.weekday.value),month:Number(f.elements.month.value),dayOfMonth:Number(f.elements.dayOfMonth.value),...(['weekday','monthday','month','birthday','birthday_month'].includes(f.elements.kind.value)?{maxPerDay:Number(f.elements.maxPerDay.value)}:{})});f.reset();renderDayPicker();updateBenefitFields();await loadBusiness();message('Beneficio creado. Se aplicará a nuevas compras.')}catch(err){message(err.message,true)}});
$('campaign').elements.channel.addEventListener('change',e=>{$('wa-template-field').hidden=e.target.value!=='whatsapp';$('campaign').elements.message.placeholder=e.target.value==='whatsapp'?'Valores de la plantilla aprobada, uno por línea (en el mismo orden que {{1}}, {{2}}...)':'Escribí el contenido del correo';$('campaign').elements.subject.required=e.target.value==='email';});
$('campaign').addEventListener('submit',async e=>{e.preventDefault();try{const f=e.target,d=formData(f), count=d.channel==='email'?Number($('audience').dataset.email||0):Number($('audience').dataset.whatsapp||0);if(!confirm(`Se enviará esta campaña a hasta ${count} clientes adheridos que autorizaron ${d.channel==='email'?'correo':'WhatsApp'}. ¿Continuar?`))return;const submit=f.querySelector('button[type="submit"],button:not([type])');submit.disabled=true;const result=await api('/api/campaign',{...d,subject:d.subject||'',templateName:d.templateName||''});f.reset();$('wa-template-field').hidden=true;await loadBusiness();message(`Campaña agregada a la cola de envío: ${result.queued} destinatarios autorizados. Podés consultar el estado en Campañas enviadas.`)}catch(err){message(err.message,true)}finally{const submit=e.target.querySelector('button[type="submit"],button:not([type])');if(submit)submit.disabled=false}});

$('base-enabled').addEventListener('change',async e=>{try{await api('/api/base-setting',{enabled:e.target.checked});message('Programa inicial actualizado.')}catch(err){e.target.checked=!e.target.checked;message(err.message,true)}});

let scanStream=null, scanActive=false, scanGeneration=0;
function stopScanner(){const wasOpen=!$('scanner').hidden;scanGeneration++;scanActive=false;if(scanStream)for(const track of scanStream.getTracks())track.stop();scanStream=null;$('scan-video').srcObject=null;$('scanner').hidden=true;document.body.classList.remove('scanner-open');if(wasOpen&&document.visibilityState==='visible')$('scan-start').focus();}
$('scan-stop').addEventListener('click',stopScanner);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('scanner').hidden)stopScanner();});
window.addEventListener('pagehide',stopScanner);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScanner();});
$('scan-start').addEventListener('click',async()=>{
 stopScanner();const generation=scanGeneration;const video=$('scan-video');
 try{
  if(!navigator.mediaDevices?.getUserMedia || typeof window.jsQR!=='function')throw new Error('No se puede abrir el lector. Ingresá el número de tarjeta.');
  $('scanner').hidden=false;document.body.classList.add('scanner-open');$('scan-status').textContent='Esperando acceso a la cámara…';$('scan-stop').focus();
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
  if(generation!==scanGeneration){for(const track of stream.getTracks())track.stop();return;}
  scanStream=stream;video.srcObject=stream;await video.play();$('scan-status').textContent='Apuntá al código QR de la tarjeta.';
  if(generation!==scanGeneration)return;
  scanActive=true;const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('No se pudo iniciar el lector. Ingresá el número de tarjeta.');
  const tick=async()=>{
   if(!scanActive||generation!==scanGeneration)return;
   try{
    if(video.readyState>=2 && video.videoWidth && video.videoHeight){
     const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
     ctx.drawImage(video,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
     const code=window.jsQR(pixels.data,canvas.width,canvas.height,{inversionAttempts:'attemptBoth'});
     if(code && /^(?:BARRAL|CLUB):[A-F0-9]{16}$/.test(code.data)){
      const number=code.data.split(':')[1];stopScanner();$('lookup').elements.number.value=number;
      renderFound(await api('/api/lookup',{number}));message('Tarjeta encontrada.');return;
     }
    }
    requestAnimationFrame(tick);
   }catch(err){stopScanner();message(err.message||'No se pudo leer el código; ingresá el número.',true);}
  };requestAnimationFrame(tick);
 }catch(err){if(generation!==scanGeneration)return;stopScanner();message(err.name==='NotAllowedError'?'Permití el acceso a la cámara en tu navegador e intentá nuevamente.':(err.message||'No se pudo abrir la cámara. Usá el número de tarjeta.'),true);}
});

$('appearance').addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/appearance',formData(e.target));await refresh();message('Apariencia actualizada.')}catch(err){message(err.message,true)}});
