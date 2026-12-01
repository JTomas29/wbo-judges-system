// ─── scoringRules.js — Reglas de puntuación de un round ───
// Módulo puro (sin I/O ni acceso a base) con las reglas de sistema de boxeo que
// debe cumplir la puntuación de cada asalto de la tarjeta de un juez:
//
//   * Cada puntaje debe ser exactamente uno de los valores {6, 7, 8, 9, 10}.
//   * NO se exige el 10-point-must: ningún boxeador está obligado a recibir 10.
//   * El descuento de puntos NO forma parte de la regla del round: se aplica
//     únicamente sobre el total acumulado de la tarjeta (último conteo).
//
// Estas mismas reglas están replicadas en `frontend/src/utils/scoringRules.js`
// para validar en el cliente; el servidor las vuelve a aplicar y es la única
// capa en la que se confía (nunca se acepta un round sin validar).

// Rango legal del puntaje de un round. Única fuente de verdad para toda la
// app: ningún controlador debe repetir estos números.
const MIN_SCORE = 6;
const MAX_SCORE = 10;

// Alias retrocompatibles con el nombre anterior de las constantes.
const MIN_ROUND_SCORE = MIN_SCORE;
const MAX_ROUND_SCORE = MAX_SCORE;

// Conjunto cerrado de valores permitidos para el puntaje de un round,
// derivado del rango (6, 7, 8, 9, 10).
const ROUND_SCORE_VALUES = Object.freeze(
  Array.from({ length: MAX_SCORE - MIN_SCORE + 1 }, (_, i) => MIN_SCORE + i)
);

// Descuentos admitidos por round (en puntos). No forman parte del round: se
// acumulan y se descuentan del total de la tarjeta.
const ALLOWED_DEDUCTIONS = Object.freeze([0, 1, 2]);
const MAX_DEDUCTION = 2;

// Convierte un puntaje recibido (número o string numérico) a entero.
// Devuelve `null` si no hay valor, y `NaN` si el valor no es un entero
// (así el llamador puede distinguir "falta" de "no numérico entero").
const toScore = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

// Normaliza un descuento recibido: sólo 0, 1 o 2 puntos.
// Devuelve `null` si el valor no es válido (para que el llamador rechace).
const toDeduction = (v) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || !ALLOWED_DEDUCTIONS.includes(n)) return null;
  return n;
};

// `true` si `v` es (o representa) uno de los puntajes de round permitidos.
const isAllowedRoundScore = (v) => {
  if (v === undefined || v === null || v === '') return false;
  const n = Number(v);
  return Number.isInteger(n) && ROUND_SCORE_VALUES.includes(n);
};

// Valida el par de puntajes de un round. Devuelve { valid: true } o
// { valid: false, code, message } con el mensaje listo para el cliente.
// Regla: cada puntaje debe ser uno de {6, 7, 8, 9, 10}. No se exige el 10.
const validateRoundScore = (scoreRed, scoreBlue) => {
  const red = toScore(scoreRed);
  const blue = toScore(scoreBlue);

  if (red === null || blue === null) {
    return { valid: false, code: 'SCORE_MISSING', message: 'score_red y score_blue son obligatorios' };
  }

  const invalid = [
    ['score_red', red, scoreRed],
    ['score_blue', blue, scoreBlue],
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
const isValidRoundScore = (scoreRed, scoreBlue) => validateRoundScore(scoreRed, scoreBlue).valid;

// Suma los totales de una tarjeta separando explícitamente las tres magnitudes
// para no mezclarlas: `roundScore` (suma de los puntajes base de cada round),
// `deductions` (suma de los descuentos) y `finalScore` (= roundScore - deductions,
// que es lo que guarda la tarjeta en `score_cards.total_score_*`).
// `rounds` es un array de { score_red, score_blue, deduction_red, deduction_blue }.
const computeCardTotals = (rounds = []) =>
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

module.exports = {
  MIN_SCORE,
  MAX_SCORE,
  MIN_ROUND_SCORE,
  MAX_ROUND_SCORE,
  ROUND_SCORE_VALUES,
  ALLOWED_DEDUCTIONS,
  MAX_DEDUCTION,
  toScore,
  toDeduction,
  isAllowedRoundScore,
  validateRoundScore,
  isValidRoundScore,
  computeCardTotals,
};
