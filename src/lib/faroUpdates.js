// lib/faroUpdates.js
// =========================================================================
// ÚLTIMA ACTUALIZACIÓN DEL FARO
// -------------------------------------------------------------------------
// Cada vez que se cargan OTs de SAP a sap_work_orders (Administración →
// Sincronizar IW37N, o Herramientas CSV → paso 3) se registra una fila en
// la tabla `faro_actualizaciones`. Los tres Faros (Envasado, Ingeniería,
// Calidad) leen la fila más reciente y la muestran en el encabezado.
//
// La tabla se crea con supabase/faro_actualizaciones.sql. Si todavía no
// existe, nada se rompe: la carga SAP sigue igual y el encabezado muestra
// un aviso discreto.
//
// Sin 'use client': se usa tanto en Server Components como en Client
// Components (cada uno pasa su propio cliente Supabase).
// =========================================================================

const TABLE = 'faro_actualizaciones';
const TZ = 'America/El_Salvador';

/**
 * Registra una carga SAP. Nunca lanza: si falla, sólo deja un warning,
 * porque las OTs ya se guardaron y eso es lo importante.
 * @param {object} supabase  cliente Supabase (browser)
 * @param {{ origen: string, filas: number, borradas?: number }} info
 */
export async function logFaroUpdate(supabase, { origen, filas, borradas = 0 }) {
  try {
    const { error } = await supabase.from(TABLE).insert({
      origen,
      filas_sincronizadas: filas ?? null,
      filas_borradas: borradas ?? 0,
    });
    if (error) console.warn('[faroUpdates] no se pudo registrar la actualización:', error.message);
  } catch (e) {
    console.warn('[faroUpdates] excepción registrando la actualización:', e?.message);
  }
}

/**
 * Lee la actualización más reciente.
 * @returns {Promise<{ ready: boolean, last: object|null }>}
 *   ready=false → la tabla aún no existe (falta correr el SQL).
 */
export async function fetchLastFaroUpdate(supabase) {
  try {
    const { data, error } = await supabase
      .from(TABLE)
      .select('actualizado_en, origen, filas_sincronizadas, filas_borradas')
      .order('actualizado_en', { ascending: false })
      .limit(1);
    if (error) {
      console.warn('[faroUpdates] lectura:', error.message);
      return { ready: false, last: null };
    }
    return { ready: true, last: data?.[0] || null };
  } catch (e) {
    return { ready: false, last: null };
  }
}

/** "vie 13 nov 2026, 2:35 p. m." en hora de El Salvador. */
export function formatFaroUpdate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-SV', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

/** "hace 5 min" / "hace 3 h" / "hace 2 días". */
export function ageText(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.round(h / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

/** Días transcurridos (para colorear el aviso si el dato está viejo). */
export function ageDays(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return (Date.now() - d.getTime()) / 86400000;
}
