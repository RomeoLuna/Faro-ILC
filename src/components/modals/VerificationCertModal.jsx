'use client';
// components/modals/VerificationCertModal.jsx
// =========================================================================
// VERIFICATION CERT MODAL — tercer tipo de certificado, junto a
// "Calibración interna" y "Registrar externo".
// -------------------------------------------------------------------------
// A diferencia de la calibración (una sola variable, 9 puntos), aquí se
// verifican N ≥ 3 elementos DISTINTOS del equipo, cada uno con su propio
// tipo de variable física y unidad — pueden ser todas distintas entre sí
// (ej. un elemento en °C, otro en PSI, otro en pH).
//
// Reutiliza el mismo catálogo de supervisores + fallback de firma que
// CalibrationModal.jsx (ver comentario ahí sobre el bug de firmas
// faltantes en la tabla `supervisores`), para no reintroducir ese
// problema en un flujo nuevo.
// =========================================================================

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useUser, useCanSignCalibration } from '@/components/auth/UserProvider';
import { SENSOR_TYPES, getUnitsForSensor, getDefaultVerifyTolerance } from '@/lib/sensors';
import { evaluarElementoVerificacion, resultadoVerificacion } from '@/lib/calibration';
import { SUPERVISORS as HARDCODED_SUPERVISORS } from '@/lib/supervisors';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { saveVerification } from './actions';
import { generateAndDownloadVerification } from '@/lib/pdf-download';

const inputCls = 'w-full border border-neutral-300 rounded-md px-2 py-1.5 text-[12.5px] outline-none focus:ring-2 focus:ring-brand-amber disabled:bg-neutral-100';

const MIN_ELEMENTS = 1; // el usuario pidió que baste con al menos 1 elemento completo

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Mismo helper que CalibrationModal.jsx: la fecha elegida por el usuario
// (solo día) + la hora real del momento de generar el PDF.
function performedAtIso(dateOnlyStr) {
  const now = new Date();
  if (!dateOnlyStr) return now.toISOString();
  const [y, m, d] = dateOnlyStr.split('-').map(Number);
  if (!y || !m || !d) return now.toISOString();
  const combined = new Date(now);
  combined.setFullYear(y, m - 1, d);
  return combined.toISOString();
}

function emptyElement() {
  // Sprint 53: referencia (valor patrón) + tolerancia (±% de la referencia)
  return { nombre: '', tipo: '', unidad: '', valor: '', referencia: '', tolerancia: '', observacion: '' };
}

