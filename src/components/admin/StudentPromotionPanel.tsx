import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../lib/apiClient";
import type { Division, Semester, StudentRecord } from "../../types";
import { ArrowRightLeft, Loader2, ShieldCheck } from "lucide-react";

type ListResponse<T> = { items: T[] };
type PromotionResponse = {
  success: boolean; totalEligible: number; promoted: number; skipped: number; failed: number;
  error?: string; message?: string;
};
const fieldClass = "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm";
const btnClass = "inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed";

function semesterNumber(name = ""): number {
  const match = name.match(/semester\s*(1|2|3|4|5|6|I|II|III|IV|V|VI)\b/i) || name.match(/\b(1|2|3|4|5|6)\s*(st|nd|rd|th)?\s*semester\b/i);
  if (!match) return 99;
  const token = match[1].toUpperCase();
  const roman: Record<string, number> = { I:1, II:2, III:3, IV:4, V:5, VI:6 };
  return roman[token] ?? Number(token);
}

export const StudentPromotionPanel: React.FC = () => {
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [sourceSemesterId, setSourceSemesterId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<PromotionResponse | null>(null);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const semRes = await apiGet<ListResponse<Semester>>("/api/semesters?limit=100");
      const sems = semRes.items ?? [];
      setSemesters(sems);
      const allDivisions: Division[] = [];
      for (const sem of sems) {
        try {
          const divRes = await apiGet<ListResponse<Division>>(`/api/divisions?semesterId=${encodeURIComponent(sem.id)}&limit=100`);
          allDivisions.push(...(divRes.items ?? []));
        } catch { /* Continue; backend validates destination divisions before modifying students. */ }
      }
      setDivisions(allDivisions);
      const studentRes = await apiGet<ListResponse<StudentRecord>>("/api/students?limit=500");
      setStudents(studentRes.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load promotion data.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const source = semesters.find(s => s.id === sourceSemesterId);
  const nextSemester = useMemo(() => semesters.find(s => semesterNumber(s.name) === semesterNumber(source?.name) + 1), [semesters, source]);
  const eligible = students.filter(s => s.semesterId === sourceSemesterId);
  const sourceDivisions = divisions.filter(d => d.semesterId === sourceSemesterId);
  const destinationDivisions = divisions.filter(d => d.semesterId === nextSemester?.id);
  const canPromote = Boolean(source && nextSemester && semesterNumber(source.name) < 6 &&
    eligible.length > 0 && sourceDivisions.length > 0 && destinationDivisions.length > 0);

  useEffect(() => { setConfirming(false); setResult(null); setMessage(""); }, [sourceSemesterId]);

  const promote = async () => {
    setBusy(true); setError(""); setMessage(""); setResult(null);
    try {
      const response = await apiPost<PromotionResponse>("/api/student-promotion", { sourceSemesterId, destinationSemesterId: nextSemester?.id });
      setResult(response);
      setMessage("Promotion request completed. Review the counts below.");
      setConfirming(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Promotion failed.");
    } finally { setBusy(false); }
  };

  return <section className="mt-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-start gap-3">
      <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"><ArrowRightLeft size={20}/></div>
      <div><h2 className="text-lg font-bold">One-Click Student Promotion</h2><p className="mt-1 text-sm text-slate-500">Select only the current semester. All eligible students are promoted together, preserving their division when the matching division exists in the next semester.</p></div>
    </div>
    {loading ? <div className="flex items-center gap-2 py-6 text-sm text-slate-500"><Loader2 className="animate-spin" size={16}/> Loading semester and student data…</div> :
    <div className="mt-5">
      {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
      {message && <p className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{message}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <label className="space-y-1.5 text-sm font-semibold">Current semester
          <select className={fieldClass} value={sourceSemesterId} onChange={e=>setSourceSemesterId(e.target.value)}>
            <option value="">Select current semester</option>
            {semesters.slice().sort((a,b)=>semesterNumber(a.name)-semesterNumber(b.name)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-semibold">Promote to
          <input className={fieldClass} value={nextSemester ? nextSemester.name : source && semesterNumber(source.name) >= 6 ? "Semester 6 is final" : source ? "Next semester not configured" : "Select current semester first"} readOnly />
        </label>
      </div>
      {source && destinationDivisions.length === 0 && semesterNumber(source.name) < 6 && <p className="mt-3 text-sm text-amber-700">No divisions are configured for the next semester. Add matching divisions before promoting.</p>}
      {source && sourceDivisions.length > 0 && destinationDivisions.length > 0 && <p className="mt-3 text-sm text-slate-500">Students are grouped by their existing division automatically. If a matching division is missing, those students will be skipped and reported.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="rounded-xl bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800"><strong>{eligible.length}</strong> students in selected semester</span>
        <button className={btnClass} disabled={busy || !canPromote} onClick={()=>setConfirming(true)}><ShieldCheck size={16}/> Preview &amp; Promote</button>
      </div>
      {source && semesterNumber(source.name) >= 6 && <p className="mt-3 text-sm text-amber-700">Semester 6 is the final semester and cannot be promoted further.</p>}
      {confirming && <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30">
        <h3 className="font-bold">Confirm semester promotion</h3>
        <p className="mt-1 text-sm">This will promote students from {source?.name} to {nextSemester?.name}, automatically matching each student's current division to a division with the same name in the destination semester. Students without a matching destination division will not be moved.</p>
        <div className="mt-3 flex gap-2"><button className={btnClass} disabled={busy} onClick={()=>void promote()}>{busy?<Loader2 className="animate-spin" size={16}/>:null} Confirm promotion</button><button className="rounded-xl border px-4 py-2 text-sm" disabled={busy} onClick={()=>setConfirming(false)}>Cancel</button></div>
      </div>}
      {result && <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">{[["Eligible",result.totalEligible],["Promoted",result.promoted],["Skipped",result.skipped],["Failed",result.failed]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><p className="text-xs text-slate-500">{label}</p><p className="text-2xl font-black">{value}</p></div>)}</div>}
    </div>}
  </section>;
};
