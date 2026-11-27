// lib/posStatus.js
// =========================================================================
// ESTADO EFECTIVO DE UNA POS — ÚNICA FUENTE DE VERDAD (Sprint 50)
// -------------------------------------------------------------------------
// Lo usan TODOS: tabla del Faro, KPIs, barras de cumplimiento, dona,
// tendencia, Backlog, ficha Info, Etiquetas y la página pública /qr/[id].
// Antes cada pantalla contaba distinto (la tabla aplicaba la regla de
// frecuencia y las barras no), por eso los KPIs decían 6 vencidos y la
// gráfica 0.
//
// REGLA (Sprint 50):
//   1. Si la POS tiene próxima OT programada en SAP (next_sap_date):
//        manda SAP. Vence en esa fecha.
//        • Si además la última NOTI + frecuencia ya pasó, NO se marca
//          vencida: se deja un aviso "frecuencia superada" para revisar
//          la frecuencia configurada o adelantar la OT.
//   2. Si NO hay próxima OT en SAP:
//        vence en última NOTI + frecuencia (frecuencia técnica).
//        • pasada esa fecha → VENCIDO (frecuencia)
//        • dentro de 7 días → PROXIMO_7
//   3. Sin próxima OT ni frecuencia/NOTI → se respeta la vista.
//
// Los días se calculan con la fecha de HOY en El Salvador, igual en el
// servidor (Netlify corre en UTC) y en el navegador.
//
// Sin 'use client': sirve en Server y Client Components.
// =========================================================================

const TZ = 'America/El_Salvador';
const DAY_MS = 86400000;
export const PROXIMO_DIAS = 7;
const MESES_ABR = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function parseLocalDate(iso) {
  if (!iso) return null;
  let d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) {
    const [y, m, day] = String(iso).split('-').map(Number);
    d = new Date(y, m - 1, day);
  } else {
    d = new Date(iso);
  }
  return isNaN(d.getTime()) ? null : d;
}

