import { openDatabase } from './database.js';
import { randomUUID as getRandomUUID } from 'node:crypto';
const name=process.argv[2]?.trim();
const slug=process.argv[3]?.trim().toLowerCase();
if (!name || name.length>80 || !slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length>80) {
 console.error('Uso: npm run crear-comercio -- "Nombre del comercio" identificador-del-comercio'); process.exit(1);
}
const db=openDatabase();
if(db.prepare('SELECT 1 FROM businesses WHERE slug=?').get(slug)){console.error('Ya existe un comercio con ese identificador.');process.exit(1);}
const id=getRandomUUID();
db.exec('BEGIN IMMEDIATE');
try {
 db.prepare('INSERT INTO businesses(id,name,slug) VALUES (?,?,?)').run(id,name,slug);
 db.prepare('INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES (?,?,?,?,?,?)').run(getRandomUUID(),id,'Programa inicial',8,0,'Beneficio a definir por el comercio');
 db.exec('COMMIT');
} catch(e) {db.exec('ROLLBACK');throw e;}
console.log(`Comercio creado: ${name}. Habilitá su cuenta con npm run negocio -- correo@ejemplo.com ${slug}`);
db.close();
