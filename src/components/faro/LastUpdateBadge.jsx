// components/faro/LastUpdateBadge.jsx
// =========================================================================
// Chip "Última actualización SAP" para el encabezado de cada Faro.
// Server Component (sin estado): recibe lo que devolvió fetchLastFaroUpdate.
//   • Verde/gris  → dato de los últimos 7 días
//   • Ámbar       → más de 7 días sin cargar SAP (el faro puede estar viejo)
// =========================================================================

import { formatFaroUpdate, ageText, ageDays } from '@/lib/faroUpdates';

const STALE_DAYS = 7;

export default function LastUpdateBadge({ update }) {
  const ready = update?.ready;
  const last = update?.last;

  if (!ready) {
    return (
      <div className="text-[12px] text-neutral-400 border border-dashed border-neutral-300 rounded-lg px-3 py-2">
        Última actualización: sin registro (falta correr faro_actualizaciones.sql)
      </div>
    );
  }

  if (!last) {
    return (
      <div className="text-[12px] text-neutral-500 border border-neutral-200 bg-white rounded-lg px-3 py-2">
        Última actualización: se mostrará después de la próxima carga SAP
      </div>
    );
  }

  const stale = (ageDays(last.actualizado_en) ?? 0) > STALE_DAYS;

  return (
    <div
      className={`rounded-lg px-3 py-2 border text-right ${
        stale
          ? 'bg-brand-amberSoft border-brand-amber/50'
          : 'bg-white border-neutral-200'
      }`}
      title={`Origen: ${last.origen || '—'} · ${last.filas_sincronizadas ?? '—'} OTs sincronizadas`}
    >
      <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
        Última actualización SAP
      </div>
      <div className="text-[13px] font-semibold text-neutral-800">
        {formatFaroUpdate(last.actualizado_en)}
      </div>
      <div className={`text-[11px] ${stale ? 'text-amber-700 font-semibold' : 'text-neutral-500'}`}>
        {ageText(last.actualizado_en)}
        {stale && ' · conviene cargar el IW37N'}
      </div>
    </div>
  );
}
