import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, BrainCircuit, CheckCircle2, ClipboardList, RefreshCw, TrendingDown, Users } from "lucide-react";
import { apiGet } from "../../lib/apiClient";
import { useApp } from "../../context/AppContext";

type Recommendation = { priority: "high" | "medium" | "info"; title: string; evidence: string; action: string; generatedBy?: string };
type SubjectSummary = { subjectId: string; subjectName: string; studentMarksCount: number; averageMarks: number | null; attendancePercent: number | null; assignmentCompletionPercent: number | null; assignmentExpected: number; assignmentSubmitted: number };
type StudentSummary = { studentId: string; studentName: string; divisionId: string; averageMarks: number | null; attendancePercent: number | null; assignmentCompletionPercent: number | null };
type AdvisorData = { semesterId: string; divisionId: string; generatedAt: string; coverage: { students: number; subjects: number; attendanceRecords: number; marksRecords: number; assignments: number; submissions: number }; classMetrics: { attendancePercent: number | null; averageMarks: number | null; studentsBelow50Marks: number; studentsBelow75Attendance: number; studentsBelow70AssignmentCompletion: number }; subjects: SubjectSummary[]; students: StudentSummary[]; aiSummary: string | null; recommendations: Recommendation[] };

export const TeacherAcademicAdvisor: React.FC = () => {
  const { selectedSemesterId, selectedSemester, divisions, currentUser } = useApp();
  const [divisionId, setDivisionId] = useState("all");
  const [data, setData] = useState<AdvisorData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  const availableDivisions = useMemo(() => divisions.filter(d => d.semesterId === selectedSemesterId), [divisions, selectedSemesterId]);

  const analyse = useCallback(async (quiet = false) => {
    if (!selectedSemesterId || !currentUser?.uid) return;
    if (!quiet) setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ semesterId: selectedSemesterId, divisionId });
      const response = await apiGet<{ success: boolean; data: AdvisorData }>(`/api/teacher-advisor?${query.toString()}`);
      setData(response.data);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not analyse academic data.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [selectedSemesterId, divisionId, currentUser?.uid]);

  useEffect(() => {
    setData(null);
    void analyse();
    const timer = window.setInterval(() => { void analyse(true); }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [analyse]);

  const metric = data?.classMetrics;
  const formatPct = (n: number | null | undefined) => n === null || n === undefined ? "Not enough data" : `${n}%`;
  const priorityClass = (p: Recommendation["priority"]) => p === "high" ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200" : p === "medium" ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" : "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200";

  return <section className="space-y-5 rounded-3xl border border-indigo-100 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div className="flex items-start gap-3">
        <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"><BrainCircuit className="h-6 w-6" /></div>
        <div><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-black text-slate-900 dark:text-white">AI Academic Advisor</h2><span className="rounded-full bg-indigo-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">Evidence-based insights</span></div><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Attendance, marks aur assignment records se class ke focus areas identify karein.</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={divisionId} onChange={e => setDivisionId(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"><option value="all">All authorised divisions</option>{availableDivisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <button onClick={() => void analyse()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />{loading ? "Analysing…" : "Analyse Now"}</button>
      </div>
    </div>

    {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}<p className="mt-1 text-xs">Confirm the advisor API route is registered and that Firestore contains the relevant academic records.</p></div>}
    {data && <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric icon={<Activity className="h-4 w-4" />} label="Recorded attendance" value={formatPct(metric?.attendancePercent)} note={`${data.coverage.attendanceRecords} attendance records`} />
        <Metric icon={<TrendingDown className="h-4 w-4" />} label="Average marks" value={formatPct(metric?.averageMarks)} note={`${data.coverage.marksRecords} mark records`} />
        <Metric icon={<AlertTriangle className="h-4 w-4" />} label="Below 75% attendance" value={String(metric?.studentsBelow75Attendance ?? 0)} note="Students with enough attendance data" />
        <Metric icon={<ClipboardList className="h-4 w-4" />} label="Assignment follow-up" value={String(metric?.studentsBelow70AssignmentCompletion ?? 0)} note="Students below 70% completion" />
      </div>
      {data.aiSummary && <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 dark:border-indigo-900 dark:bg-indigo-950/30"><p className="text-xs font-black uppercase tracking-wide text-indigo-700 dark:text-indigo-300">AI summary</p><p className="mt-2 text-sm leading-6 text-slate-700 dark:text-slate-200">{data.aiSummary}</p></div>}
      <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="font-bold text-slate-900 dark:text-white">Recommended teacher actions</h3><span className="text-xs text-slate-500">{data.recommendations.length} insights</span></div>
        {data.recommendations.map((r, i) => <article key={`${r.title}-${i}`} className={`rounded-2xl border p-4 ${priorityClass(r.priority)}`}><div className="flex items-start gap-3"><div className="mt-0.5">{r.priority === "high" ? <AlertTriangle className="h-5 w-5" /> : r.priority === "medium" ? <Activity className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="font-bold">{r.title}</h4><span className="rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-bold uppercase">{r.priority} priority</span></div><p className="mt-2 text-sm"><strong>Evidence:</strong> {r.evidence}</p><p className="mt-1 text-sm"><strong>Suggested action:</strong> {r.action}</p></div></div></article>)}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800"><div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800"><h3 className="font-bold text-slate-900 dark:text-white">Class-wise subject details</h3><p className="text-xs text-slate-500">{selectedSemester?.name || "Selected semester"} · compare recorded results, not assumptions</p></div><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950"><tr><th className="px-4 py-3">Subject</th><th className="px-4 py-3">Avg. marks</th><th className="px-4 py-3">Attendance</th><th className="px-4 py-3">Assignment completion</th></tr></thead><tbody>{data.subjects.map(s => <tr key={s.subjectId} className="border-t border-slate-100 dark:border-slate-800"><td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-100">{s.subjectName}</td><td className="px-4 py-3">{formatPct(s.averageMarks)}</td><td className="px-4 py-3">{formatPct(s.attendancePercent)}</td><td className="px-4 py-3">{formatPct(s.assignmentCompletionPercent)}</td></tr>)}</tbody></table></div></div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800"><div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800"><h3 className="font-bold text-slate-900 dark:text-white">Students who may need support</h3><p className="text-xs text-slate-500">Only students with recorded indicators are shown; use teacher judgement before intervening.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950"><tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Avg. marks</th><th className="px-4 py-3">Attendance</th><th className="px-4 py-3">Assignments completed</th></tr></thead><tbody>{data.students.filter(s => (s.averageMarks !== null && s.averageMarks < 50) || (s.attendancePercent !== null && s.attendancePercent < 75) || (s.assignmentCompletionPercent !== null && s.assignmentCompletionPercent < 70)).map(s => <tr key={s.studentId} className="border-t border-slate-100 dark:border-slate-800"><td className="px-4 py-3 font-semibold">{s.studentName}</td><td className="px-4 py-3">{formatPct(s.averageMarks)}</td><td className="px-4 py-3">{formatPct(s.attendancePercent)}</td><td className="px-4 py-3">{formatPct(s.assignmentCompletionPercent)}</td></tr>)}</tbody></table></div>{!data.students.some(s => (s.averageMarks !== null && s.averageMarks < 50) || (s.attendancePercent !== null && s.attendancePercent < 75) || (s.assignmentCompletionPercent !== null && s.assignmentCompletionPercent < 70)) && <p className="p-4 text-sm text-slate-500">No students crossed the configured follow-up thresholds, or more data is needed.</p>}</div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span><Users className="mr-1 inline h-3.5 w-3.5" />Based on {data.coverage.students} students, {data.coverage.subjects} subjects, {data.coverage.assignments} assignments.</span><span>Last refreshed: {lastUpdated || "—"} · Auto-refresh every 5 minutes</span></div>
    </>}
  </section>;
};

const Metric: React.FC<{ icon: React.ReactNode; label: string; value: string; note: string }> = ({ icon, label, value, note }) => <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"><div className="flex items-center gap-2 text-slate-500">{icon}<span className="text-xs font-semibold">{label}</span></div><p className="mt-2 text-2xl font-black text-slate-900 dark:text-white">{value}</p><p className="mt-1 text-[11px] text-slate-500">{note}</p></div>;
