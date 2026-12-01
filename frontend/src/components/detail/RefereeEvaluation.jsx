import { useState, useEffect, useCallback } from 'react';
import { getRefereeEvaluation, createRefereeEvaluation, updateRefereeEvaluation, deleteRefereeEvaluation } from '../../services/refereeEvaluationService';
import { useAuth } from '../../context/AuthContext';
import { Skeleton } from '../common/Skeletons';
import { RefereeIcon } from '../common/icons';

// ─── RefereeEvaluation ──────────────────────────────────────────────────────────
// Módulo de evaluación del árbitro dentro del detalle de una pelea (fight).
// Permite crear, ver, editar y borrar la evaluación del árbitro. La evaluación se
// compone de CUATRO criterios (Posicionamiento, Reglamento, Manejo del ring,
// Visión), cada uno con un puntaje entero 1-10 y un comentario opcional (hasta
// 500 caracteres).
// El puntaje final es el PROMEDIO de los cuatro, con dos decimales; lo calcula el
// backend y aquí sólo se previsualiza.
// CONTEXTOS Y SERVICIOS:
//   - useAuth(): usa user (rol) y token para autorización y llamadas autenticadas.
//   - refereeEvaluationService: CRUD de la evaluación (get/create/update/delete).
// Acceso: el SUPERVISOR que creó la pelea (fight.created_by === user.id) o un
// ADMIN, y sólo cuando la pelea ya finalizó (completed/analyzed). Los jueces no
// ven la sección.
// ───────────────────────────────────────────────────────────────────────────────

