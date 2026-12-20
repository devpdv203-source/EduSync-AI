import React, { useEffect, useState } from "react";
import { apiGet, apiPost, apiPut } from "../../lib/apiClient";
import type { Assignment, Submission } from "../../types";
import { BrainCircuit, CheckCircle2, Loader2, Save, ShieldCheck } from "lucide-react";

type Question = { question: string; answer: string; maxMarks: number; rubric: string };
type DraftQuestion = { question: string; marksAwarded: number; maxMarks: number; feedback: string; needsReview: boolean };
type Draft = { questions: DraftQuestion[]; overallFeedback: string; totalSuggestedMarks: number; status: string };

export const AssignmentGradingAI: React.FC<{ assignment: Assignment; submissions: Submission[] }> = ({ assignment, submissions }) => {
  const [questions, setQuestions] = useState<Question[]>([{ question: "", answer: "", maxMarks: 1, rubric: "" }]);
  const [drafts, setDrafts] = useState<Record<string, Draft | null>>({});
  const [grades, setGrades] = useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setMessage(""); setError("");
    apiGet(`/api/ai-assignment-grading/${assignment.id}/answer-key`)
      .then((r: any) => { if (active && r.answerKey?.questions?.length) setQuestions(r.answerKey.questions); })
      .catch((e: any) => { if (active) setError(e.message || "Could not load answer key."); });
    Promise.all(submissions.map(async s => {
      try {
        const r: any = await apiGet(`/api/ai-assignment-grading/submissions/${s.id}/ai-grade`);
        return [s.id, r.draft || null] as const;
      } catch { return [s.id, null] as const; }
    })).then(entries => {
      if (!active) return;
      const next: Record<string, Draft | null> = {};
      entries.forEach(([id, d]) => { next[id] = d; if (d) { setGrades(g => ({ ...g, [id]: String(d.totalSuggestedMarks) })); setFeedbacks(f => ({ ...f, [id]: d.overallFeedback || "" })); } });
      setDrafts(next);
    });
    return () => { active = false; };
  }, [assignment.id, submissions.map(s => s.id).join("|")]);

  const updateQuestion = (i: number, field: keyof Question, value: string) =>
    setQuestions(old => old.map((q, n) => n === i ? { ...q, [field]: field === "maxMarks" ? Number(value) : value } : q));

  const saveKey = async () => {
    setBusy("key"); setError(""); setMessage("");
    try {
      const r: any = await apiPut(`/api/ai-assignment-grading/${assignment.id}/answer-key`, { questions });
      setMessage(`Private answer key saved (${r.totalMarks} marks total).`);
    } catch (e: any) { setError(e.message || "Could not save answer key."); }
    finally { setBusy(null); }
  };
  const generate = async (id: string) => {
    setBusy(id); setError(""); setMessage("");
    try {
      const r: any = await apiPost(`/api/ai-assignment-grading/submissions/${id}/ai-grade`, {});
      setDrafts(d => ({ ...d, [id]: r.draft }));
      setGrades(g => ({ ...g, [id]: String(r.draft.totalSuggestedMarks) }));
      setFeedbacks(f => ({ ...f, [id]: r.draft.overallFeedback || "" }));
      setMessage("AI suggestions generated; no final grade has been saved.");
    } catch (e: any) { setError(e.message || "AI grading failed."); }
    finally { setBusy(null); }
  };
  const approve = async (id: string) => {
    setBusy(id); setError(""); setMessage("");
    try {
      const r: any = await apiPost(`/api/ai-assignment-grading/submissions/${id}/approve-ai-grade`, { grade: Number(grades[id]), feedback: feedbacks[id] || "" });
      setMessage(`Final grade approved and saved: ${r.grade}/${assignment.maxScore}.`);
      setDrafts(d => ({ ...d, [id]: d[id] ? { ...d[id]!, status: "approved" } : null }));
    } catch (e: any) { setError(e.message || "Approval failed."); }
    finally { setBusy(null); }
  };

  return <section className="rounded-2xl border border-indigo-200 dark:border-indigo-900 p-5 space-y-5">
    <div className="flex items-start gap-3"><div className="rounded-xl bg-indigo-100 dark:bg-indigo-950 p-2"><BrainCircuit className="w-5 h-5 text-indigo-600"/></div><div><h3 className="font-bold text-slate-900 dark:text-white">AI-assisted PDF grading</h3><p className="text-xs text-slate-500 mt-1">Answer key stays private. AI marks are only suggestions until you approve them.</p></div></div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 text-rose-700 p-3 text-xs">{error}</p>}
    {message && <p role="status" className="rounded-lg bg-emerald-50 text-emerald-700 p-3 text-xs">{message}</p>}
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-bold">Teacher answer key & marking rubric</h4><button type="button" onClick={() => setQuestions(q => [...q, { question: "", answer: "", maxMarks: 1, rubric: "" }])} className="text-xs font-bold text-indigo-600">+ Add question</button></div>
      {questions.map((q, i) => <div key={i} className="grid grid-cols-1 md:grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800 p-3">
        <label className="text-xs space-y-1"><span>Question {i + 1}</span><textarea value={q.question} onChange={e => updateQuestion(i, "question", e.target.value)} className="w-full rounded-lg border p-2 text-xs dark:bg-slate-900" rows={2} placeholder="Question text"/></label>
        <label className="text-xs space-y-1"><span>Expected answer (private)</span><textarea value={q.answer} onChange={e => updateQuestion(i, "answer", e.target.value)} className="w-full rounded-lg border p-2 text-xs dark:bg-slate-900" rows={2} placeholder="Answer key"/></label>
        <label className="text-xs space-y-1"><span>Maximum marks</span><input type="number" min="0.5" step="0.5" value={q.maxMarks} onChange={e => updateQuestion(i, "maxMarks", e.target.value)} className="w-full rounded-lg border p-2 text-xs dark:bg-slate-900"/></label>
        <label className="text-xs space-y-1"><span>Marking rubric / criteria</span><input value={q.rubric} onChange={e => updateQuestion(i, "rubric", e.target.value)} className="w-full rounded-lg border p-2 text-xs dark:bg-slate-900" placeholder="Key points, partial-credit criteria"/></label>
        {questions.length > 1 && <button type="button" onClick={() => setQuestions(qs => qs.filter((_, n) => n !== i))} className="text-xs text-rose-600 text-left">Remove question</button>}
      </div>)}
      <button type="button" disabled={busy !== null} onClick={saveKey} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-white text-xs font-bold disabled:opacity-50">{busy === "key" ? <Loader2 className="w-4 h-4 animate-spin"/> : <Save className="w-4 h-4"/>} Save private answer key</button>
    </div>
    <div className="space-y-3"><h4 className="text-sm font-bold">Generate and review suggestions</h4>
      {submissions.length === 0 && <p className="text-xs text-slate-500">No submissions yet.</p>}
      {submissions.map(s => {
        const draft = drafts[s.id];
        return <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-bold">{s.studentName}</p><p className="text-xs text-slate-500">{s.fileName}</p></div><button type="button" disabled={busy !== null || draft?.status === "approved"} onClick={() => generate(s.id)} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50">{busy === s.id ? <Loader2 className="w-4 h-4 animate-spin"/> : <BrainCircuit className="w-4 h-4"/>}{draft ? "Regenerate suggestions" : "Grade PDF with AI"}</button></div>
          {draft && <div className="space-y-3">
            <p className="text-xs font-semibold text-amber-700">Suggested total: {draft.totalSuggestedMarks}/{assignment.maxScore} · {draft.status === "approved" ? "Approved" : "Awaiting your approval"}</p>
            {draft.questions.map((q, i) => <div key={i} className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 space-y-1"><div className="flex justify-between gap-2 text-xs font-bold"><span>{i + 1}. {q.question}</span><span>{q.marksAwarded}/{q.maxMarks}</span></div><p className="text-xs text-slate-600 dark:text-slate-300">{q.feedback}</p>{q.needsReview && <p className="text-xs text-amber-700">Needs teacher review</p>}</div>)}
            <label className="block text-xs space-y-1"><span>Final marks (editable before approval)</span><input disabled={draft.status === "approved"} type="number" min="0" max={assignment.maxScore} step="0.5" value={grades[s.id] ?? String(draft.totalSuggestedMarks)} onChange={e => setGrades(g => ({ ...g, [s.id]: e.target.value }))} className="w-full rounded-lg border p-2 text-xs dark:bg-slate-900"/></label>
            <label className="block text-xs space-y-1"><span>Final feedback (editable)</span><textarea disabled={draft.status === "approved"} value={feedbacks[s.id] ?? draft.overallFeedback} onChange={e => setFeedbacks(f => ({ ...f, [s.id]: e.target.value }))} rows={3} className="w-full rounded-lg border p-2 text-xs dark:bg-slate-900"/></label>
            {draft.status !== "approved" && <button type="button" disabled={busy !== null} onClick={() => approve(s.id)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-white text-xs font-bold disabled:opacity-50"><ShieldCheck className="w-4 h-4"/>Approve and save final grade</button>}
            {draft.status === "approved" && <p className="flex items-center gap-2 text-xs text-emerald-700"><CheckCircle2 className="w-4 h-4"/>Teacher approved</p>}
          </div>}
        </div>;
      })}
    </div>
  </section>;
};
