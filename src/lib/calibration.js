// lib/calibration.js
// =========================================================================
// LÓGICA DE CÁLCULO DE CALIBRACIÓN (portada de v4)
// -------------------------------------------------------------------------
// Funciones puras + constantes que cualquier componente puede importar.
// No depende del DOM ni de React, por lo que es testeable en aislamiento.
// =========================================================================

import { getDefaultVerifyTolerance } from './sensors';

/** Span del lazo de corriente (4-20 mA → 16 mA). */
export const SPAN_LOOP = 16;

/** Tolerancia por defecto (±%) — la app puede sobreescribirla por POS. */
export const TOLERANCIA_DEFAULT = 0.5;

/** Categorías de sensores soportadas (con sus unidades válidas). */
export const SENSORES = {
  Temperatura:   ['ºC', 'ºF'],
  Presión:       ['PSI', 'bar', 'mbar'],
  Conductividad: ['µS', 'mS'],
  Oxígeno:       ['ppm'],
  Turbidez:      ['EBC (25º)', 'EBC (90º)'],
  CO2:           ['ppm'],
  Alcohol:       ['º Platos'],
  'pH/ORP':      ['pH'],
};

/**
 * Sprint 42: generador dinámico de puntos.
 *
 * N = cantidad de puntos "canónicos" antes del pico.
 * Genera N-1 pasos de subida + 1 pico + N-1 pasos de bajada.
 *
 *   N=2 → [0, 100, 0]                              (3 filas)
 *   N=3 → [0, 50, 100, 50, 0]                      (5 filas)
 *   N=4 → [0, 33.33, 66.67, 100, 66.67, 33.33, 0]  (7 filas)
 *   N=5 → [0, 25, 50, 75, 100, 75, 50, 25, 0]      (9 filas — default histórico)
 */
export function buildPuntos(N) {
  const n = Math.max(2, Math.min(5, Number(N) || 5));
  const puntos = [];

  // Subida (excluye el pico)
  for (let i = 0; i < n - 1; i++) {
    const pct = (i / (n - 1)) * 100;
    puntos.push({
      pct,
      nominal_ma: 4 + (pct / 100) * 16,
      fase: 'Subida',
    });
  }
  // Pico máximo
  puntos.push({ pct: 100, nominal_ma: 20, fase: 'Pico Máx' });
  // Bajada (espejo de subida)
  for (let i = n - 2; i >= 0; i--) {
    const pct = (i / (n - 1)) * 100;
    puntos.push({
      pct,
      nominal_ma: 4 + (pct / 100) * 16,
      fase: 'Bajada',
    });
  }

  return puntos;
}

/** Los 9 puntos canónicos (N=5, para backward compat). */
export const PUNTOS = buildPuntos(5);

/** Cantidades válidas de puntos "canónicos" que el técnico puede elegir. */
export const PUNTOS_N_OPTIONS = [
  { value: 2, label: '2 puntos (3 filas)' },
  { value: 3, label: '3 puntos (5 filas)' },
  { value: 4, label: '4 puntos (7 filas)' },
  { value: 5, label: '5 puntos (9 filas) — completo' },
];

/**
 * Convierte un valor físico a mA dado un rango lineal.
 * Ej.: valor=5, min=0, max=10 → 12 mA
 * @returns {number|null}
 */
export function fisicoToMa(valor, min, max) {
  const v = Number(valor);
  const mn = Number(min);
  const mx = Number(max);
  if (!Number.isFinite(v) || !Number.isFinite(mn) || !Number.isFinite(mx) || mx - mn === 0) {
    return null;
  }
  return 4 + ((v - mn) / (mx - mn)) * SPAN_LOOP;
}

/**
 * Inversa: mA → unidad física.
 * Ej.: ma=12, min=0, max=10 → 5
 * @returns {number|null}
 */
export function maToFisico(ma, min, max) {
  const m = Number(ma);
  const mn = Number(min);
  const mx = Number(max);
  if (!Number.isFinite(m) || !Number.isFinite(mn) || !Number.isFinite(mx)) {
    return null;
  }
  return mn + (mx - mn) * ((m - 4) / SPAN_LOOP);
}

