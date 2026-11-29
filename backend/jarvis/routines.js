import db from '../config/db.js';
import { ensure,inputText,positiveId } from './policy.js';

const fields='id,name,kind,minutes,enabled,next_run_at,last_run_at,last_result';
const roles="('ADMIN','SUPERVISOR','AGENTE','LEGAL','FINANCIERO','RECLUTADOR')";
export const schedulerEnabled=()=>process.env.JARVIS_SCHEDULER_ENABLED==='true';
export async function list(userId) {
  return db.query('SELECT '+fields+' FROM jarvis_routines WHERE user_id=$1 ORDER BY id',[userId]);
}
export async function save(userId,input,id) {
  const name=inputText(input.name,80);
  ensure(['pqrs.pending','pqrs.sla'].includes(input.kind),400,'Tipo de rutina inválido.');
  ensure(Number.isInteger(input.minutes) && input.minutes>=15 && input.minutes<=10080,400,'Frecuencia inválida.');
  ensure(typeof input.enabled==='boolean',400,'Selecciona un estado para la rutina.');
  ensure(!input.enabled || input.confirmed===true,409,'Confirma la autorización para la rutina.');
  const params=[userId,name,input.kind,input.minutes,input.enabled];
  const sql=id ? `UPDATE jarvis_routines SET name=$2,kind=$3,minutes=$4,enabled=$5,next_run_at=now()+$4*interval '1 minute'
    WHERE id=$6 AND user_id=$1 RETURNING ${fields}` : `INSERT INTO jarvis_routines(user_id,name,kind,minutes,enabled,next_run_at)
    SELECT $1,$2,$3,$4,$5,now()+$4::int*interval '1 minute'
    WHERE (SELECT count(*) FROM jarvis_routines WHERE user_id=$1)<32 RETURNING ${fields}`;
  if(id)params.push(positiveId(id));
  const [row]=await db.query(sql,params);
  ensure(row,id?404:429,id?'Rutina no encontrada.':'Límite de rutinas alcanzado.');
  return row;
}
export async function remove(userId,id,input) {
  ensure(input?.confirmed===true,409,'Confirma la eliminación de esta rutina.');
  const rows=await db.query('DELETE FROM jarvis_routines WHERE id=$1 AND user_id=$2 RETURNING id',[positiveId(id),userId]);
  ensure(rows.length,404,'Rutina no encontrada.');
}
export async function history(userId,id) {
  return db.query(`SELECT h.id,h.result,h.created_at FROM jarvis_routine_runs h JOIN jarvis_routines r ON h.routine_id=r.id
    WHERE r.user_id=$1 AND r.id=$2 ORDER BY h.id DESC LIMIT 50`,[userId,positiveId(id)]);
}
// Acquire the routine, recheck authorization, read business data and save the receipt in one transaction.
// Competing workers skip claims already held by another transaction.
export async function execute(id=null,userId=null) {
  const manual=id!==null;
  const condition=manual?'r.id=$1 AND r.user_id=$2':'r.enabled AND r.next_run_at<=now()';
  const rows=await db.query(`WITH candidate AS (
    SELECT r.id,r.kind,r.minutes,u.rol,
      CASE u.rol WHEN 'LEGAL' THEN 'Legal' WHEN 'FINANCIERO' THEN 'Financiero' WHEN 'RECLUTADOR' THEN 'Recursos Humanos' ELSE u.departamento END dept
    FROM jarvis_routines r JOIN usuarios u ON u.id=r.user_id WHERE ${condition} AND u.rol IN ${roles}
    ORDER BY r.next_run_at,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
  ), summary AS (
    SELECT c.id,c.minutes,jsonb_build_object('kind',c.kind,'count',(
      SELECT count(*) FROM pqrs_solicitudes s WHERE (c.rol='ADMIN' OR s.departamento=c.dept)
      AND upper(s.estado) NOT IN ('RESUELTO','CERRADO','CANCELADO')
      AND (c.kind='pqrs.pending' OR s.sla_fecha_limite<=now()+interval '24 hours')
    )) AS result FROM candidate c
  ), saved AS (
    UPDATE jarvis_routines r SET last_run_at=now(),last_result=s.result,next_run_at=now()+s.minutes*interval '1 minute'
    FROM summary s WHERE r.id=s.id RETURNING r.id,r.last_result
  ) INSERT INTO jarvis_routine_runs(routine_id,result) SELECT id,last_result FROM saved RETURNING id,result,created_at`,manual?[positiveId(id),userId]:[]);
  if(manual)ensure(rows.length,404,'Rutina no disponible o ya en ejecución.');
  return rows[0];
}
export function startRoutineScheduler() {
  if(!schedulerEnabled())return ()=>{};
  let busy=false;
  const timer=setInterval(async()=>{
    if(busy)return;
    busy=true;
    try {for(let i=0;i<8;i++){if(!await execute())break;}}
    catch {console.warn('[JARVIS] No se pudo ejecutar la revisión de rutinas.');}
    finally {busy=false;}
  },30000);
  timer.unref();
  return ()=>clearInterval(timer);
}