// ─── Fechas como "número de día" (sin horas ni zona horaria) ────────────
function ymdParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function dayNumber(y, m, d) {
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

function dayNumberFromIso(iso) {
  const p = ymdParts(iso);
  return p ? dayNumber(p[0], p[1], p[2]) : null;
}

/** Hoy (El Salvador) como número de día. */
export function todayDayNumber() {
  const s = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  return dayNumberFromIso(s);
}

/** Suma meses respetando fin de mes (31 Ago + 6M = 28/29 Feb). */
function addMonthsIso(iso, months) {
  const p = ymdParts(iso);
  const n = Number(months);
  if (!p || !Number.isFinite(n) || n <= 0) return null;
  const total = p[0] * 12 + (p[1] - 1) + n;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d = Math.min(p[2], last);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "02 Nov 2026" */
export function formatShortDate(iso) {
  const p = ymdParts(iso);
  if (!p) return '—';
  return `${String(p[2]).padStart(2, '0')} ${MESES_ABR[p[1] - 1]} ${p[0]}`;
}

/** Fecha (ISO) en que vence la frecuencia técnica: última NOTI + N meses. */
export function freqDueIso(lastNotiDate, frequencyMonths) {
  return addMonthsIso(lastNotiDate, frequencyMonths);
}

/** Igual que freqDueIso pero como Date local (compatibilidad). */
export function freqDueDate(lastNotiDate, frequencyMonths) {
  const iso = freqDueIso(lastNotiDate, frequencyMonths);
  return iso ? parseLocalDate(iso) : null;
}

export function isFreqOverdue(lastNotiDate, frequencyMonths) {
  const iso = freqDueIso(lastNotiDate, frequencyMonths);
  if (!iso) return false;
  return dayNumberFromIso(iso) < todayDayNumber();
}

/**
 * Calcula el estado efectivo de la POS.
 * @param {object} p fila de maintenance_positions_view
 * @returns {{
 *   key: 'VENCIDO'|'PROXIMO_7'|'VIGENTE'|'NUNCA_CALIBRADO'|string,
 *   source: 'sap'|'frecuencia'|'vista',
 *   dueIso: string|null,     // fecha en que vence (la que manda)
 *   days: number|null,       // días hasta dueIso (negativo = atraso)
 *   freqDueIso: string|null, // última NOTI + frecuencia
 *   freqExceeded: boolean,   // frecuencia superada pero SAP tiene OT futura
 * }}
 */
export function computeFaroStatus(p, today = todayDayNumber()) {
  const viewStatus = p?._viewStatus ?? p?.status ?? null;
  const fDue = freqDueIso(p?.last_noti_date, p?.frequency_months);
  const fDays = fDue ? dayNumberFromIso(fDue) - today : null;
  const sapDay = dayNumberFromIso(p?.next_sap_date);

  // 1) Hay próxima OT en SAP → manda SAP
  if (sapDay != null) {
    const days = sapDay - today;
    let key;
    if (days < 0 || viewStatus === 'VENCIDO') key = 'VENCIDO';
    else if (days <= PROXIMO_DIAS || viewStatus === 'PROXIMO_7') key = 'PROXIMO_7';
    else key = 'VIGENTE';
    return {
      key, source: 'sap',
      dueIso: String(p.next_sap_date).slice(0, 10),
      days,
      freqDueIso: fDue,
      freqExceeded: fDays != null && fDays < 0,
    };
  }

  // 2) Sin próxima OT → frecuencia técnica
  if (fDue) {
    const key = fDays < 0 ? 'VENCIDO' : fDays <= PROXIMO_DIAS ? 'PROXIMO_7' : 'VIGENTE';
    return { key, source: 'frecuencia', dueIso: fDue, days: fDays, freqDueIso: fDue, freqExceeded: false };
  }

  // 3) Sin datos para calcular → lo que diga la vista
  return { key: viewStatus, source: 'vista', dueIso: null, days: null, freqDueIso: null, freqExceeded: false };
}

/**
 * Agrega a la fila el estado efectivo. `status` queda con el estado del
 * Faro (para filtros/gráficas) y `_viewStatus` guarda el de la vista.
 * Es idempotente: si ya viene enriquecida, no la recalcula.
 */
export function withFaroStatus(p, today = todayDayNumber()) {
  if (!p || p._faro) return p;
  const st = computeFaroStatus(p, today);
  return { ...p, _viewStatus: p.status, _faro: st, status: st.key };
}

export function withFaroStatusAll(rows) {
  const today = todayDayNumber();
  return (rows || []).map((p) => withFaroStatus(p, today));
}

/** "Vencido hace 5 días" / "Vence hoy" / "Vence en 3 días". */
export function daysText(days) {
  if (days == null) return null;
  if (days < 0) {
    const n = Math.abs(days);
    return `Vencido hace ${n} ${n === 1 ? 'día' : 'días'}`;
  }
  if (days === 0) return 'Vence hoy';
  return `Vence en ${days} ${days === 1 ? 'día' : 'días'}`;
}

/**
 * Devuelve el estado efectivo + textos y tono listos para pintar.
 * @param {object|null} pos  fila de maintenance_positions_view
 */
export function describePosStatus(pos) {
  if (!pos) {
    return { key: 'SIN_DATOS', label: 'Sin datos', tone: 'neutral', hint: null, freqOverdue: false, days: null };
  }
  const st = pos._faro || computeFaroStatus(pos);
  const freqOverdue = st.key === 'VENCIDO' && st.source === 'frecuencia';
  const hint = daysText(st.days);

  switch (st.key) {
    case 'VENCIDO':
      return {
        key: st.key, tone: 'fail', freqOverdue, days: st.days,
        label: freqOverdue ? 'Vencido (frecuencia)' : 'Vencido',
        hint: freqOverdue
          ? `${hint} · última NOTI + frecuencia (${formatShortDate(st.dueIso)})`
          : hint,
      };
    case 'PROXIMO_7':
      return { key: st.key, tone: 'warn', freqOverdue, days: st.days, label: 'Próximo a vencer', hint };
    case 'VIGENTE':
    case 'NUNCA_CALIBRADO': // Sprint 41: sin OT abierta = al día
      return { key: st.key, tone: 'pass', freqOverdue, days: st.days, label: 'Vigente', hint };
    default:
      return { key: st.key || 'PENDIENTE', label: 'Pendiente', tone: 'neutral', hint: null, freqOverdue, days: null };
  }
}

/** Clases Tailwind por tono (paleta de la app). */
export const STATUS_TONE_CLASSES = {
  pass:    { chip: 'bg-brand-passSoft text-brand-pass border-brand-pass/30', dot: 'bg-brand-pass' },
  warn:    { chip: 'bg-brand-warnSoft text-amber-700 border-brand-warn/30',  dot: 'bg-brand-warn' },
  fail:    { chip: 'bg-brand-failSoft text-brand-fail border-brand-fail/30', dot: 'bg-brand-fail' },
  neutral: { chip: 'bg-neutral-100 text-neutral-600 border-neutral-300',     dot: 'bg-neutral-400' },
};
