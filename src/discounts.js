// Solo se interpreta el formato inequívoco; los textos libres no se convierten en dinero.
export function discountPercent(text) {
 const match=String(text).trim().match(/^(\d{1,2})\s*%\s*(?:de\s+)?descuento[.!]?$/i);
 if(!match)return null;
 const value=Number(match[1]);return value>=1&&value<=99?value:null;
}
export function discountAmount(amountMinor,percent){return Math.round(amountMinor*percent/100);}
