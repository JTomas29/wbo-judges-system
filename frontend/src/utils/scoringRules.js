/**
 * scoringRules.js — Reglas de puntuación de un round.
 *
 * Módulo puro (sin llamadas de red) replicando exactamente las reglas que
 * aplica el backend en `backend/src/utils/scoringRules.js`. Existe para dar
 * feedback inmediato en el formulario y evitar un round trip por cada tecla;
 * la validación real sigue estando en el servidor.
 *
 * Reglas de un round:
 *   * Cada puntaje debe ser exactamente uno de los valores {6, 7, 8, 9, 10}.
 *   * NO se exige el 10-point-must: ningún boxeador está obligado a recibir 10.
 *   * El descuento NO participa de la regla del round: se aplica sólo sobre el
 *     total acumulado de la tarjeta (último conteo), nunca al round.
 */

// Rango legal del puntaje de un round. Única fuente de verdad para la UI.
export const MIN_SCORE = 6;
export const MAX_SCORE = 10;

// Alias retrocompatibles con el nombre anterior de las constantes.
export const MIN_ROUND_SCORE = MIN_SCORE;
export const MAX_ROUND_SCORE = MAX_SCORE;

// Conjunto cerrado de valores permitidos para el puntaje de un round,
// derivado del rango (6, 7, 8, 9, 10).
export const ROUND_SCORE_VALUES = Object.freeze(
  Array.from({ length: MAX_SCORE - MIN_SCORE + 1 }, (_, i) => MIN_SCORE + i)
);

// Mensaje estándar para un puntaje fuera del conjunto permitido.
export const INVALID_ROUND_SCORE_MESSAGE =
  `El puntaje debe estar entre ${MIN_SCORE} y ${MAX_SCORE}.`;

// Descuentos admitidos por round (en puntos), aplicados al total de la tarjeta.
export const ALLOWED_DEDUCTIONS = Object.freeze([0, 1, 2]);
export const MAX_DEDUCTION = 2;

// Convierte un puntaje del formulario (número o string) a entero.
// Devuelve `null` si está vacío y `NaN` si no es un entero.
const toScore = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

// Normaliza un descuento del selector (0, 1 o 2). `null` si el valor es inválido.
export const toDeduction = (v) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || !ALLOWED_DEDUCTIONS.includes(n)) return null;
  return n;
};

// `true` si `v` es (o representa) uno de los puntajes de round permitidos.
export const isAllowedRoundScore = (v) => {
  if (v === undefined || v === null || v === '') return false;
  const n = Number(v);
  return Number.isInteger(n) && ROUND_SCORE_VALUES.includes(n);
};

// Valida el par de puntajes de un round. Devuelve `{ valid: true }` o
// `{ valid: false, code, message }` con el mensaje listo para la UI.
// Regla: cada puntaje debe ser uno de {6, 7, 8, 9, 10}. No se exige el 10.
export const validateRoundScore = (scoreRed, scoreBlue) => {
  const red = toScore(scoreRed);
  const blue = toScore(scoreBlue);

  if (red === null || blue === null) {
    return { valid: false, code: 'SCORE_MISSING', message: 'Ingresá el puntaje de ambos boxeadores' };
  }

  const invalid = [
    ['Red', red, scoreRed],
    ['Blue', blue, scoreBlue],
  ].filter(([, n]) => !isAllowedRoundScore(n));

  if (invalid.length > 0) {
    const [, , received] = invalid[0];
    return {
      valid: false,
      code: Number.isNaN(invalid[0][1]) ? 'SCORE_NOT_INTEGER' : 'SCORE_OUT_OF_RANGE',
      message: `El puntaje debe estar entre ${MIN_SCORE} y ${MAX_SCORE} (recibido: ${received})`,
    };
  }

  return { valid: true };
};

// `true` si el round tiene un par de puntajes válido.
export const isValidRoundScore = (scoreRed, scoreBlue) => validateRoundScore(scoreRed, scoreBlue).valid;

// Totales de la tarjeta separando las tres magnitudes, para no mezclarlas:
//   roundScore   → suma de los puntajes base de cada round (lo que se ve en el round)
//   deductions   → suma de los descuentos cargados
//   finalScore   → roundScore - deductions (lo que muestra la tarjeta finalizada)
// `rounds` es un array de { score_red, score_blue, deduction_red, deduction_blue }.
export const computeCardTotals = (rounds = []) =>
  rounds.reduce(
    (acc, r) => {
      const dRed = Number(r?.deduction_red || 0);
      const dBlue = Number(r?.deduction_blue || 0);
      acc.roundScore.red += Number(r?.score_red || 0);
      acc.roundScore.blue += Number(r?.score_blue || 0);
      acc.deductions.red += dRed;
      acc.deductions.blue += dBlue;
      acc.finalScore.red += Number(r?.score_red || 0) - dRed;
      acc.finalScore.blue += Number(r?.score_blue || 0) - dBlue;
      return acc;
    },
    {
      roundScore: { red: 0, blue: 0 },
      deductions: { red: 0, blue: 0 },
      finalScore: { red: 0, blue: 0 },
    }
  );
