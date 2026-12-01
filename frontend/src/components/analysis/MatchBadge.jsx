import {
  CheckIcon,
  ScaleIcon,
  XMarkIcon,
  MinusCircleIcon,
} from '@heroicons/react/24/outline';

// ─── MatchBadge ─────────────────────────────────────────────────────────────
// Componente único para mostrar la clasificación de una comparación juez vs
// tarjeta oficial. Las categorías y sus colores viven acá y se reutilizan en
// toda la app:
//   exact        → verde  (mismos puntajes para ambos boxeadores)
//   same_winner  → azul   (mismo ganador del asalto, puntajes distintos)
//   different    → gris   (ganador distinto al oficial)
//   no_data      → gris claro punteado (juez sin análisis para ese asalto)
// No calcula nada: la categoría ya viene clasificada por el backend.
// ────────────────────────────────────────────────────────────────────────────

export const MATCH_CATEGORY_META = {
  exact: {
    label: 'Exact',
    countLabel: 'exact',
    description: 'Identical score for both boxers.',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-800/50',
    dot: 'bg-emerald-500',
    text: 'text-emerald-700 dark:text-emerald-300',
    icon: CheckIcon,
  },
  same_winner: {
    label: 'Same (Winner)',
    countLabel: 'same (winner)',
    description: 'Same round winner; the scores may differ.',
    badge: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:ring-blue-800/50',
    dot: 'bg-blue-500',
    text: 'text-blue-700 dark:text-blue-300',
    icon: ScaleIcon,
  },
  different: {
    label: 'Different',
    countLabel: 'different',
    description: 'Round winner differs from the official card.',
    badge: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-700/40 dark:text-slate-300 dark:ring-slate-600/50',
    dot: 'bg-slate-400',
    text: 'text-slate-600 dark:text-slate-300',
    icon: XMarkIcon,
  },
  no_data: {
    label: 'No analysis',
    countLabel: 'no analysis',
    description: 'The judge has no analyzed scorecard for this round.',
    badge: 'bg-white text-slate-500 ring-slate-300 border border-dashed border-slate-300 dark:bg-transparent dark:text-slate-400 dark:ring-slate-600 dark:border-slate-700',
    dot: 'bg-slate-300 dark:bg-slate-600',
    text: 'text-slate-500 dark:text-slate-400',
    icon: MinusCircleIcon,
  },
};

// Resuelve la categoría: prioriza la que manda el backend y, si falta, usa los
// flags match_exact/match_winner para no romper la UI.
export const resolveMatchCategory = (category, matchExact, matchWinner) => {
  if (category && MATCH_CATEGORY_META[category]) return category;
  if (matchExact) return 'exact';
  if (matchWinner) return 'same_winner';
  return 'different';
};

const SIZES = {
  sm: 'h-6 px-2 text-[10px] gap-1',
  md: 'h-7 px-2.5 text-[11px] gap-1.5',
};

// Badge de categoría. `count` permite reutilizarlo en resúmenes: en vez de
// "Exact" muestra "3 exact", manteniendo el mismo color, ícono y alto.
const MatchBadge = ({
  category,
  matchExact,
  matchWinner,
  count = null,
  showIcon = true,
  size = 'md',
  className = '',
}) => {
  const key = resolveMatchCategory(category, matchExact, matchWinner);
  const meta = MATCH_CATEGORY_META[key];
  const Icon = meta.icon;

  return (
    <span
      title={meta.description}
      className={`inline-flex items-center justify-center whitespace-nowrap rounded-full font-bold ring-1 ${SIZES[size]} ${meta.badge} ${className}`}
    >
      {showIcon && <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {count != null && <span className="tabular-nums">{count}</span>}
      <span>{count != null ? meta.countLabel : meta.label}</span>
    </span>
  );
};

// Leyenda corta con las tres categorías exclusivas. Se usa como encabezado de
// la comparación por asalto para que los badges no queden sin explicación.
export const MatchLegend = ({ className = '' }) => (
  <div
    role="list"
    aria-label="Match categories"
    className={`grid grid-cols-1 gap-2 sm:grid-cols-3 ${className}`}
  >
    {['exact', 'same_winner', 'different'].map((key) => {
      const meta = MATCH_CATEGORY_META[key];
      return (
        <div
          key={key}
          role="listitem"
          className="flex items-start gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 dark:border-[#1E293B] dark:bg-[#0B1120]/40"
        >
          <MatchBadge category={key} size="sm" className="mt-0.5 shrink-0" />
          <p className="m-0 text-[11px] leading-snug text-slate-500 dark:text-[#94A3B8]">
            {meta.description}
          </p>
        </div>
      );
    })}
  </div>
);

export default MatchBadge;
