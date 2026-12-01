import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getFightById } from '../../services/fightService';
import { getMyScorecard, createScorecard, saveRound, finalizeScorecard } from '../../services/scoringService';
import { getEffectiveTotalRounds, isEarlyResult, RESULT_TYPE_LABELS } from '../../utils/fightResult';
import { computeCardTotals, isValidRoundScore, isAllowedRoundScore, MAX_DEDUCTION, MAX_SCORE, MIN_SCORE, validateRoundScore, INVALID_ROUND_SCORE_MESSAGE } from '../../utils/scoringRules';
import BackButton from '../../components/common/BackButton';
import { PageActionButton } from '../../components/detail/PageActions';
import { ConfirmModal } from '../../components/common/modals';
import DeductionSelect from '../../components/common/DeductionSelect';
import { WeightIcon } from '../../components/common/icons';
import { CalendarIcon, MapPinIcon, UserGroupIcon, CheckBadgeIcon, BoltIcon, CheckIcon, ChatBubbleOvalLeftIcon, ChartBarIcon, ClockIcon, ExclamationTriangleIcon, ClipboardDocumentCheckIcon } from '@heroicons/react/24/outline';

// ─── Puntuación de Combate (Tarjeta del Juez) ───────────────────────────────
// Ruta: "/scoring/:fightId". Es la tarjeta del juez asignado: permite cargar
// los puntajes de cada round (6–10, sistema 10-point-must) y los descuentos
// (0–2) con autoguardado (blur), notas por round, y enviar la tarjeta final
// (inalterable). El descuento NUNCA modifica el puntaje del round: se muestra
// aparte y sólo se descuenta del total acumulado de la tarjeta. Si la pelea ya
// se finalizó, muestra el resumen en modo lectura.
// Consume: getFightById (fightService); getMyScorecard, createScorecard,
// saveRound, finalizeScorecard (scoringService).

