import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getFightAnalysis } from '../../services/fightService';
import { getFightAssignments } from '../../services/judgeService';
import { getEffectiveTotalRounds, isEarlyResult } from '../../utils/fightResult';
import { getPerformanceRating } from '../../utils/performanceRating';
import BackButton from '../../components/common/BackButton';
import { Skeleton } from '../../components/common/Skeletons';
import { JudgeIcon, WeightIcon, RoundsIcon } from '../../components/common/icons';
import MatchBadge, { MatchLegend } from '../../components/analysis/MatchBadge';
import {
  CalendarIcon,
  MapPinIcon,
  BoltIcon,
  ChartBarIcon,
  ClipboardDocumentCheckIcon,
  ExclamationTriangleIcon,
  UserGroupIcon,
  TrophyIcon,
  CheckBadgeIcon,
  ScaleIcon,
  XCircleIcon,
  ArrowTrendingUpIcon,
} from '@heroicons/react/24/outline';

// ─── Análisis de Pelea ──────────────────────────────────────────────────────
// Ruta: "/analysis/:fightId". Compara las tarjetas de los jueces contra la
// tarjeta oficial asalto por asalto: aciertos exactos, coincidencia de
// ganador y rendimiento por juez. Usa utilidades de estado de pelea
// (getEffectiveTotalRounds, isEarlyResult) y consume getFightAnalysis
// (fightService). Los jueces de evaluación solo ven su propio análisis.

// Wrapper de página con fondo y márgenes negativos para la vista completa.
const pageWrapper =
  'bg-[#F5F7FB] dark:bg-[#0B1120] min-h-screen -mx-4 sm:-mx-6 lg:-mx-8 -mt-5 sm:-mt-6 -mb-5 sm:-mb-6 px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-12 sm:pb-16';

const formatDate = (d) => {
  if (!d) return '\u2014';
  return new Date(d).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
};

const initials = (name = '') =>
  name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

const WinnerBadge = ({ winner }) => {
  if (winner === 'red') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 ring-1 ring-red-200 dark:ring-red-800/50 shadow-sm">
        <span className="w-2 h-2 rounded-sm bg-red-500" />
        Red
      </span>
    );
  }
  if (winner === 'blue') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 ring-1 ring-blue-200 dark:ring-blue-800/50 shadow-sm">
        <span className="w-2 h-2 rounded-sm bg-blue-500" />
        Blue
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 ring-1 ring-slate-200 dark:ring-slate-600 shadow-sm">
      Draw
    </span>
  );
};

const LoadingState = () => (
  <div className={`${pageWrapper} py-6`}>
    <div className="space-y-6">
      <Skeleton className="h-8 w-64" />
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Skeleton className="h-64 rounded-2xl xl:col-span-2" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
      <Skeleton className="h-36 rounded-2xl" />
    </div>
  </div>
);