export default function VerificationCertModal() {
  const router = useRouter();

  const [open, setOpen]         = useState(false);
  const [position, setPosition] = useState(null);
  const [sapWo, setSapWo]       = useState('');
  const [technicianName, setTechnicianName] = useState('');
  const [performedAt, setPerformedAt] = useState(todayIso());
  const [elements, setElements] = useState([emptyElement(), emptyElement(), emptyElement()]);
  const [comment, setComment]   = useState('');

  const [supervisorId, setSupervisorId] = useState('');
  const [supervisorsDB, setSupervisorsDB] = useState(HARDCODED_SUPERVISORS);

  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState(null);
  const [, startTransition]   = useTransition();

  const canSign     = useCanSignCalibration();
  const { profile } = useUser() || {};

  // Modo: 'linked' = ligado a una POS real | 'standalone' = independiente
  const [mode, setMode] = useState('linked');

  useEffect(() => {
    function handler(e) {
      const p = e.detail;
      setMode('linked');
      setPosition(p);
      setSapWo(p.sap_open_wo || p.noti_wo || '');
      setTechnicianName('');
      setPerformedAt(todayIso());
      setElements([emptyElement(), emptyElement(), emptyElement()]);
      setComment('');
      setSupervisorId('');
      setError(null);
      setOpen(true);
    }
    window.addEventListener('open:verification-cert', handler);
    return () => window.removeEventListener('open:verification-cert', handler);
  }, []);

  // Modo standalone: sin POS real, solo genera PDF sin guardar en Supabase
  useEffect(() => {
    function handler() {
      setMode('standalone');
      setPosition({ id: null, pos_mtto: '', equipment_name: '', description: '', area_name: '' });
      setSapWo('');
      setTechnicianName('');
      setPerformedAt(todayIso());
      setElements([emptyElement(), emptyElement(), emptyElement()]);
      setComment('');
      setSupervisorId('');
      setError(null);
      setOpen(true);
    }
    window.addEventListener('open:verification-standalone', handler);
    return () => window.removeEventListener('open:verification-standalone', handler);
  }, []);

  // Mismo fetch + fallback de firma que CalibrationModal.jsx (ver ese
  // archivo para el detalle del bug que esto evita).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data, error: err } = await supabase
        .from('supervisores')
        .select('id, slug, name, role, signature')
        .eq('active', true)
        .order('name', { ascending: true });
      if (cancelled) return;
      if (err || !data || data.length === 0) {
        setSupervisorsDB(HARDCODED_SUPERVISORS);
      } else {
        const merged = data.map((row) => {
          if (row.signature) return row;
          const fallback =
            HARDCODED_SUPERVISORS.find((h) => h.id === row.slug) ||
            HARDCODED_SUPERVISORS.find((h) => h.name === row.name);
          return fallback ? { ...row, signature: fallback.signature } : row;
        });
        setSupervisorsDB(merged);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  if (!open || !position) return null;

  const supervisor = supervisorsDB.find((s) => s.id === supervisorId) || null;

  function updateElement(i, field, value) {
    setElements((prev) => {
      const next = [...prev];
      const row = { ...next[i], [field]: value };
      // Al cambiar el tipo de variable física, resetea la unidad si ya no
      // es válida para el nuevo tipo (igual que hace Calibración).
      if (field === 'tipo') {
        const validUnits = getUnitsForSensor(value);
        if (!validUnits.includes(row.unidad)) row.unidad = validUnits[0] || '';
        // Sprint 53: tolerancia sugerida del tipo
        row.tolerancia = String(getDefaultVerifyTolerance(value));
      }
      next[i] = row;
      return next;
    });
  }

  function addElement() {
    setElements((prev) => [...prev, emptyElement()]);
  }

  function removeElement(i) {
    setElements((prev) => {
      if (prev.length <= MIN_ELEMENTS) return prev; // nunca bajar del mínimo
      return prev.filter((_, idx) => idx !== i);
    });
  }

  const completeCount = elements.filter(
    (e) => e.nombre.trim() && e.tipo && e.valor !== ''
  ).length;

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);

    // En modo independiente no hay POS real: el nombre del equipo es lo
    // mínimo que necesita el PDF para identificar qué se verificó.
    if (mode === 'standalone' && !position.equipment_name?.trim()) {
      setError('Ingresa el nombre del equipo para el certificado.');
      return;
    }
    if (!technicianName.trim()) {
      setError('El nombre del técnico responsable es obligatorio.');
      return;
    }
    if (!supervisor) {
      setError('Selecciona un supervisor que apruebe.');
      return;
    }
    if (completeCount < MIN_ELEMENTS) {
      setError(`Completa al menos ${MIN_ELEMENTS} elementos (nombre, tipo y valor).`);
      return;
    }

    // ═ Modo standalone: solo genera PDF, no guarda en Supabase ═══════════
    if (mode === 'standalone') {
      setSaving(true);
      try {
        await generateAndDownloadVerification({
          position: {
            pos_mtto:       position.pos_mtto?.trim() || '—',
            equipment_name: position.equipment_name.trim(),
            description:    position.description || '',
            area_name:      position.area_name?.trim() || '',
          },
          form: { sap_wo: sapWo.trim(), observations: comment.trim() || null },
          elements: elements
            .filter((e) => e.nombre.trim() && e.tipo && e.valor !== '')
            .map(evaluarElementoVerificacion),
          technician: { name: technicianName.trim(), role: 'Técnico de Mantenimiento' },
          supervisor: { name: supervisor.name, role: supervisor.role, signature: supervisor.signature },
          performedAt: performedAtIso(performedAt),
        });
        setOpen(false);
        window.dispatchEvent(new CustomEvent('toast:success', {
          detail: { message: 'PDF de verificación generado. No se guardó en el sistema.' },
        }));
      } catch (err) {
        console.error('[VerificationCertModal standalone] error:', err);
        setError('No se pudo generar el PDF. Intentá de nuevo.');
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      const res = await saveVerification({
        position_id:          position.id,
        sap_wo:                sapWo || null,
        technician_name:       technicianName.trim(),
        supervisor_name:       supervisor.name,
        supervisor_role:       supervisor.role,
        supervisor_signature:  supervisor.signature,
        supervisor_id:         supervisor.id,
        performed_at:          performedAt,
        observations:          comment.trim() || null,
        elements,
      });

      if (!res.ok) {
        setError(res.error);
        setSaving(false);
        return;
      }

      await generateAndDownloadVerification({
        position: {
          pos_mtto:       position.pos_mtto,
          equipment_name: position.equipment_name,
          description:    position.description,
          area_name:      position.area_name,
        },
        form: { sap_wo: sapWo, observations: comment.trim() || null },
        elements: res.elements,
        technician: { name: technicianName.trim(), role: 'Técnico de Mantenimiento' },
        supervisor: { name: supervisor.name, role: supervisor.role, signature: supervisor.signature },
        performedAt: performedAtIso(performedAt),
      });

      setOpen(false);
      startTransition(() => router.refresh());
    } catch (err) {
      console.error('[VerificationCertModal] error:', err);
      setError('Ocurrió un error inesperado al guardar la verificación.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-6"
      onClick={(e) => { if (e.target === e.currentTarget && !saving) setOpen(false); }}
    >
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[94vh] overflow-hidden shadow-pop border-t-4 border-brand-amber flex flex-col">

        <div className="px-6 py-4 border-b border-neutral-200 flex items-start justify-between">
          <div>
            <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold uppercase tracking-wider ${
              mode === 'standalone'
                ? 'bg-brand-amberSoft text-amber-700'
                : 'bg-brand-ink text-brand-amber'
            }`}>
              {mode === 'standalone' ? 'Verificación independiente' : 'Verificación'}
            </span>
            <div className="text-[18px] font-bold mt-1">Certificado de verificación</div>
            {mode === 'standalone' ? (
              <div className="text-[12.5px] text-neutral-500">Modo independiente — solo genera el PDF, no se guarda en el sistema</div>
            ) : (
              <div className="text-[12.5px] text-neutral-500">
                POS <span className="font-mono">{position.pos_mtto}</span> · {position.equipment_name}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={saving}
            className="text-neutral-400 hover:text-neutral-900 text-xl px-2 py-1 rounded-md hover:bg-neutral-100 disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        <form onSubmit={onSubmit} className="px-6 py-5 overflow-y-auto space-y-5 flex-1">

          {!canSign && (
            <div className="flex gap-3 p-3.5 rounded-lg bg-brand-warnSoft border-l-4 border-brand-warn">
              <div className="text-[12.5px] text-amber-900 leading-snug">
                <strong>Modo lectura:</strong> tu rol ({profile?.role}) no permite registrar verificaciones.
              </div>
            </div>
          )}

          {/* Campos de equipo editables en modo standalone */}
          {mode === 'standalone' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-brand-amberSoft/30 border border-brand-amber/40">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">POS MTTO (opcional)</label>
                <input value={position.pos_mtto} onChange={(e) => setPosition((p) => ({ ...p, pos_mtto: e.target.value }))} disabled={!canSign}
                  placeholder="Ej. Sin POS"
                  className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber bg-white disabled:bg-neutral-100" />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">Equipo *</label>
                <input value={position.equipment_name} onChange={(e) => setPosition((p) => ({ ...p, equipment_name: e.target.value }))} disabled={!canSign}
                  placeholder="Nombre del equipo"
                  className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber bg-white disabled:bg-neutral-100" />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">Área (opcional)</label>
                <input value={position.area_name} onChange={(e) => setPosition((p) => ({ ...p, area_name: e.target.value }))} disabled={!canSign}
                  placeholder="Ej. Envasado"
                  className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber bg-white disabled:bg-neutral-100" />
              </div>
            </div>
          )}

          <div className="flex gap-3 p-3.5 rounded-lg bg-brand-amberSoft border-l-4 border-brand-amber">
            <div className="text-[12.5px] text-amber-900 leading-snug">
              Usa este flujo cuando se verifican <strong>varios elementos distintos del equipo</strong> (pueden
              ser de tipos de variable física diferentes) en vez de calibrar una sola variable con 9 puntos.
              Se necesitan al menos <strong>{MIN_ELEMENTS} elementos</strong> completos.
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
                Orden de trabajo (SAP)
              </label>
              <input value={sapWo} onChange={(e) => setSapWo(e.target.value)} disabled={!canSign}
                placeholder="Ej. 9436384"
                className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber disabled:bg-neutral-100" />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
                Técnico responsable *
              </label>
              <input value={technicianName} onChange={(e) => setTechnicianName(e.target.value)} disabled={!canSign}
                placeholder="Nombre completo"
                className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber disabled:bg-neutral-100" />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
                Fecha de verificación *
              </label>
              <input type="date" value={performedAt} max={todayIso()} disabled={!canSign}
                onChange={(e) => setPerformedAt(e.target.value)}
                className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber disabled:bg-neutral-100" />
              <div className="mt-1 text-[10.5px] text-neutral-400">
                Auto-llenado con hoy. Editable si la verificación fue otro día.
              </div>
            </div>
          </div>

          {/* ── Elementos verificados ── */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                Elementos verificados * ({completeCount}/{elements.length} completos, mínimo {MIN_ELEMENTS})
              </label>
              <button type="button" onClick={addElement} disabled={!canSign}
                className="text-[11.5px] font-bold text-amber-700 hover:underline disabled:opacity-40">
                + Agregar elemento
              </button>
            </div>

            <div className="space-y-2">
              {elements.map((el, i) => {
                const units = getUnitsForSensor(el.tipo);
                const ev = evaluarElementoVerificacion(el);   // Sprint 53
                return (
                  <div key={i} className="grid grid-cols-12 gap-2 items-start bg-neutral-50 border border-neutral-200 rounded-lg p-2.5">
                    <div className="col-span-3">
                      <input
                        value={el.nombre}
                        onChange={(e) => updateElement(i, 'nombre', e.target.value)}
                        placeholder="Elemento (ej. Manómetro línea 2)"
                        disabled={!canSign}
                        className={inputCls}
                      />
                    </div>
                    <div className="col-span-2">
                      <select
                        value={el.tipo}
                        onChange={(e) => updateElement(i, 'tipo', e.target.value)}
                        disabled={!canSign}
                        className={inputCls}
                      >
                        <option value="">— Tipo —</option>
                        {SENSOR_TYPES.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-1">
                      <select
                        value={el.unidad}
                        onChange={(e) => updateElement(i, 'unidad', e.target.value)}
                        disabled={!canSign || !el.tipo}
                        className={inputCls}
                      >
                        {units.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                    <div className="col-span-1">
                      <input
                        type="number"
                        step="0.001"
                        value={el.valor}
                        onChange={(e) => updateElement(i, 'valor', e.target.value)}
                        placeholder="Lectura"
                        title="Lectura del equipo"
                        disabled={!canSign}
                        className={inputCls}
                      />
                    </div>
                    <div className="col-span-1">
                      <input
                        type="number"
                        step="0.001"
                        value={el.referencia}
                        onChange={(e) => updateElement(i, 'referencia', e.target.value)}
                        placeholder="Ref."
                        title="Valor de referencia (patrón). Opcional: sin referencia no se evalúa PASS/FAIL."
                        disabled={!canSign}
                        className={inputCls}
                      />
                    </div>
                    <div className="col-span-1">
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        value={el.tolerancia}
                        onChange={(e) => updateElement(i, 'tolerancia', e.target.value)}
                        placeholder={el.tipo ? `±${getDefaultVerifyTolerance(el.tipo)}` : '±%'}
                        title="Tolerancia ±% del valor de referencia"
                        disabled={!canSign}
                        className={inputCls}
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        value={el.observacion}
                        onChange={(e) => updateElement(i, 'observacion', e.target.value)}
                        placeholder="Obs."
                        disabled={!canSign}
                        title={el.observacion}
                        className={inputCls}
                      />
                    </div>
                    <div className="col-span-1 flex items-center justify-end gap-1.5 pt-1">
                      {ev.resultado && (
                        <span
                          title={`Error ${ev.error_pct}% (tolerancia ±${ev.tolerancia}%)`}
                          className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${
                            ev.resultado === 'PASS' ? 'bg-brand-passSoft text-brand-pass' : 'bg-brand-failSoft text-brand-fail'
                          }`}
                        >
                          {ev.resultado}
                        </span>
                      )}
                      {elements.length > MIN_ELEMENTS && (
                        <button type="button" onClick={() => removeElement(i)} disabled={!canSign}
                          className="text-neutral-400 hover:text-brand-fail text-[13px] disabled:opacity-30">
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Sprint 53: criterio de aceptación */}
            {(() => {
              const evals = elements.map(evaluarElementoVerificacion);
              const conCriterio = evals.filter((x) => x.resultado);
              const global = resultadoVerificacion(evals);
              return (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                  <span>
                    Ref. y tolerancia son opcionales: tolerancia = ±% del valor de referencia
                    (sugerida según el tipo). Sin referencia el elemento no se evalúa.
                  </span>
                  {conCriterio.length > 0 && (
                    <span className={`ml-auto font-bold px-2 py-0.5 rounded ${
                      global === 'PASS' ? 'bg-brand-passSoft text-brand-pass' : 'bg-brand-failSoft text-brand-fail'
                    }`}>
                      Resultado: {global}
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
              Comentario general de verificación
            </label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              disabled={!canSign}
              rows={3}
              placeholder="Notas generales sobre la verificación (opcional)"
              className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber disabled:bg-neutral-100 resize-y"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
              Supervisor que aprueba *
            </label>
            <select
              value={supervisorId}
              onChange={(e) => setSupervisorId(e.target.value)}
              disabled={!canSign}
              className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-brand-amber disabled:bg-neutral-100"
            >
              <option value="">— Seleccionar supervisor —</option>
              {supervisorsDB.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            {supervisor && (
              <div className="mt-2 border border-neutral-200 rounded-lg p-3 bg-neutral-50 text-center">
                {supervisor.signature ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={supervisor.signature} alt="Firma" className="h-12 mx-auto object-contain" />
                ) : (
                  <div className="text-[11px] text-brand-fail italic">Firma escaneada pendiente</div>
                )}
                <div className="text-[12.5px] font-bold mt-1">{supervisor.name}</div>
                <div className="text-[11px] text-neutral-500">{supervisor.role}</div>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-brand-failSoft text-brand-fail text-[12.5px] font-semibold">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
            <button type="button" onClick={() => setOpen(false)} disabled={saving}
              className="px-4 py-2 rounded-lg border border-neutral-300 text-[13px] font-semibold hover:bg-neutral-50 disabled:opacity-40">
              Cancelar
            </button>
            <button type="submit" disabled={saving || !canSign}
              className="px-4 py-2 rounded-lg bg-brand-ink text-brand-amber text-[13px] font-bold hover:bg-neutral-800 disabled:opacity-40">
              {saving
                ? (mode === 'standalone' ? 'Generando PDF…' : 'Guardando…')
                : (mode === 'standalone' ? 'Generar y descargar PDF' : 'Guardar y descargar PDF')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