// Formatea fecha + hora de envío.
const formatDateTime = (d) => {
  if (!d) return '';
  return new Date(d).toLocaleString('en-US', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
};

// Formatea fechas (día-mes-año).
const formatDate = (d) => {
  if (!d) return '\u2014';
  return new Date(d).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
};

// Normaliza un asalto recibido del servidor al estado local razonado.
// Se mantienen separadas las tres magnitudes para no mezclarlas nunca:
//   score_red / score_blue             → round_score (puntaje base del round)
//   deduction_red / deduction_blue     → descuento del round
//   final_score_red / final_score_blue → score - deduction (sólo total de tarjeta)
const roundFromServer = (rs) => ({
  score_red: rs.score_red,
  score_blue: rs.score_blue,
  deduction_red: Number(rs.deduction_red || 0),
  deduction_blue: Number(rs.deduction_blue || 0),
  final_score_red: rs.final_score_red,
  final_score_blue: rs.final_score_blue,
  notes: rs.notes || '',
});

// Convierte el estado local `roundData` ({ [round]: {...} }) en el array que
// consume `computeCardTotals`, para derivar los totales de la tarjeta sin
// tocar los puntajes base de cada round.
const roundsListFrom = (roundData) => Object.values(roundData || {});

const inputRedBase = "w-full min-h-12 px-3 py-3 text-center rounded-xl text-lg font-extrabold text-red-700 dark:text-red-400 placeholder-slate-300 dark:placeholder-slate-600 bg-slate-50/50 dark:bg-[#0B1120] border border-slate-200 dark:border-[#1E293B] shadow-sm transition-all duration-200 hover:border-red-300 dark:hover:border-red-900/60 focus:outline-none focus:border-red-600 focus:ring-4 focus:ring-red-600/10 focus:shadow-md disabled:bg-slate-50 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed disabled:opacity-70";

const inputRedError = "w-full min-h-12 px-3 py-3 text-center rounded-xl text-lg font-extrabold text-red-700 dark:text-red-400 placeholder-slate-300 dark:placeholder-slate-600 bg-red-50/50 dark:bg-red-900/10 border border-red-500 dark:border-red-500 shadow-sm transition-all duration-200 hover:border-red-400 focus:outline-none focus:border-red-600 focus:ring-4 focus:ring-red-600/10 focus:shadow-md";

const inputBlueBase = "w-full min-h-12 px-3 py-3 text-center rounded-xl text-lg font-extrabold text-blue-700 dark:text-blue-400 placeholder-slate-300 dark:placeholder-slate-600 bg-slate-50/50 dark:bg-[#0B1120] border border-slate-200 dark:border-[#1E293B] shadow-sm transition-all duration-200 hover:border-blue-300 dark:hover:border-blue-900/60 focus:outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 focus:shadow-md disabled:bg-slate-50 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed disabled:opacity-70";

const inputBlueError = "w-full min-h-12 px-3 py-3 text-center rounded-xl text-lg font-extrabold text-blue-700 dark:text-blue-400 placeholder-slate-300 dark:placeholder-slate-600 bg-blue-50/50 dark:bg-blue-900/10 border border-red-500 dark:border-red-500 shadow-sm transition-all duration-200 hover:border-red-400 focus:outline-none focus:border-red-600 focus:ring-4 focus:ring-red-600/10 focus:shadow-md";

const notesInputBase = "w-full min-h-12 px-4 py-3 rounded-xl text-base text-slate-800 dark:text-[#F8FAFC] placeholder-slate-400 dark:placeholder-slate-500 bg-slate-50/50 dark:bg-[#0B1120] border border-slate-200 dark:border-[#1E293B] shadow-sm transition-all duration-200 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:border-wbo-700 focus:ring-4 focus:ring-wbo-700/10 focus:shadow-md disabled:bg-slate-50 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed disabled:opacity-70 resize-y";

// Enfoca y centra un campo al recibir foco (scroll suave).
const scrollToField = (e) => {
  try {
    e.target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } catch {
    /* ignore */
  }
};

// Pantalla de éxito mostrada tras enviar la tarjeta (modo lectura).
const SuccessHero = ({ submittedAt }) => (
  <div className="bg-gradient-to-br from-white via-white to-wbo-50/40 dark:from-[#111827] dark:via-[#111827] dark:to-[#1a1528] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-4 border-t-wbo-700 shadow-lg p-8 sm:p-10 text-center animate-[fadeIn_0.4s_ease-out]">
    <div className="w-16 h-16 rounded-full bg-green-50 dark:bg-green-900/30 flex items-center justify-center mx-auto mb-5 animate-[scaleIn_0.5s_ease-out] shadow-md">
      <svg className="w-8 h-8 text-green-500 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    </div>
    <h2 className="text-3xl sm:text-4xl font-bold text-slate-900 dark:text-[#F8FAFC] mb-3 m-0 tracking-tight">Scorecard submitted successfully</h2>
    <p className="text-base text-slate-500 dark:text-[#94A3B8] max-w-md mx-auto mb-6 m-0">
      The score was recorded successfully and can no longer be modified.
    </p>
    <div className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-wbo-50 to-wbo-100/60 dark:from-wbo-900/20 dark:to-wbo-800/10 border border-wbo-200/60 dark:border-wbo-800/30 text-sm font-semibold text-wbo-800 dark:text-wbo-300 shadow-sm">
      <svg className="w-4 h-4 text-wbo-600 dark:text-wbo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
      Submitted on {submittedAt}
    </div>
  </div>
);

// Acentos de color para las tarjetas de resultado (rojo/azul/ámbar/esmeralda).
const accentMap = {
  red: { border: 'border-t-red-500', iconBg: 'bg-red-50 dark:bg-red-900/20', iconColor: 'text-red-700 dark:text-red-400', valueColor: 'text-red-700 dark:text-red-400', hoverRing: 'hover:ring-red-200/50' },
  blue: { border: 'border-t-blue-500', iconBg: 'bg-blue-50 dark:bg-blue-900/20', iconColor: 'text-blue-700 dark:text-blue-400', valueColor: 'text-blue-700 dark:text-blue-400', hoverRing: 'hover:ring-blue-200/50' },
  amber: { border: 'border-t-amber-500', iconBg: 'bg-amber-50 dark:bg-amber-900/20', iconColor: 'text-amber-700 dark:text-amber-400', valueColor: 'text-amber-700 dark:text-amber-400', hoverRing: 'hover:ring-amber-200/50' },
  emerald: { border: 'border-t-emerald-500', iconBg: 'bg-emerald-50 dark:bg-emerald-900/20', iconColor: 'text-emerald-700 dark:text-emerald-400', valueColor: 'text-emerald-700 dark:text-emerald-400', hoverRing: 'hover:ring-emerald-200/50' },
};

// Tarjeta de resultado (total, ganador, diferencia) con acento de color.
const ResultCard = ({ label, value, icon, accent = 'red' }) => {
  const a = accentMap[accent];
  return (
    <div className={`bg-gradient-to-br from-white to-slate-50/60 dark:from-[#111827] dark:to-[#141d2f] rounded-2xl border border-slate-100 dark:border-[#1E293B] border-t-[3px] ${a.border} shadow-sm p-5 sm:p-6 text-center transition-all duration-200 hover:shadow-lg hover:-translate-y-1 group`}>
      <div className={`w-10 h-10 rounded-xl ${a.iconBg} flex items-center justify-center mx-auto mb-3 transition-transform duration-200 group-hover:scale-110`}>
        <svg className={`w-5 h-5 ${a.iconColor}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
          <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
        </svg>
      </div>
      <p className={`text-3xl sm:text-4xl font-extrabold ${a.valueColor} mb-0.5 m-0`}>{value}</p>
      <p className="text-[11px] font-semibold text-slate-500 dark:text-[#64748B] uppercase tracking-wider m-0">{label}</p>
    </div>
  );
};

// Resumen de la pelea en modo lectura (fecha, sede, rol y estado).
const FightSummaryCard = ({ fight, roleLabel }) => {
  const infoItems = [
    { icon: CalendarIcon, label: 'Date', value: formatDate(fight.scheduled_date) },
    { icon: MapPinIcon, label: 'Venue', value: fight.venue || '\u2014' },
    { icon: UserGroupIcon, label: 'Role', value: roleLabel },
    { icon: CheckBadgeIcon, label: 'Status', value: 'Completed' },
  ];

  return (
    <div className="bg-gradient-to-br from-white to-slate-50/50 dark:from-[#111827] dark:to-[#141d2f] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-md p-6 sm:p-8 transition-all duration-200 hover:shadow-lg">
      <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 dark:border-[#1E293B]">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-wbo-700 to-wbo-800 flex items-center justify-center shadow-sm">
          <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Fight Summary</h3>
          <p className="text-xs text-slate-400 dark:text-[#64748B] m-0">Fight details</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {infoItems.map((item, i) => (
          <div key={i} className="flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-[#0B1120] border border-slate-100 dark:border-[#1E293B] transition-all duration-200 hover:shadow-sm">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-wbo-50 to-wbo-100/60 dark:from-wbo-900/20 dark:to-wbo-800/10 flex items-center justify-center shrink-0">
              <item.icon className="w-5 h-5 text-wbo-700 dark:text-wbo-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold text-slate-400 dark:text-[#64748B] uppercase tracking-wider mb-0.5 m-0">{item.label}</p>
              <p className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] truncate m-0">{item.value}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// Insignia corta "R{n}" que identifica el asalto.
const RoundBadge = ({ roundNumber }) => (
  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-wbo-50 dark:bg-wbo-900/20 text-wbo-700 dark:text-wbo-300 ring-1 ring-wbo-200/60 dark:ring-wbo-800/40">
    R{roundNumber}
  </span>
);

// Pie de totales de la tarjeta: separa explícitamente las tres magnitudes para
// que nunca se confunda el score del round con el score final.
//   Base total  = roundScore  (suma de los puntajes de cada round, sin descuento)
//   Deductions  = descuentos cargados
//   Final total = roundScore - deductions  (es lo que guarda la tarjeta)
const RoundsTotalsFooter = ({ roundData }) => {
  const { roundScore, deductions, finalScore } = computeCardTotals(roundsListFrom(roundData));
  const hasDeductions = deductions.red > 0 || deductions.blue > 0;

  return (
    <div className="px-4 sm:px-6 py-4 bg-slate-50/70 dark:bg-[#0B1120] border-t border-slate-200 dark:border-[#1E293B]">
      <div className="grid grid-cols-3 gap-3 text-center">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Base total</p>
          <p className="text-base font-extrabold text-slate-700 dark:text-[#F8FAFC] tabular-nums m-0">
            {roundScore.red} - {roundScore.blue}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Deductions</p>
          <p className="text-base font-extrabold text-amber-600 dark:text-amber-400 tabular-nums m-0">
            -{deductions.red} - {deductions.blue}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Final total</p>
          <p className="text-base font-extrabold text-wbo-700 dark:text-wbo-400 tabular-nums m-0">
            {finalScore.red} - {finalScore.blue}
          </p>
        </div>
      </div>
      {hasDeductions && (
        <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] text-center m-0 mt-2">
          Deductions are applied to the card total only. Round scores stay as scored.
        </p>
      )}
    </div>
  );
};

// Tabla (escritorio) y cards (móvil) con el PUNTAJE BASE de cada asalto.
// El descuento se muestra como insignia aparte y se aplica únicamente sobre el
// total acumulado (RoundsTotalsFooter): el score del round nunca se modifica.
const RoundsTable = ({ fight, roundData, totalRounds }) => (
  <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-sm overflow-hidden animate-[fadeIn_0.55s_ease-out]">
    <div className="px-5 sm:px-6 py-4 flex items-center gap-3 border-b border-slate-100 dark:border-[#1E293B]">
      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-wbo-50 to-wbo-100/60 dark:from-wbo-900/20 dark:to-wbo-800/10 flex items-center justify-center shrink-0">
        <svg className="w-4 h-4 text-wbo-700 dark:text-wbo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
          <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
        </svg>
      </div>
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Score by Round</h3>
        <p className="text-xs text-slate-400 dark:text-[#64748B] m-0">Details for each round</p>
      </div>
    </div>

    {/* ── Mobile: card layout ── */}
    <div className="md:hidden divide-y divide-slate-100 dark:divide-[#1E293B]">
      {Array.from({ length: totalRounds }, (_, i) => {
        const rn = i + 1;
        const data = roundData[rn] || {};
        const hasNotes = !!data.notes;
        return (
          <div key={rn} className={`px-4 py-3.5 ${i % 2 === 1 ? 'bg-slate-50/50 dark:bg-[#0B1120]/30' : ''}`}>
            <div className="flex items-center justify-between mb-2.5">
              <RoundBadge roundNumber={rn} />
              {hasNotes && (
                <span className="text-[10px] font-semibold text-slate-400 dark:text-[#64748B] italic truncate max-w-[55%] text-right ml-2">{data.notes}</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2 bg-red-50 dark:bg-red-900/15 rounded-xl px-3 py-2.5 border border-red-100 dark:border-red-800/25">
                <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                <span className="text-xs font-semibold text-red-600 dark:text-red-300 truncate">{fight.boxer_red}</span>
                <span className="ml-auto text-lg font-extrabold text-red-700 dark:text-red-400 tabular-nums shrink-0">
                  {data.score_red ?? '\u2014'}
                </span>
              </div>
              <div className="flex items-center gap-2 bg-blue-50 dark:bg-blue-900/15 rounded-xl px-3 py-2.5 border border-blue-100 dark:border-blue-800/25">
                <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-300 truncate">{fight.boxer_blue}</span>
                <span className="ml-auto text-lg font-extrabold text-blue-700 dark:text-blue-400 tabular-nums shrink-0">
                  {data.score_blue ?? '\u2014'}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>

    {/* ── Desktop: enhanced table ── */}
    <div className="hidden md:block overflow-x-auto scrollbar-thin">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-wbo-700 text-white">
            <th className="text-left px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider rounded-tl-lg">Round</th>
            <th className="text-center px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-red-200">{fight.boxer_red}</th>
            <th className="text-center px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">{fight.boxer_blue}</th>
            <th className="text-left px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider rounded-tr-lg">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
          {Array.from({ length: totalRounds }, (_, i) => {
            const rn = i + 1;
            const data = roundData[rn] || {};
            return (
              <tr key={rn} className={`transition-colors duration-150 hover:bg-wbo-50/40 dark:hover:bg-[#1A2435] ${i % 2 === 1 ? 'bg-slate-50/60 dark:bg-[#0B1120]/40' : ''}`}>
                <td className="px-5 py-3.5"><RoundBadge roundNumber={rn} /></td>
                <td className="px-5 py-3.5 text-center">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-red-400 dark:bg-red-500/70" />
                    <span className="text-base font-extrabold text-red-700 dark:text-red-400 tabular-nums">{data.score_red ?? '\u2014'}</span>
                  </span>
                  {data.deduction_red > 0 && (
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-[9px] font-bold align-middle" title="Deduction applied to the card total, not to this round">-{data.deduction_red}</span>
                  )}
                </td>
                <td className="px-5 py-3.5 text-center">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400 dark:bg-blue-500/70" />
                    <span className="text-base font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">{data.score_blue ?? '\u2014'}</span>
                  </span>
                  {data.deduction_blue > 0 && (
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[9px] font-bold align-middle" title="Deduction applied to the card total, not to this round">-{data.deduction_blue}</span>
                  )}
                </td>
                <td className="px-5 py-3.5 text-slate-500 dark:text-[#64748B] text-xs italic max-w-[220px] truncate">{data.notes || '\u2014'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    <RoundsTotalsFooter roundData={roundData} />
  </div>
);

// Insignia de encabezado "Round {n}" para el editor en borrador.
const DraftRoundBadge = ({ roundNumber }) => (
  <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-50 dark:bg-red-900/20 text-wbo-700 dark:text-red-300 ring-1 ring-red-200/70 dark:ring-red-800/40">
    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 2c-2.5 0-4.5 2-4.5 4.5V9H6a2 2 0 00-2 2v4a2 2 0 002 2h1.5v3h9v-3H18a2 2 0 002-2v-4a2 2 0 00-2-2h-1.5V6.5C16.5 4 14.5 2 12 2z" />
    </svg>
    Round {roundNumber}
  </span>
);

// Encabezado del editor en borrador: pelea, datos y estado "listo/en progreso".
const DraftHeader = ({ fight, allComplete }) => (
  <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-lg overflow-hidden animate-[fadeIn_0.3s_ease-out]">
    <div className="relative bg-gradient-to-r from-wbo-800 via-wbo-700 to-wbo-800 px-6 py-6 sm:px-8">
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-white/10 ring-1 ring-white/20 flex items-center justify-center shrink-0 shadow-inner">
          <svg className="w-7 h-7 text-red-200" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 2c-2.5 0-4.5 2-4.5 4.5V9H6a2 2 0 00-2 2v4a2 2 0 002 2h1.5v3h9v-3H18a2 2 0 002-2v-4a2 2 0 00-2-2h-1.5V6.5C16.5 4 14.5 2 12 2z" />
          </svg>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest text-red-300 mb-1 m-0">Scorecard</p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white m-0 leading-tight tracking-tight">
            {fight.boxer_red} <span className="text-red-300 font-semibold">vs</span> {fight.boxer_blue}
          </h1>
          <p className="text-sm text-red-100/90 mt-0.5 m-0">{fight.event_name}</p>
        </div>
        <div className="ml-auto shrink-0 hidden sm:block">
          <span className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold ring-1 ${
            allComplete
              ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
              : 'bg-amber-500/15 text-amber-200 ring-amber-400/30'
          }`}>
            {allComplete ? <CheckIcon className="w-3.5 h-3.5" /> : <ClockIcon className="w-3.5 h-3.5" />}
            {allComplete ? 'Ready to send' : 'In progress'}
          </span>
        </div>
      </div>
    </div>
    <div className="px-6 py-4 sm:px-8 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/70 dark:bg-[#0B1120] border-t border-slate-100 dark:border-[#1E293B]">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#1F2937] border border-slate-200 dark:border-[#1E293B] flex items-center justify-center shrink-0 shadow-sm">
          <CalendarIcon className="w-4 h-4 text-wbo-700 dark:text-wbo-400" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Date</p>
          <p className="text-sm font-bold text-slate-800 dark:text-[#F8FAFC] truncate m-0">{formatDate(fight.scheduled_date)}</p>
        </div>
      </div>
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#1F2937] border border-slate-200 dark:border-[#1E293B] flex items-center justify-center shrink-0 shadow-sm">
          <WeightIcon className="w-4 h-4 text-gold dark:text-gold-light" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Weight Class</p>
          <p className="text-sm font-bold text-slate-800 dark:text-[#F8FAFC] truncate m-0">{fight.weight_class || '\u2014'}</p>
        </div>
      </div>
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#1F2937] border border-slate-200 dark:border-[#1E293B] flex items-center justify-center shrink-0 shadow-sm">
          <BoltIcon className="w-4 h-4 text-wbo-700 dark:text-wbo-400" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Rounds</p>
          <p className="text-sm font-bold text-slate-800 dark:text-[#F8FAFC] m-0">{getEffectiveTotalRounds(fight)} rounds</p>
        </div>
      </div>
      <div className="flex items-center gap-2.5 min-w-0">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm border ${
          allComplete
            ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800/40'
            : 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800/40'
        }`}>
          {allComplete ? <CheckIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <ClockIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">Scorecard</p>
          <p className={`text-sm font-bold m-0 truncate ${allComplete ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
            {allComplete ? 'Ready to send' : 'In progress'}
          </p>
        </div>
      </div>
    </div>
  </div>
);

// Tarjeta de progreso: asaltos cargados y % con barra animada.
const ProgressCard = ({ completedRounds, totalRounds, progressPct, allComplete }) => (
  <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-700 shadow-md p-5 sm:p-6 animate-[fadeIn_0.35s_ease-out]">
    <div className="flex items-center justify-between gap-4 mb-4">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 flex items-center justify-center shrink-0">
          <BoltIcon className="w-5 h-5 text-wbo-700 dark:text-wbo-400" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Loading progress</h3>
          <p className="text-xs text-slate-400 dark:text-[#64748B] m-0">
            {allComplete ? 'All rounds loaded!' : `${completedRounds} of ${totalRounds} rounds loaded`}
          </p>
        </div>
      </div>
      <span className="text-2xl font-extrabold text-wbo-700 dark:text-wbo-400 tabular-nums shrink-0">{progressPct}%</span>
    </div>
    <div className="w-full h-3.5 bg-slate-100 dark:bg-[#1E293B] rounded-full overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-700 ease-out ${allComplete ? 'bg-gradient-to-r from-emerald-500 to-emerald-600' : 'bg-gradient-to-r from-wbo-600 to-wbo-700'}`}
        style={{ width: `${progressPct}%` }}
      />
    </div>
    <p className={`text-xs font-semibold mt-2.5 m-0 flex items-center gap-1.5 ${allComplete ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-[#94A3B8]'}`}>
      {allComplete ? (
        <>
          <CheckIcon className="w-4 h-4 shrink-0" />
          Scorecard ready to send
        </>
      ) : (
        <>
          {progressPct}% completed
          {totalRounds - completedRounds > 0 && <> · {totalRounds - completedRounds} {totalRounds - completedRounds === 1 ? 'round pending' : 'rounds pending'}</>}
        </>
      )}
    </p>
  </div>
);

// Resumen lateral del editor: asaltos completados, pendientes y estado.
const SummarySidebar = ({ completedRounds, totalRounds, allComplete }) => {
  const items = [
    { label: 'Rounds completed', value: `${completedRounds} / ${totalRounds}`, strong: true },
    { label: 'Total loaded', value: `${totalRounds} rounds` },
    { label: 'Pending', value: `${totalRounds - completedRounds} ${totalRounds - completedRounds === 1 ? 'round' : 'rounds'}` },
  ];
  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-md overflow-hidden sticky top-6">
      <div className="px-5 py-4 flex items-center gap-3 border-b border-slate-100 dark:border-[#1E293B] bg-gradient-to-r from-wbo-50/70 to-transparent dark:from-wbo-900/10">
        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-wbo-700 to-wbo-800 flex items-center justify-center shrink-0 shadow-sm">
          <ChartBarIcon className="w-4 h-4 text-white" />
        </div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Summary</h3>
      </div>
      <div className="p-5 space-y-4">
        {items.map((item) => (
          <div key={item.label}>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] mb-0.5 m-0">{item.label}</p>
            <p className={`text-base font-extrabold m-0 ${item.strong ? 'text-slate-900 dark:text-[#F8FAFC]' : 'text-slate-600 dark:text-[#94A3B8]'}`}>{item.value}</p>
          </div>
        ))}
        <div className="pt-3 border-t border-slate-100 dark:border-[#1E293B]">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] mb-1.5 m-0">Status</p>
          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ring-1 ${
            allComplete
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 ring-emerald-200 dark:ring-emerald-800/40'
              : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 ring-amber-200 dark:ring-amber-800/40'
          }`}>
            {allComplete ? <CheckIcon className="w-3.5 h-3.5" /> : <ClockIcon className="w-3.5 h-3.5" />}
            {allComplete ? 'Ready to send' : 'In progress'}
          </span>
        </div>
      </div>
    </div>
  );
};

// Botones post-envío: volver al dashboard o a mis asignaciones.
const ActionButtons = ({ navigate }) => (
  <div className="flex flex-col sm:flex-row items-center justify-center gap-4 animate-[fadeIn_0.6s_ease-out]">
    <button
      onClick={() => navigate('/dashboard')}
      className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-4 bg-wbo-700 text-white rounded-xl text-sm font-bold shadow-sm hover:bg-wbo-800 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 active:scale-[0.98]"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
      Back to Dashboard
    </button>
    <button
      onClick={() => navigate('/judges/assignments')}
      className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-4 bg-white dark:bg-[#1F2937] border border-slate-300 dark:border-[#1E293B] text-slate-700 dark:text-[#94A3B8] rounded-xl text-sm font-semibold hover:border-red-200 dark:hover:border-red-800/40 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/10 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 active:scale-[0.98]"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
      My Assignments
    </button>
  </div>
);

const ScoreFight = () => {
  const { fightId } = useParams();
  const navigate = useNavigate();
  const { user, token } = useAuth();

  // Estado: pelea, tarjeta, asaltos, errores, guardado en curso y flags.
  const [fight, setFight] = useState(null);
  const [scoreCard, setScoreCard] = useState(null);
  const [roundData, setRoundData] = useState({});
  const [roundErrors, setRoundErrors] = useState({});
  const [savingRound, setSavingRound] = useState(null);
  const [justSavedRound, setJustSavedRound] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [restriction, setRestriction] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [fightUpdateMessage, setFightUpdateMessage] = useState(null);

  // Valores derivados: asaltos efectivos, fin anticipado y estado de la tarjeta.
  const totalRounds = fight ? getEffectiveTotalRounds(fight) : 0;
  const earlyEnded = fight ? isEarlyResult(fight) : false;
  const isFinalized = scoreCard?.status === 'finalized';

  // Asaltos completos: par de puntajes que cumple la regla 10-point-must
  // (6–10 con un 10 obligatorio). El descuento se ignora para el conteo porque
  // no forma parte del puntaje del round.
  const completedRounds = Object.keys(roundData).filter(
    (r) => isValidRoundScore(roundData[r]?.score_red, roundData[r]?.score_blue)
  ).length;
  const allComplete = completedRounds >= totalRounds && totalRounds > 0;
  const progressPct = totalRounds > 0 ? Math.round((completedRounds / totalRounds) * 100) : 0;

  // Referencias de timers para el "Saved..." temporal (por asalto).
  const timersRef = useRef({});

  // Limpia todos los timers pendientes al desmontar.
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  // Carga la pelea y la tarjeta del juez; crea la tarjeta si aún no existe
  // y aplica restricciones (solo jueces, pelea activa o con fin anticipado).
  useEffect(() => {
    if (!token || !user) return;
    let cancelled = false;

    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        setRestriction(null);

        const fightRes = await getFightById(fightId, token);
        if (cancelled) return;
        const f = fightRes.data;
        setFight(f);

        if (user.role !== 'judge') {
          setRestriction('This fight is not available for scoring.');
          setLoading(false);
          return;
        }

        let myRes;
        try {
          myRes = await getMyScorecard(fightId, token);
        } catch {
          if (cancelled) return;
          setRestriction('This fight is not available for scoring.');
          setLoading(false);
          return;
        }

        if (cancelled) return;

        if (myRes.data.score_card && myRes.data.score_card.status === 'finalized') {
          setScoreCard(myRes.data.score_card);
          const rd = {};
          myRes.data.round_scores.forEach((rs) => {
            rd[rs.round_number] = roundFromServer(rs);
          });
          setRoundData(rd);
          setLoading(false);
          return;
        }

        if (!isEarlyResult(f) && f.status !== 'active') {
          setRestriction('This fight is not available for scoring.');
          setLoading(false);
          return;
        }

        if (!myRes.data.score_card) {
          const createRes = await createScorecard(fightId, token);
          if (cancelled) return;
          setScoreCard(createRes.data.score_card);
          setRoundData({});
        } else {
          setScoreCard(myRes.data.score_card);
          const rd = {};
          myRes.data.round_scores.forEach((rs) => {
            rd[rs.round_number] = roundFromServer(rs);
          });
          setRoundData(rd);
        }

        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        const msg = err.response?.data?.message || 'Failed to load the scorecard';
        setRestriction(msg);
        setLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [fightId, token, user]);

  // Polling cada 10 s: detecta cambios en el resultado/estado de la pelea
  // (p. ej. fin anticipado) para bloquear asaltos posteriores al knockout.
  useEffect(() => {
    if (!token || !fight || !scoreCard || isFinalized) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await getFightById(fightId, token);
        if (cancelled) return;
        const updated = res.data;

        setFight((prev) => {
          if (!prev) return prev;
          const changed =
            updated.result_type !== prev.result_type ||
            updated.result_round !== prev.result_round ||
            updated.result_winner !== prev.result_winner ||
            updated.status !== prev.status;
          if (changed && updated.result_type && isEarlyResult(updated)) {
            const label = RESULT_TYPE_LABELS[updated.result_type] || updated.result_type;
            setFightUpdateMessage(
              `Fight ended by ${label} in round ${updated.result_round}. ` +
              `You can complete your scorecard through round ${updated.result_round}. ` +
              `Rounds after the knockout are unavailable.`
            );
          }
          return changed ? updated : prev;
        });
      } catch {
        /* polling should not break the UI */
      }
    };

    const interval = setInterval(poll, 10000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [fightId, token, scoreCard, isFinalized, fight?.result_type]);

  // Actualiza un campo de un asalto en el estado local (bloqueado si está finalizada).
  const updateRound = useCallback((roundNum, field, value) => {
    if (isFinalized) return;
    setRoundData((prev) => {
      const current = prev[roundNum] || { score_red: null, score_blue: null, notes: '' };
      return { ...prev, [roundNum]: { ...current, [field]: value } };
    });
    setRoundErrors((prev) => {
      const next = { ...prev };
      delete next[roundNum];
      return next;
    });
  }, [isFinalized]);

  // Al salir del campo valida la regla 10-point-must (6–10 con un 10 obligatorio)
  // y autoguarda el asalto completo.
  const handleBlur = useCallback(async (roundNum) => {
    if (isFinalized) return;
    const data = roundData[roundNum];
    if (!data || data.score_red == null || data.score_blue == null) return;

    const sRed = Number(data.score_red);
    const sBlue = Number(data.score_blue);

    const validation = validateRoundScore(sRed, sBlue);
    if (!validation.valid) {
      setRoundErrors((prev) => ({ ...prev, [roundNum]: validation.message }));
      return;
    }

    setSavingRound(roundNum);
    try {
      await saveRound(scoreCard.id, { round_number: roundNum, ...data }, token);
      setJustSavedRound(roundNum);
      if (timersRef.current[roundNum]) clearTimeout(timersRef.current[roundNum]);
      timersRef.current[roundNum] = setTimeout(() => {
        setJustSavedRound((prev) => (prev === roundNum ? null : prev));
      }, 2000);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save';
      if (msg.includes('finalizada')) {
        setError('The scorecard has already been submitted and cannot be modified.');
      } else {
        setRoundErrors((prev) => ({ ...prev, [roundNum]: msg }));
      }
    } finally {
      setSavingRound((prev) => (prev === roundNum ? null : prev));
    }
  }, [roundData, scoreCard, token, isFinalized]);

  // Cambio de deducción: el descuento NUNCA toca el score del round; sólo se
  // guarda aparte y se descuenta del total acumulado de la tarjeta. Autoguarda.
  const handleDeductionChange = useCallback(async (roundNum, field, value) => {
    if (isFinalized) return;
    const data = roundData[roundNum] || { score_red: null, score_blue: null, notes: '' };
    const next = { ...data, [field]: Number(value) };

    const sRed = next.score_red != null && next.score_red !== '' ? Number(next.score_red) : null;
    const sBlue = next.score_blue != null && next.score_blue !== '' ? Number(next.score_blue) : null;

    // El descuento sólo puede ser 0, 1 o 2. Con scores en 6–10 el puntaje final
    // nunca puede caer por debajo de 1 (mínimo 6-2=4), invariante que también
    // garantiza la constraint chk_round_final_scores_min en la base.
    if (next.deduction_red < 0 || next.deduction_blue < 0
      || next.deduction_red > MAX_DEDUCTION || next.deduction_blue > MAX_DEDUCTION) {
      setRoundErrors((prev) => ({
        ...prev,
        [roundNum]: `The deduction must be 0, 1 or ${MAX_DEDUCTION}`,
      }));
      return;
    }

    setRoundData((prev) => ({ ...prev, [roundNum]: next }));
    setRoundErrors((prev) => {
      const n = { ...prev };
      delete n[roundNum];
      return n;
    });

    if (sRed == null || sBlue == null || !validateRoundScore(sRed, sBlue).valid) return;

    setSavingRound(roundNum);
    try {
      await saveRound(scoreCard.id, { round_number: roundNum, ...next }, token);
      setJustSavedRound(roundNum);
      if (timersRef.current[roundNum]) clearTimeout(timersRef.current[roundNum]);
      timersRef.current[roundNum] = setTimeout(() => {
        setJustSavedRound((prev) => (prev === roundNum ? null : prev));
      }, 2000);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save';
      setRoundErrors((prev) => ({ ...prev, [roundNum]: msg }));
    } finally {
      setSavingRound((prev) => (prev === roundNum ? null : prev));
    }
  }, [roundData, scoreCard, token, isFinalized]);

  // Envía la tarjeta final (irreversible) y navega al resumen con toast.
  const handleFinalize = async () => {
    setFinalizing(true);
    setError(null);
    try {
      const res = await finalizeScorecard(scoreCard.id, token);
      setScoreCard(res.data.scorecard);
      setShowConfirmModal(false);
      navigate(`/scoring/${fightId}`, {
        state: { toast: { type: 'success', message: 'Your scorecard was submitted successfully and is ready for review.' } },
        replace: true,
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to submit the scorecard');
    } finally {
      setFinalizing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-100 dark:border-[#1E293B] px-10 py-12 text-center max-w-md w-full">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-slate-200 dark:border-slate-700 border-t-wbo-700 mx-auto" />
          <span className="ml-3 text-slate-500 dark:text-[#94A3B8] text-sm">Loading scorecard...</span>
        </div>
      </div>
    );
  }

  if (restriction) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-xl p-6 text-center">
          <p className="text-amber-800 dark:text-amber-300 font-medium m-0">{restriction}</p>
          <button
            className="mt-4 px-5 py-2.5 bg-wbo-700 text-white rounded-lg text-sm font-semibold hover:bg-wbo-800 transition-colors"
            onClick={() => navigate(-1)}
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  if (!fight || !scoreCard) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <p className="text-slate-400 dark:text-[#64748B] py-10 text-center m-0">The fight information could not be loaded.</p>
      </div>
    );
  }

  // Etiqueta de rol y diferencia de puntos para el resumen en modo lectura.
  const roleLabel = user?.role === 'judge' ? 'Judge' : user?.role || '\u2014';
  const diff = scoreCard?.total_score_red != null && scoreCard?.total_score_blue != null
    ? Math.abs(scoreCard.total_score_red - scoreCard.total_score_blue)
    : '\u2014';

  if (isFinalized) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-14 space-y-8 md:space-y-10 animate-[fadeIn_0.3s_ease-out]">

        {/* ── Fight Header Card ── */}
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-sm p-5 sm:p-6 animate-[fadeIn_0.3s_ease-out]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-[#F8FAFC] m-0 leading-tight tracking-tight">
                {fight.event_name}
              </h1>
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-1 m-0">
                {fight.boxer_red} <span className="text-slate-400 dark:text-slate-500 font-normal">vs</span> {fight.boxer_blue}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 ring-1 ring-blue-200 dark:ring-blue-800/50 shrink-0 self-start sm:self-center">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              Completed
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 pt-4 border-t border-slate-100 dark:border-[#1E293B]">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
              <span className="text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Date:</span> {formatDate(fight.scheduled_date)}
              </span>
            </div>
            {fight.weight_class && (
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" />
                </svg>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Weight Class:</span> {fight.weight_class}
                </span>
              </div>
            )}
            {fight.venue && (
              <div className="flex items-center gap-2">
                <MapPinIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Venue:</span> {fight.venue}
                </span>
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl p-4 animate-[fadeIn_0.3s_ease-out]">
            <p className="text-red-700 dark:text-red-300 text-sm m-0">{error}</p>
          </div>
        )}

        {earlyEnded && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl p-4 flex items-start gap-3 animate-[fadeIn_0.3s_ease-out]">
            <ExclamationTriangleIcon className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-red-700 dark:text-red-300 m-0">
                Fight ended by {RESULT_TYPE_LABELS[fight.result_type] || fight.result_type} in round {fight.result_round}.
              </p>
              <p className="text-xs text-red-600/90 dark:text-red-400/90 m-0 mt-0.5">
                Scorecard scored on the {totalRounds} rounds actually contested.
              </p>
            </div>
          </div>
        )}

        <SuccessHero submittedAt={formatDateTime(scoreCard.submitted_at)} />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5 animate-[fadeIn_0.5s_ease-out]">
          <ResultCard
            label="Red Total (after deductions)"
            value={scoreCard.total_score_red}
            icon="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
            accent="red"
          />
          <ResultCard
            label="Blue Total (after deductions)"
            value={scoreCard.total_score_blue}
            icon="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
            accent="blue"
          />
          <ResultCard
            label="Winner"
            value={scoreCard.winner || 'Draw'}
            icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
            accent="amber"
          />
          <ResultCard
            label="Difference"
            value={diff === '\u2014' ? diff : `${diff} pts`}
            icon="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
            accent="emerald"
          />
        </div>

        <div className="animate-[fadeIn_0.6s_ease-out]">
          <RoundsTable fight={fight} roundData={roundData} totalRounds={totalRounds} />
        </div>

        <div className="animate-[fadeIn_0.6s_ease-out]">
          <FightSummaryCard fight={fight} roleLabel={roleLabel} />
        </div>

        <ActionButtons navigate={navigate} />
      </div>
    );
  }

  return (
    <div className="bg-[#F5F7FB] dark:bg-[#0B1120] min-h-screen -mx-4 sm:-mx-6 lg:-mx-8 -mt-5 sm:-mt-6 -mb-5 sm:-mb-6 px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-12 sm:pb-16 animate-[fadeIn_0.4s_ease-out]">
      <div className="max-w-6xl mx-auto space-y-6">

        <div className="mb-1">
          <BackButton fallbackRoute="/scoring/live" />
        </div>

        <DraftHeader fight={fight} allComplete={allComplete} />

        {earlyEnded && (
          <div className={`rounded-xl p-4 flex items-start gap-3 animate-[fadeIn_0.3s_ease-out] border ${
            fightUpdateMessage
              ? 'bg-red-100 dark:bg-red-900/30 border-red-300 dark:border-red-700/50 shadow-md'
              : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/40'
          }`}>
            <ExclamationTriangleIcon className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-red-700 dark:text-red-300 m-0">
                {fightUpdateMessage
                  ? `Fight ended by ${RESULT_TYPE_LABELS[fight.result_type] || fight.result_type} in round ${fight.result_round}.`
                  : `The fight ended by ${RESULT_TYPE_LABELS[fight.result_type] || fight.result_type} in round ${fight.result_round}.`
                }
              </p>
              <p className="text-xs text-red-600/90 dark:text-red-400/90 m-0 mt-0.5">
                {fightUpdateMessage
                  ? `You can complete your scorecard through round ${totalRounds}. Rounds after the knockout are unavailable.`
                  : `Only the rounds actually contested are scored (up to round ${totalRounds}). Later rounds are blocked.`
                }
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl p-4 animate-[fadeIn_0.3s_ease-out]">
            <p className="text-red-700 dark:text-red-300 text-sm m-0">{error}</p>
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-6">
          <div className="flex-1 min-w-0 space-y-6">

            <ProgressCard
              completedRounds={completedRounds}
              totalRounds={totalRounds}
              progressPct={progressPct}
              allComplete={allComplete}
            />

            {/* ── Puntuación por Round ── */}
            <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-700 shadow-md overflow-hidden animate-[fadeIn_0.4s_ease-out]">
              <div className="px-5 sm:px-6 py-4 flex items-center gap-3 border-b border-slate-100 dark:border-[#1E293B] bg-gradient-to-r from-wbo-50/70 to-transparent dark:from-wbo-900/10">
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-wbo-700 to-wbo-800 flex items-center justify-center shrink-0 shadow-sm">
                  <ClipboardDocumentCheckIcon className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Score by Round</h3>
                  <p className="text-xs text-slate-400 dark:text-[#64748B] m-0">Complete the score for each boxer</p>
                </div>
              </div>

              <div className="xl:hidden px-5 sm:px-6 py-3 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#0B1120] border-b border-slate-100 dark:border-[#1E293B]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ring-1 ${
                    allComplete
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 ring-emerald-200 dark:ring-emerald-800/40'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 ring-amber-200 dark:ring-amber-800/40'
                  }`}>
                    {allComplete ? <CheckIcon className="w-3 h-3" /> : <ClockIcon className="w-3 h-3" />}
                    {allComplete ? 'Ready' : `${completedRounds}/${totalRounds}`}
                  </span>
                </div>
                <div className="w-24 h-2 bg-slate-200 dark:bg-[#1E293B] rounded-full overflow-hidden shrink-0">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${allComplete ? 'bg-emerald-500' : 'bg-wbo-600'}`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                {Array.from({ length: totalRounds }, (_, i) => {
                  const rn = i + 1;
                  const data = roundData[rn] || {};
                  const saving = savingRound === rn;
                  const saved = justSavedRound === rn;
                  const err = roundErrors[rn];
                  const redInvalid = data.score_red != null && data.score_red !== '' && !isAllowedRoundScore(data.score_red);
                  const blueInvalid = data.score_blue != null && data.score_blue !== '' && !isAllowedRoundScore(data.score_blue);

                  return (
                    <div
                      key={rn}
                      className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-sm hover:shadow-md hover:border-slate-300 dark:hover:border-[#334155] transition-all duration-200 animate-[fadeIn_0.4s_ease-out]"
                      style={{ animationDelay: `${i * 70}ms` }}
                    >
                      <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-[#1E293B] rounded-t-2xl bg-slate-50/60 dark:bg-[#0B1120]/50 flex flex-wrap items-center justify-between gap-2">
                        <DraftRoundBadge roundNumber={rn} />
                        <div className="flex items-center gap-3 text-xs">
                          {saving && (
                            <span className="inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500 font-medium">
                              <span className="animate-spin h-3 w-3 border-2 border-slate-300 dark:border-slate-600 border-t-slate-500 dark:border-t-slate-300 rounded-full" />
                              Saving...
                            </span>
                          )}
                          {saved && (
                            <span className="inline-flex items-center gap-1 text-green-600 dark:text-green-400 font-semibold">
                              <CheckIcon className="w-3.5 h-3.5" />
                              Saved
                            </span>
                          )}
                          {err && (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                              <ExclamationTriangleIcon className="w-3.5 h-3.5" />
                              {err.length > 40 ? err.slice(0, 40) + '…' : err}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-4 sm:p-5 grid grid-cols-2 xl:grid-cols-[1fr_1fr_1.6fr] gap-4">
                        <div>
                          <label className="flex items-center gap-1.5 mb-2 text-xs font-semibold text-slate-600 dark:text-[#94A3B8]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 ring-1 ring-red-200/70 dark:ring-red-800/40 text-[10px] font-bold uppercase tracking-wide">Red</span>
                            <span className="truncate">{fight.boxer_red}</span>
                          </label>
                          <input
                            type="number"
                            min={MIN_SCORE}
                            max={MAX_SCORE}
                            inputMode="numeric"
                            value={data.score_red ?? ''}
                            onChange={(e) => updateRound(rn, 'score_red', e.target.value === '' ? null : Number(e.target.value))}
                            onBlur={() => handleBlur(rn)}
                            onFocus={scrollToField}
                            disabled={isFinalized}
                            placeholder="10"
                            className={redInvalid ? inputRedError : inputRedBase}
                          />
                          {redInvalid && (
                            <p className="mt-2 text-xs font-semibold text-red-600 dark:text-red-400">{INVALID_ROUND_SCORE_MESSAGE}</p>
                          )}
                          <div className="mt-2.5 block">
                            <span id={`ded-red-label-${rn}`} className="block text-[11px] font-semibold text-slate-600 dark:text-[#94A3B8] mb-1 leading-snug">Deduction (points)</span>
                            <DeductionSelect
                              value={data.deduction_red ?? 0}
                              onChange={(v) => handleDeductionChange(rn, 'deduction_red', v)}
                              disabled={isFinalized}
                              labelId={`ded-red-label-${rn}`}
                              listboxLabel={`Deduction (points) for the red boxer (${fight.boxer_red})`}
                            />
                          </div>
                          <p className={`mt-1 text-[11px] font-semibold m-0 ${data.deduction_red > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-400 dark:text-[#64748B]'}`} title="This deduction is applied to the card total only. The round score is unchanged.">
                            {data.deduction_red > 0
                              ? <>Deduction <span className="mx-0.5 inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-[9px] font-bold align-middle">-{data.deduction_red}</span> applied to card total</>
                              : 'No deduction'}
                          </p>
                        </div>
                        <div>
                          <label className="flex items-center gap-1.5 mb-2 text-xs font-semibold text-slate-600 dark:text-[#94A3B8]">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 ring-1 ring-blue-200/70 dark:ring-blue-800/40 text-[10px] font-bold uppercase tracking-wide">Blue</span>
                            <span className="truncate">{fight.boxer_blue}</span>
                          </label>
                          <input
                            type="number"
                            min={MIN_SCORE}
                            max={MAX_SCORE}
                            inputMode="numeric"
                            value={data.score_blue ?? ''}
                            onChange={(e) => updateRound(rn, 'score_blue', e.target.value === '' ? null : Number(e.target.value))}
                            onBlur={() => handleBlur(rn)}
                            onFocus={scrollToField}
                            disabled={isFinalized}
                            placeholder="10"
                            className={blueInvalid ? inputBlueError : inputBlueBase}
                          />
                          {blueInvalid && (
                            <p className="mt-2 text-xs font-semibold text-red-600 dark:text-red-400">{INVALID_ROUND_SCORE_MESSAGE}</p>
                          )}
                          <div className="mt-2.5 block">
                            <span id={`ded-blue-label-${rn}`} className="block text-[11px] font-semibold text-slate-600 dark:text-[#94A3B8] mb-1 leading-snug">Deduction (points)</span>
                            <DeductionSelect
                              value={data.deduction_blue ?? 0}
                              onChange={(v) => handleDeductionChange(rn, 'deduction_blue', v)}
                              disabled={isFinalized}
                              labelId={`ded-blue-label-${rn}`}
                              listboxLabel={`Deduction (points) for the blue boxer (${fight.boxer_blue})`}
                            />
                          </div>
                          <p className={`mt-1 text-[11px] font-semibold m-0 ${data.deduction_blue > 0 ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400 dark:text-[#64748B]'}`} title="This deduction is applied to the card total only. The round score is unchanged.">
                            {data.deduction_blue > 0
                              ? <>Deduction <span className="mx-0.5 inline-flex items-center px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[9px] font-bold align-middle">-{data.deduction_blue}</span> applied to card total</>
                              : 'No deduction'}
                          </p>
                        </div>
                        <div className="col-span-2 xl:col-span-1">
                          <label className="flex items-center gap-1.5 mb-2 text-xs font-semibold text-slate-600 dark:text-[#94A3B8]">
                            <ChatBubbleOvalLeftIcon className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                            Notes
                          </label>
                          <textarea
                            rows={2}
                            value={data.notes || ''}
                            onChange={(e) => updateRound(rn, 'notes', e.target.value)}
                            onBlur={() => handleBlur(rn)}
                            onFocus={scrollToField}
                            disabled={isFinalized}
                            placeholder="Add round observations..."
                            className={notesInputBase}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── Footer ── */}
            <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-md p-5 sm:p-6 animate-[fadeIn_0.5s_ease-out]">
              <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-100 dark:border-[#1E293B] mb-5">
                <svg className="w-4 h-4 text-wbo-700 dark:text-wbo-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                </svg>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8] m-0 leading-relaxed">
                  Review your score before submitting. Once submitted, it cannot be modified.
                </p>
              </div>
              <div className="flex justify-center">
                <PageActionButton
                  onClick={() => setShowConfirmModal(true)}
                  disabled={!allComplete || finalizing}
                  loading={finalizing}
                  icon={CheckIcon}
                  className="w-full sm:w-auto !py-4 text-base shadow-md"
                >
                  {finalizing ? 'Submitting scorecard...' : 'Submit Official Scorecard'}
                </PageActionButton>
              </div>
            </div>

          </div>

          <aside className="hidden xl:block w-72 shrink-0">
            <SummarySidebar
              completedRounds={completedRounds}
              totalRounds={totalRounds}
              allComplete={allComplete}
            />
          </aside>
        </div>

        <ConfirmModal
          isOpen={showConfirmModal}
          onClose={() => { if (!finalizing) setShowConfirmModal(false); }}
          onConfirm={handleFinalize}
          title="Submit final scorecard"
          description="Once submitted, the scorecard cannot be modified. Do you want to continue?"
          confirmLabel={finalizing ? 'Submitting...' : 'Submit'}
          type="warning"
          loading={finalizing}
        />
      </div>
    </div>
  );
};

export default ScoreFight;