const ErrorState = ({ message, onBack }) => (
  <div className={`${pageWrapper} flex items-center justify-center min-h-[60vh]`}>
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-100 dark:border-[#1E293B] px-10 py-12 text-center max-w-md w-full shadow-md animate-[fadeIn_0.3s_ease-out]">
      <div className="w-14 h-14 rounded-full bg-red-50 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-5">
        <ExclamationTriangleIcon className="w-7 h-7 text-red-500 dark:text-red-400" />
      </div>
      <p className="text-slate-800 dark:text-[#F8FAFC] font-semibold text-base leading-relaxed m-0">{message}</p>
      <button
        onClick={onBack}
        className="mt-6 px-8 py-2.5 min-h-11 bg-wbo-700 text-white rounded-xl text-sm font-bold shadow-sm hover:bg-wbo-800 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-200"
      >
        Back
      </button>
    </div>
  </div>
);

const EmptyState = ({ onBack }) => (
  <div className={`${pageWrapper} flex items-center justify-center min-h-[60vh]`}>
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-100 dark:border-[#1E293B] px-10 py-12 text-center max-w-md w-full shadow-md animate-[fadeIn_0.3s_ease-out]">
      <div className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-700/50 flex items-center justify-center mx-auto mb-5">
        <ChartBarIcon className="w-7 h-7 text-slate-400 dark:text-slate-500" />
      </div>
      <p className="text-slate-500 dark:text-slate-400 font-medium text-sm m-0">No results exist for this fight.</p>
      <button
        onClick={onBack}
        className="mt-6 px-8 py-2.5 min-h-11 bg-wbo-700 text-white rounded-xl text-sm font-bold shadow-sm hover:bg-wbo-800 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-200"
      >
        Back
      </button>
    </div>
  </div>
);

const statAccents = {
  blue: { border: 'border-t-blue-500', chip: 'bg-blue-50 dark:bg-blue-900/20', color: 'text-blue-600 dark:text-blue-400', value: 'text-blue-700 dark:text-blue-400' },
  violet: { border: 'border-t-violet-500', chip: 'bg-violet-50 dark:bg-violet-900/20', color: 'text-violet-600 dark:text-violet-400', value: 'text-violet-700 dark:text-violet-400' },
  emerald: { border: 'border-t-emerald-500', chip: 'bg-emerald-50 dark:bg-emerald-900/20', color: 'text-emerald-600 dark:text-emerald-400', value: 'text-emerald-600 dark:text-emerald-400' },
  red: { border: 'border-t-red-500', chip: 'bg-red-50 dark:bg-red-900/20', color: 'text-red-600 dark:text-red-400', value: 'text-red-700 dark:text-red-400' },
  slate: { border: 'border-t-slate-400 dark:border-t-slate-500', chip: 'bg-slate-100 dark:bg-slate-700/30', color: 'text-slate-500 dark:text-slate-400', value: 'text-slate-700 dark:text-slate-300' },
  gold: { border: 'border-t-gold', chip: 'bg-gold/10', color: 'text-gold-dark dark:text-gold-light', value: 'text-gold-dark dark:text-gold-light' },
  amber: { border: 'border-t-amber-500', chip: 'bg-amber-50 dark:bg-amber-900/20', color: 'text-amber-600 dark:text-amber-500', value: 'text-amber-600 dark:text-amber-500' },
};

// Métricas globales del resumen y su acento visual en las StatCard.
const statItems = [
  { key: 'total_judges', label: 'Judges analyzed', icon: JudgeIcon, accent: 'blue' },
  { key: 'total_rounds', label: 'Rounds analyzed', icon: RoundsIcon, accent: 'violet' },
  // 'exact', 'same_winner' y 'different' son el desglose EXCLUSIVO por categoría:
  // cada comparación pertenece a una sola de las tres y suman comparisons_total.
  { key: 'exact', label: 'Exact matches', icon: CheckBadgeIcon, accent: 'emerald' },
  { key: 'same_winner', label: 'Same (winner)', icon: ScaleIcon, accent: 'blue' },
  { key: 'different', label: 'Different', icon: XCircleIcon, accent: 'slate' },
  { key: 'general_inconsistency', label: 'Inconsistency', icon: ExclamationTriangleIcon, accent: 'violet' },
  { key: 'fights_ok', label: 'Perfect scorecards', icon: TrophyIcon, accent: 'gold' },
];

const StatCard = ({ icon: Icon, label, value, accent = 'slate', delay = 0 }) => {
  const a = statAccents[accent];
  return (
    <div
      className={`bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] ${a.border} shadow-md p-4 sm:p-5 transition-all duration-200 hover:shadow-lg hover:-translate-y-1 animate-[fadeIn_0.4s_ease-out] group`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className={`w-9 h-9 rounded-xl ${a.chip} flex items-center justify-center mb-3 transition-transform duration-200 group-hover:scale-110`}>
        <Icon className={`w-5 h-5 ${a.color}`} />
      </div>
      <p className={`text-2xl sm:text-3xl font-extrabold ${a.value} m-0 leading-none tabular-nums`}>{value}</p>
      <p className="text-[10px] font-semibold text-slate-500 dark:text-[#64748B] uppercase tracking-wider mt-1.5 m-0">{label}</p>
    </div>
  );
};

const AnalysisHeader = ({ fight }) => {
  const effectiveRounds = fight ? getEffectiveTotalRounds(fight) : 0;
  const early = fight ? isEarlyResult(fight) : false;
  const infoItems = [
    { icon: CalendarIcon, label: 'Date', value: formatDate(fight?.scheduled_date) },
    { icon: MapPinIcon, label: 'Venue', value: fight?.venue || '\u2014' },
    { icon: WeightIcon, label: 'Weight Class', value: fight?.weight_class || '\u2014' },
    {
      icon: RoundsIcon,
      label: 'Rounds',
      value: `${effectiveRounds} of ${fight?.total_rounds ?? 0} rounds${early && fight?.result_round ? ` (end R${fight.result_round})` : ''}`,
    },
  ];

  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-lg overflow-hidden animate-[fadeIn_0.3s_ease-out]">
      <div className="relative bg-gradient-to-r from-wbo-800 via-wbo-700 to-wbo-800 px-6 py-6 sm:px-8">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-white/10 ring-1 ring-white/20 flex items-center justify-center shrink-0 shadow-inner">
            <ChartBarIcon className="w-7 h-7 text-red-200" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-widest text-red-300 mb-1 m-0">Fight Analysis</p>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white m-0 leading-tight tracking-tight">
              {fight?.boxer_red} <span className="text-red-300 font-semibold">vs</span> {fight?.boxer_blue}
            </h1>
            <p className="text-sm text-red-100/90 mt-0.5 m-0">{fight?.event_name}</p>
          </div>
          <div className="ml-auto shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-gold/15 text-gold-dark dark:text-gold-light ring-1 ring-gold/30">
              <span className="w-1.5 h-1.5 rounded-full bg-gold-dark dark:bg-gold-light" />
              Analyzed
            </span>
          </div>
        </div>
      </div>
      <div className="px-6 py-4 sm:px-8 grid grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/70 dark:bg-[#0B1120] border-t border-slate-100 dark:border-[#1E293B]">
        {infoItems.map((item) => (
          <div key={item.label} className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#1F2937] border border-slate-200 dark:border-[#1E293B] flex items-center justify-center shrink-0 shadow-sm">
              <item.icon className="w-4 h-4 text-wbo-700 dark:text-wbo-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#64748B] m-0">{item.label}</p>
              <p className="text-sm font-bold text-slate-800 dark:text-[#F8FAFC] truncate m-0">{item.value}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const SectionCard = ({ Icon, title, description, children, delay = 0 }) => (
  <div
    className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-700 shadow-md overflow-hidden animate-[fadeIn_0.45s_ease-out]"
    style={{ animationDelay: `${delay}ms` }}
  >
    <div className="px-5 sm:px-6 py-4 flex items-center gap-3 border-b border-slate-100 dark:border-[#1E293B] bg-gradient-to-r from-wbo-50/70 to-transparent dark:from-wbo-900/10">
      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-wbo-700 to-wbo-800 flex items-center justify-center shrink-0 shadow-sm">
        <Icon className="w-4 h-4 text-white" />
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">{title}</h3>
        {description && <p className="text-xs text-slate-400 dark:text-[#64748B] m-0">{description}</p>}
      </div>
    </div>
    {children}
  </div>
);

const RoundBadge = ({ roundNumber }) => (
  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-wbo-50 dark:bg-wbo-900/20 text-wbo-700 dark:text-wbo-300 ring-1 ring-wbo-200/60 dark:ring-wbo-800/40">
    R{roundNumber}
  </span>
);

const OfficialCardTable = ({ fight, card }) => {
  const overallWinner =
    card.total_score_red > card.total_score_blue ? 'red' : card.total_score_blue > card.total_score_red ? 'blue' : 'draw';

  return (
    <SectionCard Icon={ClipboardDocumentCheckIcon} title="Official Result" description="Official scorecard totals">
      {/* Mobile: card layout */}
      <div className="md:hidden">
        <div className="p-4">
          <div className="rounded-2xl border border-slate-200 dark:border-[#1E293B] overflow-hidden">
            <div className="px-4 py-3 bg-gradient-to-r from-wbo-700 to-wbo-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-red-500" />
                <span className="text-xs font-bold text-white truncate max-w-[120px]">{fight.boxer_red}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white truncate max-w-[120px] text-right">{fight.boxer_blue}</span>
                <span className="w-3 h-3 rounded-full bg-blue-500" />
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
              {card.rounds.map((r, i) => (
                <div key={r.round_number} className={`flex items-center px-4 py-2.5 ${i % 2 === 0 ? 'bg-white dark:bg-[#111827]' : 'bg-slate-50/60 dark:bg-[#0B1120]/40'}`}>
                  <span className="w-10 shrink-0">
                    <span className="inline-flex items-center justify-center w-8 h-6 rounded-md bg-wbo-50 dark:bg-wbo-900/20 text-[11px] font-bold text-wbo-700 dark:text-wbo-300 ring-1 ring-wbo-200/60 dark:ring-wbo-800/40">
                      R{r.round_number}
                    </span>
                  </span>
                  <div className="flex-1 flex items-center justify-center">
                    <span className="text-lg font-extrabold text-red-700 dark:text-red-400 tabular-nums min-w-[2ch] text-center">{r.score_red}</span>
                    <span className="text-slate-300 dark:text-slate-600 font-bold mx-2">-</span>
                    <span className="text-lg font-extrabold text-blue-700 dark:text-blue-400 tabular-nums min-w-[2ch] text-center">{r.score_blue}</span>
                  </div>
                  <div className="w-16 shrink-0 flex justify-end">
                    {r.winner === 'red' && <span className="w-2.5 h-2.5 rounded-full bg-red-500" />}
                    {r.winner === 'blue' && <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />}
                    {r.winner === 'draw' && <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center px-4 py-3 bg-gradient-to-r from-amber-50 to-amber-50/80 dark:from-amber-900/10 dark:to-amber-900/5 border-t-2 border-amber-200/60 dark:border-amber-800/30">
              <span className="w-10 shrink-0 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400">Total</span>
              <div className="flex-1 flex items-center justify-center">
                <span className="text-2xl font-extrabold text-red-700 dark:text-red-400 tabular-nums min-w-[3ch] text-center">{card.total_score_red}</span>
                <span className="text-slate-300 dark:text-slate-600 font-bold mx-3">-</span>
                <span className="text-2xl font-extrabold text-blue-700 dark:text-blue-400 tabular-nums min-w-[3ch] text-center">{card.total_score_blue}</span>
              </div>
              <div className="w-16 shrink-0 flex justify-end">
                <WinnerBadge winner={overallWinner} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop: table layout */}
      <div className="hidden md:block overflow-x-auto scrollbar-thin">
        <table className="w-full text-sm min-w-[540px]">
          <thead>
            <tr className="bg-gradient-to-r from-wbo-700 to-wbo-800 text-white">
              <th className="sticky left-0 z-10 bg-wbo-800 px-5 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider">Round</th>
              <th className="px-5 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-red-200">{fight.boxer_red}</th>
              <th className="px-5 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-blue-200">{fight.boxer_blue}</th>
              <th className="px-5 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider">Winner</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
            {card.rounds.map((r, i) => (
              <tr key={r.round_number} className={`transition-colors duration-150 hover:bg-wbo-50/40 dark:hover:bg-[#1A2435] ${i % 2 === 1 ? 'bg-slate-50/60 dark:bg-[#0B1120]/40' : ''}`}>
                <td className={`sticky left-0 z-10 px-5 py-3 ${i % 2 === 1 ? 'bg-slate-50 dark:bg-[#0B1120]' : 'bg-white dark:bg-[#111827]'}`}><RoundBadge roundNumber={r.round_number} /></td>
                <td className="px-5 py-3 text-center text-base font-extrabold text-red-700 dark:text-red-400 tabular-nums">{r.score_red}</td>
                <td className="px-5 py-3 text-center text-base font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">{r.score_blue}</td>
                <td className="px-5 py-3 text-center"><WinnerBadge winner={r.winner} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-amber-50/80 dark:bg-amber-900/10 border-t-2 border-amber-200/60 dark:border-amber-800/30">
              <td className="sticky left-0 z-10 bg-amber-50 dark:bg-[#1E293B] px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400">Total</td>
              <td className="px-5 py-3.5 text-center text-2xl font-extrabold text-slate-900 dark:text-[#F8FAFC] tabular-nums">{card.total_score_red}</td>
              <td className="px-5 py-3.5 text-center text-2xl font-extrabold text-slate-900 dark:text-[#F8FAFC] tabular-nums">{card.total_score_blue}</td>
              <td className="px-5 py-3.5 text-center"><WinnerBadge winner={overallWinner} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </SectionCard>
  );
};

// Comparación de un asalto: tabla con columnas fijas para que los nombres
// queden a la izquierda y los puntajes/badges centrados, sin importar el largo
// del nombre ni la categoría. En móvil la tabla tiene scroll horizontal propio
// (min-w) para no cortar textos ni badges.
const RoundComparisonCard = ({ round, judges, summary }) => {
  // Conteo EXCLUSIVO por categoría. Las tres categorías son disjuntas, así que
  // suman el total de jueces de este round. 'same_winner' NO incluye a los
  // exact: cada comparación pertenece a una sola categoría.
  const exactCount = summary ? (summary.exact ?? summary.ok ?? 0) : 0;
  const sameWinnerCount = summary ? (summary.same_winner ?? 0) : 0;
  const differentCount = summary ? (summary.different ?? summary.errors ?? 0) : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-200 hover:border-slate-300 hover:shadow-md dark:border-[#1E293B] dark:hover:border-[#334155] animate-[fadeIn_0.4s_ease-out]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-3 dark:border-[#1E293B] dark:bg-[#0B1120]/50 sm:px-5">
        <div className="flex items-center gap-3">
          <RoundBadge roundNumber={round.round_number} />
          <span className="inline-flex items-center rounded-lg bg-red-50 px-3 py-1.5 text-base font-extrabold leading-none tabular-nums text-red-700 ring-1 ring-red-200/70 dark:bg-red-900/20 dark:text-red-300 dark:ring-red-800/40">{round.score_red}</span>
          <span className="text-sm font-bold text-slate-400 dark:text-slate-500">-</span>
          <span className="inline-flex items-center rounded-lg bg-blue-50 px-3 py-1.5 text-base font-extrabold leading-none tabular-nums text-blue-700 ring-1 ring-blue-200/70 dark:bg-blue-900/20 dark:text-blue-300 dark:ring-blue-800/40">{round.score_blue}</span>
        </div>
        <WinnerBadge winner={round.winner} />
      </div>

      <div className="flex-1 overflow-x-auto">
        <table className="w-full min-w-[380px] table-fixed text-sm">
          <colgroup>
            <col className="w-[44%]" />
            <col className="w-[24%]" />
            <col className="w-[32%]" />
          </colgroup>
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80 dark:border-[#1E293B] dark:bg-[#0B1120]">
              <th scope="col" className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#64748B] sm:px-5">Judge</th>
              <th scope="col" className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#64748B]">Scores</th>
              <th scope="col" className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#64748B]">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
            {judges.map((j) => {
              const jr = j.rounds?.find((r) => r.round_number === round.round_number);
              return (
                <tr key={j.id} className="h-14 align-middle transition-colors duration-150 hover:bg-wbo-50/30 dark:hover:bg-[#1A2435]/40">
                  <td className="px-4 py-2 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-wbo-700 to-wbo-800 text-[10px] font-bold text-white shadow-sm">
                        {initials(j.name)}
                      </span>
                      <span className="min-w-0 break-words text-[11px] font-semibold leading-tight text-slate-700 dark:text-slate-300">{j.name}</span>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-center">
                    {jr ? (
                      <span className="inline-flex items-center justify-center gap-1 font-extrabold tabular-nums">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400">{jr.score_red}</span>
                        <span className="text-slate-300 dark:text-slate-600">–</span>
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400">{jr.score_blue}</span>
                      </span>
                    ) : (
                      <span className="text-slate-300 dark:text-slate-600">—</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-center">
                    {jr ? (
                      <MatchBadge
                        category={jr.category}
                        matchExact={jr.match_exact}
                        matchWinner={jr.match_winner}
                        size="sm"
                      />
                    ) : (
                      <MatchBadge category="no_data" size="sm" />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {summary && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 dark:border-[#1E293B] dark:bg-[#0B1120]/40 sm:px-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#64748B]">Summary</span>
          <MatchBadge category="exact" count={exactCount} size="sm" />
          <MatchBadge category="same_winner" count={sameWinnerCount} size="sm" />
          <MatchBadge category="different" count={differentCount} size="sm" />
          {exactCount + sameWinnerCount + differentCount < judges.length && (
            <span className="ml-auto text-[10px] font-medium text-slate-400 dark:text-[#64748B]">
              analyzed judges only
            </span>
          )}
        </div>
      )}
    </div>
  );
};

const ProgressBar = ({ pct, gradient }) => (
  <div className="w-full h-2 bg-slate-100 dark:bg-[#1E293B] rounded-full overflow-hidden">
    <div className={`h-full rounded-full transition-all duration-700 ${gradient}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </div>
);

// Bloque uniforme para una métrica de coincidencia (EXACT / SAME (WINNER)).
// Ambas métricas comparten estructura, alto y alineación para que el porcentaje,
// la barra y el conteo queden ordenados y no se pisen entre sí en mobile.
const METRIC_TONES = {
  emerald: {
    wrap: 'border-emerald-100 dark:border-emerald-900/40 bg-emerald-50/60 dark:bg-emerald-900/10',
    icon: 'text-emerald-600 dark:text-emerald-400',
    value: 'text-emerald-700 dark:text-emerald-400',
    bar: 'bg-gradient-to-r from-emerald-500 to-emerald-600',
  },
  blue: {
    wrap: 'border-blue-100 dark:border-blue-900/40 bg-blue-50/60 dark:bg-blue-900/10',
    icon: 'text-blue-600 dark:text-blue-400',
    value: 'text-blue-700 dark:text-blue-400',
    bar: 'bg-gradient-to-r from-blue-500 to-blue-600',
  },
};

const AgreementMetric = ({ icon: Icon, label, description, pct, count, total, tone }) => {
  const t = METRIC_TONES[tone];
  return (
    <div className={`rounded-xl border p-3 ${t.wrap}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="inline-flex items-center gap-1.5 min-w-0 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-[#CBD5E1]">
          <Icon className={`w-3.5 h-3.5 shrink-0 ${t.icon}`} />
          <span className="truncate">{label}</span>
        </span>
        <span className={`text-lg font-extrabold tabular-nums shrink-0 ${t.value}`}>{pct}%</span>
      </div>
      <ProgressBar pct={pct} gradient={t.bar} />
      <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] mt-2 m-0 tabular-nums">
        <span className="font-bold text-slate-700 dark:text-slate-200">{count}</span> of {total} rounds
        <span className="text-slate-400 dark:text-[#64748B]"> · {description}</span>
      </p>
    </div>
  );
};

// Tarjeta de rendimiento de un juez. Si el juez está asignado a la pelea pero
// todavía no tiene análisis, se muestra una tarjeta "Sin análisis" en lugar de
// inventar métricas (el backend solo devuelve jueces con analysis_results).
const JudgePerformanceCard = ({ judge, index }) => {
  const cardShell =
    'bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-200 p-5 animate-[fadeIn_0.45s_ease-out]';

  if (judge.missing) {
    return (
      <div
        className={`${cardShell} border-t-slate-300 dark:border-t-slate-600`}
        style={{ animationDelay: `${index * 70}ms` }}
      >
        <div className="flex items-center gap-3 mb-4">
          <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-slate-400 to-slate-500 text-white text-sm font-bold flex items-center justify-center shrink-0 shadow-sm">
            {initials(judge.name)}
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-bold text-slate-700 dark:text-slate-300 break-words leading-tight m-0">{judge.name}</h4>
            <p className="text-[11px] text-slate-400 dark:text-[#64748B] mt-0.5 m-0">Assigned to this fight</p>
          </div>
          <MatchBadge category="no_data" size="sm" />
        </div>
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-3 py-4 text-center dark:border-slate-700 dark:bg-[#0B1120]/40">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 m-0">
            No analyzed scorecard for this fight.
          </p>
          <p className="text-[10px] leading-relaxed text-slate-400 dark:text-[#64748B] mt-1 m-0">
            Once their scorecard is analyzed, their metrics will appear here.
          </p>
        </div>
      </div>
    );
  }

  const perfect = judge.exact_errors === 0;
  // Clasificación de la inconsistencia individual por CANTIDAD de errores
  // (misma tabla de bandas que Performance History).
  const inconsistencyRating = getPerformanceRating(judge.exact_errors);
  return (
    <div
      className={`${cardShell} border-t-wbo-700`}
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <div className="flex items-center gap-3 mb-4">
        <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-wbo-700 to-wbo-800 text-white text-sm font-bold flex items-center justify-center shrink-0 shadow-sm">
          {initials(judge.name)}
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] break-words leading-tight m-0">{judge.name}</h4>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-xs font-extrabold tabular-nums">{judge.total_score_red}</span>
            <span className="text-slate-300 dark:text-slate-600 text-xs font-bold">–</span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 text-xs font-extrabold tabular-nums">{judge.total_score_blue}</span>
          </div>
        </div>
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ring-1 shrink-0 ${
          perfect
            ? 'bg-gold/10 text-gold-dark dark:text-gold-light ring-gold/30'
            : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 ring-amber-200 dark:ring-amber-800/40'
        }`}>
          {perfect ? (
            <>
              <TrophyIcon className="w-3.5 h-3.5" />
              Perfect
            </>
          ) : (
            <>
              <XCircleIcon className="w-3.5 h-3.5" />
              {judge.exact_errors} {judge.exact_errors === 1 ? 'error' : 'errors'}
            </>
          )}
        </span>
      </div>
      <div className="space-y-3">
        {/* Inconsistencia INDIVIDUAL del juez: se deriva de la cantidad de
            errores (entero) con la misma tabla de bandas que usa Performance
            History, para que ambas pantallas clasifiquen igual. */}
        <div className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border ${inconsistencyRating.bg} ${inconsistencyRating.border}`}>
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Inconsistency (individual)</span>
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold ${inconsistencyRating.color}`}>
            {inconsistencyRating.emoji} {judge.exact_errors} {judge.exact_errors === 1 ? 'error' : 'errors'}
            <span className="font-bold">· {inconsistencyRating.label}</span>
          </span>
        </div>

        {/* Métricas INCLUSIVAS: 'winner' cuenta también los asaltos exactos.
            Por eso se muestran separadas del desglose exclusivo de abajo. */}
        <AgreementMetric
          icon={CheckBadgeIcon}
          label="Exact"
          description="identical score on both boxers"
          pct={judge.exact_match_pct}
          count={judge.exact_matches}
          total={judge.exact_matches + judge.exact_errors}
          tone="emerald"
        />
        <AgreementMetric
          icon={ScaleIcon}
          label="Winner match"
          description="same winner; includes exact rounds"
          pct={judge.winner_match_pct}
          count={judge.winner_matches}
          total={judge.winner_matches + judge.winner_errors}
          tone="blue"
        />

        {/* Desglose EXCLUSIVO por categoría para este juez: cada comparación
            cuenta en una sola categoría, así que los tres suman rounds_total.
            La leyenda aclara que "Winner match" de arriba SÍ incluye los EXACT. */}
        <div className="pt-3 border-t border-slate-100 dark:border-[#1E293B]">
          <div className="flex flex-wrap items-center gap-2">
            <MatchBadge category="exact" count={judge.exact_matches ?? 0} size="sm" />
            <MatchBadge category="same_winner" count={judge.same_winner_matches ?? 0} size="sm" />
            <MatchBadge category="different" count={judge.different_matches ?? 0} size="sm" />
          </div>
          <p className="text-[10px] leading-relaxed text-slate-400 dark:text-[#64748B] mt-2 m-0">
            Round categories don't overlap and add up to {judge.exact_matches + (judge.same_winner_matches ?? 0) + (judge.different_matches ?? 0)} rounds.
                The "Winner match" metric above also includes the EXACT rounds.
          </p>
        </div>
      </div>
    </div>
  );
};

const FightAnalysis = () => {
  const { fightId } = useParams();
  const navigate = useNavigate();
  const { user, token } = useAuth();
  // Estado local: datos del análisis, asignaciones (para detectar jueces sin
  // análisis), flag de carga y mensaje de error.
  const [data, setData] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isStaff = user?.role === 'admin' || user?.role === 'supervisor';

  // Carga el análisis al montar (con flag para ignorar respuestas tardías).
  useEffect(() => {
    if (!token || !user) return;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await getFightAnalysis(fightId, token);
        if (cancelled) return;
        setData(res.data);
      } catch (err) {
        if (cancelled) return;
        const status = err.response?.status;
        const msg = err.response?.data?.message;
        if (status === 400 && msg) setError(msg);
        else if (status === 403 && msg) setError(msg);
        else setError(msg || 'Failed to load the analysis');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [fightId, token, user]);

  // Lista de jueces ASIGNADOS a la pelea. Solo staff la consulta: sirve para
  // mostrar el estado "Sin análisis" de un juez asignado, sin tocar cálculos.
  useEffect(() => {
    if (!token || !user || !isStaff) {
      setAssignments([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await getFightAssignments(fightId, token);
        if (!cancelled) setAssignments(Array.isArray(res.data) ? res.data : []);
      } catch {
        // Si falla, simplemente no se agregan jueces sin análisis.
        if (!cancelled) setAssignments([]);
      }
    })();
    return () => { cancelled = true; };
  }, [fightId, token, user, isStaff]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onBack={() => navigate(-1)} />;
  if (!data?.fight) return <EmptyState onBack={() => navigate(-1)} />;

  const { fight, summary, official_card, judges, per_round_summary, ignored_rounds } = data;

  // Un juez de evaluación solo ve su propio rendimiento; staff ve a todos.
  const analyzedJudges =
    user?.role === 'judge'
      ? judges.filter((j) => j.id === user.judge_id)
      : judges;

  // Jueces asignados que no tienen análisis: se agregan SOLO para staff y se
  // marcan con missing=true. No se inventan puntajes ni métricas.
  const missingJudges = isStaff
    ? assignments
        .filter((a) => !analyzedJudges.some((j) => j.id === a.judge_id))
        .map((a) => ({ id: a.judge_id, name: a.name, missing: true, rounds: [] }))
    : [];

  const visibleJudges = [...analyzedJudges, ...missingJudges];

  const early = isEarlyResult(fight);

  return (
    <div className={`${pageWrapper} animate-[fadeIn_0.3s_ease-out]`}>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="mb-1">
          <BackButton fallbackRoute="/fights" />
        </div>

        <AnalysisHeader fight={fight} />

        {early && fight?.result_round && (
          <div className="flex items-start gap-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-xl px-4 py-3 animate-[fadeIn_0.3s_ease-out]">
            <BoltIcon className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-sm text-amber-800 dark:text-amber-200 m-0 leading-relaxed">
              The fight officially ended in round {fight.result_round}. The analysis only considers rounds 1 through {fight.result_round}
              {ignored_rounds > 0 ? ` and there are ${ignored_rounds} ${ignored_rounds === 1 ? 'later score that will be ignored' : 'later scores that will be ignored'}.` : '.'}
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {statItems.map((s, i) => (
            <StatCard key={s.key} icon={s.icon} label={s.label} value={summary[s.key] ?? 0} accent={s.accent} delay={i * 60} />
          ))}
        </div>

        {official_card ? (
          <OfficialCardTable fight={fight} card={official_card} />
        ) : (
          <SectionCard Icon={ClipboardDocumentCheckIcon} title="Official Result" description="Official scorecard totals">
            <div className="px-5 py-10 text-center">
              <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-700/50 flex items-center justify-center mx-auto mb-3">
                <ClipboardDocumentCheckIcon className="w-6 h-6 text-slate-400 dark:text-slate-500" />
              </div>
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300 m-0">No official scorecard</p>
              <p className="text-xs text-slate-400 dark:text-[#64748B] mt-1 m-0">
                This fight has no official scorecard yet, so it cannot be compared with the judges.
              </p>
            </div>
          </SectionCard>
        )}

        {official_card && visibleJudges.length > 0 && (
          <SectionCard Icon={ScaleIcon} title="Comparison by Round" description="Official scorecard vs each judge, round by round">
            <div className="p-4 sm:p-5 space-y-4">
              {/* Leyenda fija: explica las tres categorías exclusivas una sola
                  vez, arriba de todas las tablas por asalto. */}
              <MatchLegend />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {official_card.rounds.map((r) => {
                  const pr = per_round_summary.find((p) => p.round_number === r.round_number);
                  return <RoundComparisonCard key={r.round_number} round={r} judges={visibleJudges} summary={pr} />;
                })}
              </div>
              {official_card.rounds.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center dark:border-slate-700 dark:bg-[#0B1120]/40">
                  <p className="text-sm font-semibold text-slate-600 dark:text-slate-300 m-0">No round-by-round scores available</p>
                  <p className="text-xs text-slate-400 dark:text-[#64748B] mt-1 m-0">
                    The official scorecard has totals but no per-round scores to compare.
                  </p>
                </div>
              )}
            </div>
          </SectionCard>
        )}

        {official_card && visibleJudges.length === 0 && (
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-sm p-12 text-center animate-[fadeIn_0.3s_ease-out]">
            <div className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-700/50 flex items-center justify-center mx-auto mb-4">
              <UserGroupIcon className="w-7 h-7 text-slate-400 dark:text-slate-500" />
            </div>
            <p className="text-slate-600 dark:text-slate-300 font-semibold text-sm m-0">
              {isStaff && assignments.length > 0
                ? 'No judge has been analyzed yet'
                : user?.role === 'judge'
                  ? 'No analysis available'
                  : 'No judges assigned'}
            </p>
            <p className="text-xs text-slate-400 dark:text-[#64748B] mt-1 m-0">
              {isStaff && assignments.length > 0
                ? 'Judges are assigned to this fight, but their scorecards have not been analyzed yet.'
                : user?.role === 'judge'
                  ? 'Your scorecard has not been analyzed for this fight yet.'
                  : 'This fight has no assigned judges to compare.'}
            </p>
          </div>
        )}

        {visibleJudges.length > 0 && (
          <SectionCard Icon={ArrowTrendingUpIcon} title="Judges Performance" description="Accuracy and matching of each scorecard">
            <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleJudges.map((j, i) => (
                <JudgePerformanceCard key={j.id} judge={j} index={i} />
              ))}
            </div>
          </SectionCard>
        )}
      </div>
    </div>
  );
};

export default FightAnalysis;