// Da formato legible a la fecha de creación de la evaluación (o "—" si no existe)
const formatDate = (d) => d ? new Date(d).toLocaleDateString('en-US', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

// Orden canónico de los cuatro criterios de la evaluación. `key` es la clave
// interna en el formulario; `scoreField`/`commentField` son las columnas que
// devuelve y espera la API.
const CRITERIA = [
  { key: 'positioning',     label: 'Posicionamiento', scoreField: 'positioning_score',     commentField: 'positioning_comment',     placeholder: 'Observaciones sobre el posicionamiento del árbitro en el ring...' },
  { key: 'rules',           label: 'Reglamento',      scoreField: 'rules_score',           commentField: 'rules_comment',           placeholder: 'Observaciones sobre el conocimiento y la aplicación del reglamento...' },
  { key: 'ring_management', label: 'Manejo del ring', scoreField: 'ring_management_score', commentField: 'ring_management_comment', placeholder: 'Observaciones sobre el manejo de la pelea y de los boxeadores...' },
  { key: 'vision',          label: 'Visión',          scoreField: 'vision_score',          commentField: 'vision_comment',          placeholder: 'Observaciones sobre la visión y lectura de la acción...' },
];

const MAX_COMMENT = 500;

// Formularios vacíos por defecto
const EMPTY_SCORES = { positioning: '', rules: '', ring_management: '', vision: '' };
const EMPTY_COMMENTS = { positioning: '', rules: '', ring_management: '', vision: '' };

// Carga el estado del formulario (puntajes y comentarios por criterio) desde una
// evaluación persistida. Los puntajes se guardan como string para los inputs.
const scoresFromEvaluation = (ev) => {
  if (!ev) return { ...EMPTY_SCORES };
  const next = { ...EMPTY_SCORES };
  CRITERIA.forEach((c) => {
    const v = ev[c.scoreField];
    next[c.key] = v === null || v === undefined ? '' : String(v);
  });
  return next;
};

const commentsFromEvaluation = (ev) => {
  if (!ev) return { ...EMPTY_COMMENTS };
  const next = { ...EMPTY_COMMENTS };
  CRITERIA.forEach((c) => {
    next[c.key] = ev[c.commentField] || '';
  });
  return next;
};

// Puntaje final = promedio de los cuatro puntajes, con dos decimales. Devuelve
// null si algún puntaje no es un entero válido entre 1 y 10 (no previsualiza).
const computeFinal = (scores) => {
  const vals = CRITERIA.map((c) => Number(scores[c.key]));
  if (vals.some((v) => !Number.isInteger(v) || v < 1 || v > 10)) return null;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.round(avg * 100) / 100;
};

// Valida el formulario completo. Devuelve un mensaje de error o null si es válido.
const validateForm = (scores, comments) => {
  for (const c of CRITERIA) {
    const raw = scores[c.key];
    if (raw === '' || raw === null || raw === undefined) {
      return `El puntaje de ${c.label} es obligatorio`;
    }
    const num = Number(raw);
    if (!Number.isInteger(num)) {
      return `El puntaje de ${c.label} debe ser un número entero entre 1 y 10 (sin decimales)`;
    }
    if (num < 1 || num > 10) {
      return `El puntaje de ${c.label} debe estar entre 1 y 10`;
    }
  }
  for (const c of CRITERIA) {
    if ((comments[c.key] || '').length > MAX_COMMENT) {
      return `El comentario de ${c.label} no puede exceder los ${MAX_COMMENT} caracteres`;
    }
  }
  return null;
};

// Sección principal de evaluación del árbitro.
// Props: fight (pelea enlazada) y onEvaluationChange (callback a la página padre)
const RefereeEvaluationSection = ({ fight, onEvaluationChange }) => {
  // Contexto de autenticación: rol del usuario y token para llamadas API
  const { token, user } = useAuth();
  // Estado interno de la sección
  const [evaluation, setEvaluation] = useState(null);     // evaluación persistida (o null)
  const [loading, setLoading] = useState(true);           // carga inicial de la evaluación
  const [error, setError] = useState(null);               // error al cargar
  const [editing, setEditing] = useState(false);          // ¿modo edición activo?
  const [saving, setSaving] = useState(false);            // ¿enviando guardado?
  const [deleting, setDeleting] = useState(false);        // ¿enviando borrado?
  const [saveError, setSaveError] = useState(null);       // error al guardar
  const [deleteError, setDeleteError] = useState(null);   // error al borrar

  // Form state: puntajes y comentarios por criterio
  const [formScores, setFormScores] = useState({ ...EMPTY_SCORES });
  const [formComments, setFormComments] = useState({ ...EMPTY_COMMENTS });

  const isSupervisor = user?.role === 'supervisor';
  const isAdmin = user?.role === 'admin';
  const isJudge = user?.role === 'judge';
  // Autorizados: el SUPERVISOR de la pelea (quien la creó) o un ADMIN
  const isFightSupervisor = isSupervisor && Number(fight?.created_by) === Number(user?.id);
  // La evaluación está disponible una vez finalizada la pelea (completed o analyzed)
  const isFightFinalized = fight?.status === 'completed' || fight?.status === 'analyzed';
  const canManage = (isFightSupervisor || isAdmin) && isFightFinalized;
  const canEdit = canManage;
  const canView = canManage;

  // Carga la evaluación existente. Si el backend responde 404 (nunca se creó),
  // deja el estado en "sin evaluación" para poder crearla; otros errores se muestran.
  const loadEvaluation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getRefereeEvaluation(fight.id, token);
      setEvaluation(res.data);
      setFormScores(scoresFromEvaluation(res.data));
      setFormComments(commentsFromEvaluation(res.data));
    } catch (err) {
      if (err.response?.status === 404) {
        setEvaluation(null);
        setFormScores({ ...EMPTY_SCORES });
        setFormComments({ ...EMPTY_COMMENTS });
      } else {
        setError(err.response?.data?.message || 'Failed to load evaluation');
      }
    } finally {
      setLoading(false);
    }
  }, [fight?.id, token]);

  // Al montar: si el usuario puede ver y hay pelea, dispara la carga
  useEffect(() => {
    if (!canView || !fight?.id) {
      setLoading(false);
      return;
    }
    loadEvaluation();
  }, [canView, fight?.id, token, loadEvaluation]);

  // Juez no puede ver esta sección
  if (isJudge) return null;

  // Solo el supervisor de la pelea o un admin pueden ver/editar la evaluación
  if (isSupervisor && !isFightSupervisor) return null;
  if (!isSupervisor && !isAdmin) return null;

  // Arma el payload de la API a partir del formulario: puntajes numéricos y
  // comentarios (null cuando están vacíos).
  const buildPayload = () => {
    const payload = {};
    CRITERIA.forEach((c) => {
      payload[c.scoreField] = Number(formScores[c.key]);
      payload[c.commentField] = (formComments[c.key] || '').trim() || null;
    });
    return payload;
  };

  // Guarda la evaluación: valida los cuatro puntajes y comentarios, luego crea
  // (sin evaluation.id) o actualiza (con id) según corresponda
  const handleSave = async () => {
    setSaveError(null);

    const validationError = validateForm(formScores, formComments);
    if (validationError) {
      setSaveError(validationError);
      return;
    }

    setSaving(true);
    try {
      if (evaluation?.id) {
        const res = await updateRefereeEvaluation(evaluation.id, buildPayload(), token);
        setEvaluation(res.data);
        setEditing(false);
        if (onEvaluationChange) onEvaluationChange(res.data);
      } else {
        const res = await createRefereeEvaluation({
          fight_id: fight.id,
          referee_id: fight.referee?.id,
          ...buildPayload(),
        }, token);
        setEvaluation(res.data);
        setEditing(false);
        if (onEvaluationChange) onEvaluationChange(res.data);
      }
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Failed to save evaluation');
    } finally {
      setSaving(false);
    }
  };

  // Abre el modo edición precargando los datos actuales en el formulario
  const handleEdit = () => {
    if (evaluation) {
      setFormScores(scoresFromEvaluation(evaluation));
      setFormComments(commentsFromEvaluation(evaluation));
    }
    setEditing(true);
  };

  // Cancela la edición y restaura el formulario a los valores guardados (o vacíos)
  const handleCancel = () => {
    if (evaluation) {
      setFormScores(scoresFromEvaluation(evaluation));
      setFormComments(commentsFromEvaluation(evaluation));
    } else {
      setFormScores({ ...EMPTY_SCORES });
      setFormComments({ ...EMPTY_COMMENTS });
    }
    setEditing(false);
    setSaveError(null);
  };

  // Elimina la evaluación previa confirmación nativa; resetea todo el estado de la sección
  const handleDelete = async () => {
    if (!evaluation?.id) return;
    if (!window.confirm('Are you sure you want to delete the referee evaluation? This action cannot be undone.')) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteRefereeEvaluation(evaluation.id, token);
      setEvaluation(null);
      setFormScores({ ...EMPTY_SCORES });
      setFormComments({ ...EMPTY_COMMENTS });
      setEditing(false);
      if (onEvaluationChange) onEvaluationChange(null);
    } catch (err) {
      setDeleteError(err.response?.data?.message || 'Failed to delete evaluation');
    } finally {
      setDeleting(false);
    }
  };

  const previewFinal = computeFinal(formScores);

  if (!canView) return null;

  // No se puede evaluar un árbitro si la pelea no tiene uno asignado
  if (!fight?.referee?.id) {
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-500 shadow-sm p-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 flex items-center justify-center shrink-0">
            <RefereeIcon className="w-5 h-5 text-wbo-700 dark:text-wbo-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Referee Evaluation</h3>
            <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] m-0 mt-0.5">
              This fight has no assigned referee, so an evaluation cannot be recorded.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-500 shadow-sm p-5">
        <div className="space-y-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
          <div className="flex gap-2 pt-2">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <Skeleton className="h-8 w-8 rounded-lg" />
            <Skeleton className="h-8 w-8 rounded-lg" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-red-500 shadow-sm p-5">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 rounded-xl px-4 py-2.5">
          <p className="text-xs font-semibold text-red-700 dark:text-red-300 m-0">{error}</p>
        </div>
        <button
          onClick={loadEvaluation}
          className="mt-3 inline-flex items-center justify-center px-4 py-2 min-h-11 bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-[#94A3B8] rounded-xl text-xs font-semibold hover:bg-slate-200 dark:hover:bg-[#293548] transition-all"
        >
          Retry
        </button>
      </div>
    );
  }

  // Modo visualización (read-only)
  if (!editing && evaluation) {
    // Las evaluaciones creadas con la versión anterior no tienen criterios
    const hasCriteria = evaluation.positioning_score !== null && evaluation.positioning_score !== undefined;
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-500 shadow-sm p-5 transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 flex items-center justify-center shrink-0">
              <RefereeIcon className="w-5 h-5 text-wbo-700 dark:text-wbo-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">Referee Evaluation</h3>
              <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] m-0 mt-0.5">
                Evaluated by {evaluation.supervisor_name || 'Supervisor'} on {formatDate(evaluation.created_at)}
              </p>
            </div>
          </div>
          {canEdit && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                disabled={deleting}
                onClick={handleDelete}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-11 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-900/30 transition-all shadow-sm disabled:opacity-40"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                </svg>
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
              <button
                onClick={handleEdit}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-11 bg-wbo-600 text-white rounded-xl text-xs font-semibold hover:bg-wbo-700 transition-all shadow-sm"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
                </svg>
                Edit
              </button>
            </div>
          )}
        </div>

        {deleteError && (
          <div className="mb-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 rounded-xl px-4 py-2.5">
            <p className="text-xs font-semibold text-red-700 dark:text-red-300 m-0">{deleteError}</p>
          </div>
        )}

        {hasCriteria ? (
          <>
            {/* Puntajes por criterio */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              {CRITERIA.map((c) => {
                const comment = evaluation[c.commentField];
                return (
                  <div key={c.key} className="p-3 rounded-xl bg-slate-50 dark:bg-[#1F2937] border border-slate-100 dark:border-[#1E293B]">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <p className="text-[10px] font-semibold text-slate-400 dark:text-[#94A3B8] uppercase tracking-wider m-0">{c.label}</p>
                      <span className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] tabular-nums">{evaluation[c.scoreField]}/10</span>
                    </div>
                    {comment && (
                      <p className="text-xs text-slate-600 dark:text-[#94A3B8] leading-relaxed m-0 mt-1">{comment}</p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Puntaje final (promedio de los cuatro criterios) */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 border border-wbo-100 dark:border-wbo-800/30">
              <p className="text-[10px] font-semibold text-slate-400 dark:text-[#94A3B8] uppercase tracking-wider m-0">Final Score</p>
              <span className="text-lg font-extrabold text-wbo-700 dark:text-wbo-300 tabular-nums">{Number(evaluation.final_score).toFixed(2)}/10</span>
            </div>
          </>
        ) : (
          /* Evaluación histórica (registrada con la versión anterior, sin criterios) */
          <div className="space-y-3">
            <div className="inline-flex items-center text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/30 rounded-lg px-2.5 py-1 uppercase tracking-wider">
              Historical evaluation
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#1F2937] border border-slate-100 dark:border-[#1E293B]">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold text-slate-400 dark:text-[#94A3B8] uppercase tracking-wider mb-0.5">Rating</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] truncate">{evaluation.score}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 border border-wbo-100 dark:border-wbo-800/30">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold text-slate-400 dark:text-[#94A3B8] uppercase tracking-wider mb-0.5">Final Score</p>
                  <p className="text-lg font-extrabold text-wbo-700 dark:text-wbo-300 truncate">{evaluation.final_score}</p>
                </div>
              </div>
            </div>
            {evaluation.comments && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1F2937] border border-slate-100 dark:border-[#1E293B]">
                <p className="text-[10px] font-semibold text-slate-400 dark:text-[#94A3B8] uppercase tracking-wider mb-1">Comments</p>
                <p className="text-sm text-slate-700 dark:text-[#94A3B8] leading-relaxed m-0">{evaluation.comments}</p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // Formulario (crear o editar), reutilizado en ambos modos
  const renderForm = (isEditing) => (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#1E293B] border-t-[3px] border-t-wbo-500 shadow-sm p-5 transition-all duration-200">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 flex items-center justify-center shrink-0">
          <RefereeIcon className="w-5 h-5 text-wbo-700 dark:text-wbo-400" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC] m-0">
            {isEditing ? 'Edit Referee Evaluation' : 'Referee Evaluation'}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-[#94A3B8] m-0 mt-0.5">
            {isEditing ? 'Modify the referee evaluation' : 'Complete the referee evaluation for this fight'}
          </p>
        </div>
      </div>

      <div className="space-y-4 mb-4">
        {CRITERIA.map((c) => (
          <div key={c.key}>
            <div className="flex items-center justify-between gap-3 mb-1.5">
              <label htmlFor={`ref-eval-${c.key}`} className="block text-xs font-semibold text-slate-700 dark:text-[#94A3B8] uppercase tracking-wider">
                {c.label} <span className="text-red-500">*</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id={`ref-eval-${c.key}`}
                  type="number"
                  min="1"
                  max="10"
                  step="1"
                  inputMode="numeric"
                  value={formScores[c.key]}
                  onChange={(e) => setFormScores((s) => ({ ...s, [c.key]: e.target.value }))}
                  placeholder="1-10"
                  className="w-20 px-3 py-2 border border-slate-200 dark:border-[#1E293B] rounded-xl text-base sm:text-sm text-center focus:outline-none focus:ring-2 focus:ring-wbo-500/30 bg-white dark:bg-[#0B1120] text-slate-900 dark:text-[#F8FAFC] placeholder-slate-400 dark:placeholder-slate-500"
                />
                <span className="text-xs font-semibold text-slate-400 dark:text-[#94A3B8]">/ 10</span>
              </div>
            </div>
            <textarea
              value={formComments[c.key]}
              onChange={(e) => {
                if (e.target.value.length <= MAX_COMMENT) {
                  setFormComments((s) => ({ ...s, [c.key]: e.target.value }));
                }
              }}
              rows={2}
              placeholder={c.placeholder}
              className="w-full px-3.5 py-2.5 border border-slate-200 dark:border-[#1E293B] rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-wbo-500/30 resize-none bg-white dark:bg-[#0B1120] text-slate-900 dark:text-[#F8FAFC] placeholder-slate-400 dark:placeholder-slate-500"
            />
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 text-right">{(formComments[c.key] || '').length}/{MAX_COMMENT}</p>
          </div>
        ))}
      </div>

      {/* Puntaje final previsualizado (calculado, no editable) */}
      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-wbo-50 dark:bg-wbo-900/20 border border-wbo-100 dark:border-wbo-800/30 mb-4">
        <div>
          <p className="text-[10px] font-semibold text-slate-400 dark:text-[#94A3B8] uppercase tracking-wider m-0">Final Score (average)</p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 m-0 mt-0.5">Calculated automatically from the four criteria</p>
        </div>
        <span className="text-lg font-extrabold text-wbo-700 dark:text-wbo-300 tabular-nums">
          {previewFinal !== null ? `${previewFinal.toFixed(2)}/10` : '—'}
        </span>
      </div>

      {saveError && (
        <div className="mb-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 rounded-xl px-4 py-2.5">
          <p className="text-xs font-semibold text-red-700 dark:text-red-300 m-0">{saveError}</p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-11 bg-wbo-600 text-white rounded-xl text-sm font-semibold hover:bg-wbo-700 transition-all shadow-sm hover:shadow-md disabled:opacity-40"
        >
          {saving ? (
            <>
              <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
              Saving...
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              {isEditing ? 'Update evaluation' : 'Save evaluation'}
            </>
          )}
        </button>
        {(isEditing || evaluation?.id) && (
          <button
            disabled={saving}
            onClick={handleCancel}
            className="inline-flex items-center justify-center px-5 py-2.5 min-h-11 border border-slate-300 dark:border-[#1E293B] text-slate-700 dark:text-[#94A3B8] rounded-xl text-sm font-semibold hover:bg-slate-50 dark:hover:bg-[#1E293B] transition-all"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );

  // No hay evaluación todavía y el usuario puede crearla
  if (!evaluation && canEdit) {
    return renderForm(false);
  }

  // Modo edición
  if (editing && canEdit) {
    return renderForm(true);
  }

  // Si no coincide ningún modo anterior (decisión de seguridad), no renderiza nada
  return null;
};

// Exporta la sección para el detalle de la pelea
export default RefereeEvaluationSection;
