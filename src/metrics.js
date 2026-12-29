// Indicadores sobre compras registradas en Club. Las fechas se interpretan en horario argentino.
export function businessMetrics(db,businessId,asOf=new Date()) {
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(asOf);
 const data=db.prepare(`WITH activity AS (
  SELECT c.id, COUNT(p.id) AS purchases,
   MIN(date(p.created_at,'-3 hours')) AS first_day,
   MAX(date(p.created_at,'-3 hours')) AS last_day,
   SUM(CASE WHEN date(p.created_at,'-3 hours') BETWEEN date(?,'-29 days') AND ? THEN 1 ELSE 0 END) AS period_purchases,
   SUM(CASE WHEN date(p.created_at,'-3 hours') BETWEEN date(?,'-29 days') AND ? THEN p.amount_minor ELSE 0 END) AS period_total
  FROM cards c LEFT JOIN purchases p ON p.card_id=c.id AND p.business_id=c.business_id AND date(p.created_at,'-3 hours')<=?
  WHERE c.business_id=? AND c.status='active' GROUP BY c.id
 ) SELECT COUNT(*) AS members,
  COALESCE(SUM(period_purchases>0),0) AS active,
  COALESCE(SUM(period_purchases>0 AND purchases>=2),0) AS "returning",
  COALESCE(SUM(first_day BETWEEN date(?,'-29 days') AND ?),0) AS first_time,
  COALESCE(SUM(last_day BETWEEN date(?,'-89 days') AND date(?,'-30 days')),0) AS inactive,
  COALESCE(SUM(period_purchases),0) AS purchases,
  COALESCE(SUM(period_total),0) AS total_minor FROM activity`).get(today,today,today,today,today,businessId,today,today,today,today);
 const daily=db.prepare(`WITH RECURSIVE dates(day) AS (SELECT date(?,'-6 days') UNION ALL SELECT date(day,'+1 day') FROM dates WHERE day<?)
  SELECT dates.day,COUNT(p.id) AS purchases,COALESCE(SUM(p.amount_minor),0) AS total_minor FROM dates LEFT JOIN purchases p ON p.business_id=? AND date(p.created_at,'-3 hours')=dates.day GROUP BY dates.day ORDER BY dates.day`).all(today,today,businessId);
 return {asOf:today,...data,daily};
}