/**
 * Calcula el error porcentual de lazo + resuelve PASS/FAIL.
 *
 * Devuelve también `maComputed` (el mA que efectivamente se usó para
 * comparar contra el nominal). Esto es CRÍTICO en modo 'fisico', porque
 * la UI necesita mostrar el mA derivado al técnico (igual que la app v4).
 *
 * @param {object} opts
 * @param {'mA'|'fisico'} opts.modo
 * @param {number|string} opts.valorEntrada  Lo que escribió el técnico
 * @param {number} opts.nominalMa            El nominal teórico del punto
 * @param {number} [opts.rangoMin]           Necesario si modo='fisico'
 * @param {number} [opts.rangoMax]           Necesario si modo='fisico'
 * @param {number} [opts.tolerancia=0.5]     ±%
 *
 * @returns {{
 *   maComputed: number|null,   // mA efectivamente usado en el cálculo
 *   errorPct:   number|null,
 *   result:     'PASS'|'FAIL'|null,
 * }}
 */
export function calcularPunto({
  modo,
  valorEntrada,
  nominalMa,
  rangoMin,
  rangoMax,
  tolerancia = TOLERANCIA_DEFAULT,
}) {
  // Sin entrada → no hay nada que calcular
  if (valorEntrada === '' || valorEntrada == null || isNaN(valorEntrada)) {
    return { maComputed: null, errorPct: null, result: null };
  }

  const valor = Number(valorEntrada);
  let maComputed; // el mA que se compara contra el nominal

  if (modo === 'mA') {
    // El técnico tecleó mA → comparar directo
    maComputed = valor;
  } else {
    // Modo físico: derivamos mA desde el valor físico (igual que v4)
    //   maComputed = 4 + ((valor - min) / (max - min)) * 16
    const ma = fisicoToMa(valor, rangoMin, rangoMax);
    if (ma == null) {
      return { maComputed: null, errorPct: null, result: null };
    }
    maComputed = ma;
  }

  // Error % del lazo (idéntico a v4)
  //   errorPct = ((maComputed - nominalMa) / SPAN_LOOP) * 100
  const errorPct = ((maComputed - nominalMa) / SPAN_LOOP) * 100;
  const result = Math.abs(errorPct) <= tolerancia ? 'PASS' : 'FAIL';

  return { maComputed, errorPct, result };
}

/**
 * Determina el resultado global del evento a partir de los puntos.
 *   - Si alguno FAIL → FAIL (aunque falten puntos — Sprint 53)
 *   - Si todos PASS → PASS
 *   - Si alguno está en el filo (>=80% de la tolerancia) → PASS_LIMITE
 *   - Si faltan datos → PENDING
 */
export function resolverResultadoGlobal(puntos, tolerancia = TOLERANCIA_DEFAULT) {
  if (!puntos || puntos.length === 0) return 'PENDING';
  // Sprint 53: un punto fuera de tolerancia ya hace FAIL aunque falten
  // puntos por llenar (antes salía PENDIENTE con puntos en FAIL).
  if (puntos.some((p) => p.result === 'FAIL')) return 'FAIL';
  if (puntos.some((p) => p.result == null)) return 'PENDING';
  const limite = puntos.some(
    (p) => p.errorPct != null && Math.abs(p.errorPct) >= 0.8 * tolerancia
  );
  return limite ? 'PASS_LIMITE' : 'PASS';
}

// =========================================================================
// VERIFICACIÓN (Sprint 53)
// -------------------------------------------------------------------------
// Cada elemento verificado puede llevar un VALOR DE REFERENCIA (patrón) y
// una tolerancia (±%). La tolerancia por defecto es la de verificación del
// tipo de sensor (verifyTolerancePct en lib/sensors.js). En verificación no hay rango, así que el error se
// calcula sobre el valor de referencia (% de la lectura):
//   error % = (valor − referencia) / |referencia| × 100
// Sin referencia (o referencia = 0) el elemento queda sin criterio
// (resultado null) y no afecta el resultado global.
// =========================================================================
export function evaluarElementoVerificacion(el) {
  const out = { ...el, error_pct: null, resultado: null };
  const refRaw = el?.referencia;
  if (refRaw === '' || refRaw == null) return out;
  const ref = Number(refRaw);
  const valor = Number(el?.valor);
  if (!Number.isFinite(ref) || !Number.isFinite(valor) || ref === 0) return out;
  const tolIn = Number(el?.tolerancia);
  const tol = Number.isFinite(tolIn) && tolIn > 0 ? tolIn : getDefaultVerifyTolerance(el?.tipo);
  const errorPct = ((valor - ref) / Math.abs(ref)) * 100;
  return {
    ...out,
    tolerancia: tol,
    error_pct: Math.round(errorPct * 100) / 100,
    resultado: Math.abs(errorPct) <= tol ? 'PASS' : 'FAIL',
  };
}

/** FAIL si algún elemento con referencia está fuera de tolerancia. */
export function resultadoVerificacion(elements) {
  return (elements || []).some((e) => e?.resultado === 'FAIL') ? 'FAIL' : 'PASS';
}
