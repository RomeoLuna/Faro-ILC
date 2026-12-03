// lib/sensors.js
// =========================================================================
// CATÁLOGO DE TIPOS DE SENSOR Y SUS UNIDADES
// -------------------------------------------------------------------------
// Migrado del HTML "App de calibracions updates 8 junio 2026.html" para
// mantener paridad con el formato físico de los certificados de la planta.
//
// El modal de calibración usa este catálogo para:
//   1. Pintar las pestañas/dropdown de tipos de sensor
//   2. Filtrar las unidades válidas según el tipo seleccionado
//   3. Cuando aplica (Turbidez), elegir entre dos ángulos (25º vs 90º)
//
// Si añades un nuevo tipo de medidor, agrégalo aquí y la UI se actualiza
// automáticamente — el modal lee SENSOR_TYPES dinámicamente.
// =========================================================================

// Sprint 53: tolerancias por defecto por tipo de variable, "holgadas pero
// defendibles" (basadas en recomendaciones de fabricantes/normas).
//   tolerancePct        → CALIBRACIÓN: ±% del SPAN (rango del instrumento)
//   verifyTolerancePct  → VERIFICACIÓN: ±% del VALOR DE REFERENCIA. Es más
//                         alta porque el % sobre la lectura es más estricto
//                         que el % sobre el span.
// El técnico puede cambiarlas en cada certificado.
export const SENSOR_TYPES = [
  { id: 'Temperatura',      label: 'Temperatura',       units: ['ºC', 'ºF'],                 tolerancePct: 1.0, verifyTolerancePct: 2.0 },
  { id: 'Presión',          label: 'Presión',           units: ['PSI', 'bar', 'mbar'],       tolerancePct: 1.0, verifyTolerancePct: 2.0 },
  { id: 'Conductividad',    label: 'Conductividad',     units: ['µS', 'mS'],                 tolerancePct: 2.0, verifyTolerancePct: 3.0 },
  { id: 'Oxígeno',          label: 'Oxígeno',           units: ['ppm'],                      tolerancePct: 2.0, verifyTolerancePct: 10.0 },
  { id: 'Turbidez',         label: 'Turbidez',          units: ['EBC (25º)', 'EBC (90º)'],   tolerancePct: 5.0, verifyTolerancePct: 10.0 },
  { id: 'CO2',              label: 'CO2',               units: ['ppm'],                      tolerancePct: 2.0, verifyTolerancePct: 3.0 },
  { id: 'Alcohol',          label: 'Alcohol',           units: ['º Platos'],                 tolerancePct: 1.0, verifyTolerancePct: 2.0 },
  { id: 'pH/ORP',           label: 'pH/ORP',            units: ['pH'],                       tolerancePct: 1.0, verifyTolerancePct: 2.0 },
  { id: 'Medidor de Flujo', label: 'Medidor de Flujo',  units: ['m³', 'hL', 'Kg'],           tolerancePct: 1.0, verifyTolerancePct: 2.0 },
  { id: 'Peso',             label: 'Peso',              units: ['Kg', 'Lb'],                 tolerancePct: 0.5, verifyTolerancePct: 1.0 },
  { id: 'Posición',         label: 'Posición',          units: ['mm'],                       tolerancePct: 1.0, verifyTolerancePct: 2.0 },
];

/** Tolerancia por defecto si el tipo no está en el catálogo. */
export const DEFAULT_TOLERANCE_PCT = 1.0;

/** Tolerancia sugerida (±%) para un tipo de sensor. */
export function getDefaultTolerance(sensorType) {
  const t = SENSOR_TYPES.find((s) => s.id === sensorType);
  return t?.tolerancePct ?? DEFAULT_TOLERANCE_PCT;
}

/**
 * Devuelve las unidades válidas para un tipo de sensor dado.
 * Si el tipo no se encuentra (o viene null), devuelve un set por defecto
 * con TODAS las unidades para no bloquear al técnico.
 */
export function getUnitsForSensor(sensorType) {
  const t = SENSOR_TYPES.find((s) => s.id === sensorType);
  if (t) return t.units;
  // Fallback: todas las unidades únicas
  return Array.from(new Set(SENSOR_TYPES.flatMap((s) => s.units)));
}

/** Lookup directo del tipo de sensor por id. */
export function getSensorById(id) {
  return SENSOR_TYPES.find((s) => s.id === id) || null;
}

/** Tolerancia sugerida (±% de la referencia) para verificación. */
export function getDefaultVerifyTolerance(sensorType) {
  const t = SENSOR_TYPES.find((s) => s.id === sensorType);
  return t?.verifyTolerancePct ?? DEFAULT_TOLERANCE_PCT * 2;
}
