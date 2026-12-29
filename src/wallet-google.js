import { createPrivateKey, sign } from 'node:crypto';

// La clase de fidelidad debe existir y estar aprobada en Google Wallet.
export function googleWalletConfig(env = process.env) {
  const issuerId=env.GOOGLE_WALLET_ISSUER_ID || '';
  const classId=env.GOOGLE_WALLET_CLASS_ID || '';
  const email=env.GOOGLE_WALLET_SERVICE_EMAIL || '';
  const privateKey=(env.GOOGLE_WALLET_PRIVATE_KEY || '').replace(/\\n/g,'\n');
  if (!/^\d+$/.test(issuerId) || !classId.startsWith(issuerId+'.') || !/^[A-Za-z0-9_.-]+$/.test(classId) || !/^[^\s@]+@[^\s@]+$/.test(email) || !privateKey) return null;
  try { const key=createPrivateKey(privateKey); if(key.asymmetricKeyType!=='rsa') return null; return {issuerId,classId,email,key}; } catch { return null; }
}
export function googleWalletLink(config, {cardId,cardNumber,businessName,customerName,origin}) {
  if(!config || !/^[a-f0-9-]{36}$/i.test(cardId) || !/^[A-Za-z0-9]{1,32}$/.test(cardNumber)) throw new Error('No se pudo preparar la tarjeta.');
  const object={id:`${config.issuerId}.${cardId.replace(/-/g,'')}`,classId:config.classId,state:'ACTIVE',accountName:customerName,accountId:cardNumber,barcode:{type:'QR_CODE',value:`CLUB:${cardNumber}`},textModulesData:[{id:'comercio',header:'Comercio',body:businessName}]};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const jwt=`${encode({alg:'RS256',typ:'JWT'})}.${encode({iss:config.email,aud:'google',typ:'savetowallet',iat:Math.floor(Date.now()/1000),origins:[origin],payload:{loyaltyObjects:[object]}})}`;
  return `https://pay.google.com/gp/v/save/${jwt}.${sign('RSA-SHA256',Buffer.from(jwt),config.key).toString('base64url')}`;
}
