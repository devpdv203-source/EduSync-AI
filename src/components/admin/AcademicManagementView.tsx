import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, apiPatch, apiPost } from "../../lib/apiClient";
import type { Division, Semester, StudentRecord, Subject } from "../../types";
import { BookOpen, CalendarDays, CheckCircle2, ChevronRight, Loader2, Pencil, RefreshCw, ShieldCheck, Users } from "lucide-react";

type Tab = "semesters" | "subjects" | "promotion";
type ListResponse<T> = { items: T[]; count?: number; nextCursorId?: string | null };

function semesterNumber(name: string): number {
  const match = name.match(/semester\s*(1|2|3|4|5|6|I|II|III|IV|V|VI)\b/i) || name.match(/\b(1|2|3|4|5|6)\s*(st|nd|rd|th)?\s*semester\b/i);
  if (!match) return 99;
  const token = match[1].toUpperCase();
  const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
  return roman[token] ?? Number(token) ?? 99;
}

const inputClass = "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500";
const buttonClass = "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed";

export const AcademicManagementView: React.FC = () => {
  const [tab, setTab] = useState<Tab>("semesters");
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [editSemester, setEditSemester] = useState<Semester | null>(null);
  const [editSubject, setEditSubject] = useState<Subject | null>(null);
  const [sourceSemesterId, setSourceSemesterId] = useState("");
  const [sourceDivisionId, setSourceDivisionId] = useState("");
  const [destinationSemesterId, setDestinationSemesterId] = useState("");
  const [destinationDivisionId, setDestinationDivisionId] = useState("");
  const [preview, setPreview] = useState(false);
  const [promotionResult, setPromotionResult] = useState<any>(null);

  const orderedSemesters = useMemo(() => [...semesters].sort((a, b) => semesterNumber(a.name) - semesterNumber(b.name)), [semesters]);
  const sourceSemester = semesters.find(s => s.id === sourceSemesterId);
  const destinationSemesters = useMemo(() => {
    const n = sourceSemester ? semesterNumber(sourceSemester.name) : 99;
    return orderedSemesters.filter(s => n < 6 && semesterNumber(s.name) === n + 1);
  }, [orderedSemesters, sourceSemester]);
  const sourceDivisions = useMemo(() => divisions.filter(d => d.semesterId === sourceSemesterId), [divisions, sourceSemesterId]);
  const matchingSourceDivision = sourceDivisions.find(d => d.id === sourceDivisionId);
  const matchedDestinationDivision = matchingSourceDivision ? divisions.find(d => d.semesterId === destinationSemesterId && d.name.trim().toLowerCase() === matchingSourceDivision.name.trim().toLowerCase()) : undefined;
  useEffect(() => { setDestinationDivisionId(matchedDestinationDivision?.id ?? ""); }, [matchedDestinationDivision?.id]);
  const eligibleStudents = useMemo(() => students.filter(s => s.semesterId === sourceSemesterId && (!sourceDivisionId || s.divisionId === sourceDivisionId)), [students, sourceSemesterId, sourceDivisionId]);
  const filteredSubjects = useMemo(() => subjects.filter(s => `${s.name} ${s.code} ${s.teacherName}`.toLowerCase().includes(search.toLowerCase())), [subjects, search]);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [semRes, subRes] = await Promise.all([
        apiGet<ListResponse<Semester>>("/api/semesters?limit=100"),
        apiGet<ListResponse<Subject>>("/api/subjects?limit=500"),
      ]);
      const sems = semRes.items ?? [];
      setSemesters(sems); setSubjects(subRes.items ?? []);
      const allDivisions: Division[] = [];
      for (const sem of sems) {
        try {
          const res = await apiGet<ListResponse<Division>>(`/api/divisions?semesterId=${encodeURIComponent(sem.id)}&limit=100`);
          allDivisions.push(...(res.items ?? []));
        } catch { /* reportable on a per-semester basis; continue loading other terms */ }
      }
      setDivisions(allDivisions);
      setSourceSemesterId(prev => prev && sems.some(s => s.id === prev) ? prev : (sems.find(s => semesterNumber(s.name) === 1)?.id ?? ""));
    } catch (e: any) {
      setError(e?.message || "Could not load academic data. Make sure you are signed in as an admin.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!sourceSemesterId) { setStudents([]); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await apiGet<ListResponse<StudentRecord>>(`/api/students?semesterId=${encodeURIComponent(sourceSemesterId)}&limit=500`);
        if (!cancelled) setStudents(res.items ?? []);
      } catch (e: any) { if (!cancelled) setError(e?.message || "Could not load students for the selected semester."); }
    })();
    return () => { cancelled = true; };
  }, [sourceSemesterId]);
  useEffect(() => {
    const next = destinationSemesters[0]?.id ?? "";
    setDestinationSemesterId(prev => destinationSemesters.some(s => s.id === prev) ? prev : next);
  }, [destinationSemesters]);
  useEffect(() => { setDestinationDivisionId(""); setPreview(false); setPromotionResult(null); }, [destinationSemesterId, sourceSemesterId, sourceDivisionId]);

  const saveSemester = async (event: React.FormEvent) => {
    event.preventDefault(); if (!editSemester) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiPatch(`/api/semesters/${editSemester.id}`, { name: editSemester.name, startDate: editSemester.startDate, endDate: editSemester.endDate });
      setNotice("Semester details updated."); setEditSemester(null); await load();
    } catch (e: any) { setError(e?.message || "Could not update semester."); }
    finally { setBusy(false); }
  };

  const activateSemester = async (semester: Semester) => {
    if (!window.confirm(`Set ${semester.name} as the active semester? Other semesters will be deactivated.`)) return;
    setBusy(true); setError(""); setNotice("");
    try { await apiPatch(`/api/semesters/${semester.id}/activate`, {}); setNotice(`${semester.name} is now active.`); await load(); }
    catch (e: any) { setError(e?.message || "Could not activate semester."); }
    finally { setBusy(false); }
  };

  const saveSubject = async (event: React.FormEvent) => {
    event.preventDefault(); if (!editSubject) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiPatch(`/api/subjects/${editSubject.id}`, { code: editSubject.code, name: editSubject.name, teacherId: editSubject.teacherId, teacherName: editSubject.teacherName, semesterId: editSubject.semesterId, credits: undefined });
      setNotice("Subject updated successfully."); setEditSubject(null); await load();
    } catch (e: any) { setError(e?.message || "Could not update subject."); }
    finally { setBusy(false); }
  };

  const runPromotion = async () => {
    if (!sourceSemesterId || !destinationSemesterId || !destinationDivisionId) return;
    const source = semesters.find(s => s.id === sourceSemesterId);
    const destination = semesters.find(s => s.id === destinationSemesterId);
    if (!window.confirm(`Promote ${eligibleStudents.length} student(s) from ${source?.name} to ${destination?.name}? Existing marks, attendance, and previous enrollment history will be preserved.`)) return;
    setBusy(true); setError(""); setNotice(""); setPromotionResult(null);
    try {
      const result = await apiPost<any>("/api/student-promotion", { sourceSemesterId, destinationSemesterId, destinationDivisionId, ...(sourceDivisionId ? { sourceDivisionId } : {}) });
      setPromotionResult(result);
      setNotice(`Promotion finished: ${result.promoted} promoted, ${result.skipped} skipped, ${result.failed} failed.`);
      setPreview(false);
      const res = await apiGet<ListResponse<StudentRecord>>(`/api/students?semesterId=${encodeURIComponent(sourceSemesterId)}&limit=500`);
      setStudents(res.items ?? []);
    } catch (e: any) { setError(e?.message || "Promotion failed. No success should be assumed; review the error before retrying."); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="flex items-center justify-center gap-3 p-12 text-slate-500"><Loader2 className="animate-spin" /> Loading academic management…</div>;

  return <div className="mx-auto max-w-7xl space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-indigo-700 to-violet-700 p-6 text-white shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-100">Admin workspace</p><h1 className="mt-2 text-2xl font-black">Academic Management</h1><p className="mt-1 text-sm text-indigo-100">Manage semesters, subjects, and sequential student promotion.</p></div><button className={`${buttonClass} bg-white/15 hover:bg-white/25`} onClick={() => void load()}><RefreshCw size={16}/> Refresh</button></div>
    </header>
    {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
    {notice && <div role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><CheckCircle2 size={18}/>{notice}</div>}
    <div className="flex flex-wrap gap-2">{([{id:"semesters",label:"Semesters",icon:CalendarDays},{id:"subjects",label:"Subjects",icon:BookOpen},{id:"promotion",label:"Promote Students",icon:Users}] as const).map(item => { const Icon=item.icon; return <button key={item.id} onClick={() => setTab(item.id)} className={`${buttonClass} ${tab===item.id?"bg-indigo-600 text-white":"border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"}`}><Icon size={16}/>{item.label}</button>; })}</div>

    {tab === "semesters" && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="mb-4"><h2 className="text-lg font-bold">Semester Management</h2><p className="text-sm text-slate-500">Keep all six semesters. Edit dates/details or set the current semester active.</p></div><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{orderedSemesters.map(semester => <article key={semester.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700"><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">{semester.name}</h3><p className="mt-1 text-xs text-slate-500">{semester.startDate?.slice(0,10) || "No start date"} — {semester.endDate?.slice(0,10) || "No end date"}</p></div><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${semester.isActive?"bg-emerald-100 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{semester.isActive?"Active":"Inactive"}</span></div><div className="mt-4 flex gap-2"><button className={`${buttonClass} border border-slate-200 px-3 py-2 text-xs dark:border-slate-700`} onClick={() => setEditSemester({...semester})}><Pencil size={14}/> Edit</button>{!semester.isActive && <button disabled={busy} className={`${buttonClass} bg-indigo-600 px-3 py-2 text-xs text-white hover:bg-indigo-700`} onClick={() => void activateSemester(semester)}>Set Active</button>}</div></article>)}</div></section>}

    {tab === "subjects" && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-bold">Subject Management</h2><p className="text-sm text-slate-500">Edit subject details and semester assignment without deleting historical records.</p></div><input className={`${inputClass} max-w-sm`} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search code, subject, teacher…"/></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800"><tr><th className="p-3">Code</th><th className="p-3">Subject</th><th className="p-3">Teacher</th><th className="p-3">Semester</th><th className="p-3">Action</th></tr></thead><tbody>{filteredSubjects.map(subject=><tr key={subject.id} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3 font-semibold">{subject.code}</td><td className="p-3">{subject.name}</td><td className="p-3">{subject.teacherName || subject.teacherId}</td><td className="p-3">{semesters.find(s=>s.id===subject.semesterId)?.name || "Unknown semester"}</td><td className="p-3"><button className={`${buttonClass} border border-slate-200 px-3 py-2 text-xs dark:border-slate-700`} onClick={()=>setEditSubject({...subject})}><Pencil size={14}/> Edit</button></td></tr>)}</tbody></table>{filteredSubjects.length===0&&<p className="p-8 text-center text-sm text-slate-500">No subjects found.</p>}</div></section>}

    {tab === "promotion" && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="mb-5"><h2 className="text-lg font-bold">One-Click Student Promotion</h2><p className="text-sm text-slate-500">Each action advances students exactly one semester: 1→2→3→4→5→6. Semester 6 is final.</p></div><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4"><label className="space-y-1.5 text-sm font-semibold">Current semester<select className={inputClass} value={sourceSemesterId} onChange={e=>setSourceSemesterId(e.target.value)}><option value="">Select source</option>{orderedSemesters.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label className="space-y-1.5 text-sm font-semibold">Current division<select className={inputClass} value={sourceDivisionId} onChange={e=>setSourceDivisionId(e.target.value)}><option value="">Select division</option>{sourceDivisions.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className="space-y-1.5 text-sm font-semibold">Next semester<select className={inputClass} value={destinationSemesterId} onChange={e=>setDestinationSemesterId(e.target.value)} disabled={!destinationSemesters.length}><option value="">{destinationSemesters.length?"Select next semester":"No valid next semester"}</option>{destinationSemesters.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label className="space-y-1.5 text-sm font-semibold">Destination division<input className={inputClass} value={matchedDestinationDivision?.name ?? (sourceDivisionId ? "No matching division in next semester" : "Select current division first")} readOnly /></label></div><div className="mt-5 flex flex-wrap items-center gap-3"><div className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200"><strong>{eligibleStudents.length}</strong> eligible students in selected source group</div><button disabled={busy||!sourceSemesterId||!sourceDivisionId||!destinationSemesterId||!destinationDivisionId||eligibleStudents.length===0||!destinationSemesters.length} className={`${buttonClass} bg-indigo-600 text-white hover:bg-indigo-700`} onClick={()=>setPreview(true)}><ShieldCheck size={16}/> Preview & Promote <ChevronRight size={16}/></button></div>{sourceSemester && semesterNumber(sourceSemester.name)===6 && <p className="mt-3 text-sm font-medium text-amber-700">Semester 6 is the final semester. Students cannot be promoted beyond it.</p>}{preview&&<div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30"><h3 className="font-bold text-amber-950 dark:text-amber-100">Confirm promotion</h3><p className="mt-1 text-sm text-amber-900 dark:text-amber-200">{eligibleStudents.length} student(s) will move from <strong>{sourceSemester?.name}</strong> to <strong>{semesters.find(s=>s.id===destinationSemesterId)?.name}</strong>. Previous enrollments, marks, attendance, submissions, enrollment numbers, and login accounts will be preserved. Students already moved or with an existing destination enrollment will be skipped.</p><div className="mt-3 flex gap-2"><button disabled={busy} className={`${buttonClass} bg-amber-700 text-white hover:bg-amber-800`} onClick={()=>void runPromotion()}>{busy?<Loader2 className="animate-spin" size={16}/>:<CheckCircle2 size={16}/>} Confirm Promotion</button><button disabled={busy} className={`${buttonClass} border border-amber-300 text-amber-900`} onClick={()=>setPreview(false)}>Cancel</button></div></div>}{promotionResult&&<div className="mt-5 grid gap-3 sm:grid-cols-4">{[["Eligible",promotionResult.totalEligible],["Promoted",promotionResult.promoted],["Skipped",promotionResult.skipped],["Failed",promotionResult.failed]].map(([label,value])=><div key={String(label)} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-black">{value}</p></div>)}</div>}</section>}

    {editSemester && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4"><form onSubmit={saveSemester} className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900"><h2 className="text-xl font-bold">Edit semester</h2><label className="block space-y-1 text-sm font-semibold">Semester name<input required className={inputClass} value={editSemester.name} onChange={e=>setEditSemester({...editSemester,name:e.target.value})}/></label><label className="block space-y-1 text-sm font-semibold">Start date<input required type="date" className={inputClass} value={editSemester.startDate?.slice(0,10)||""} onChange={e=>setEditSemester({...editSemester,startDate:e.target.value})}/></label><label className="block space-y-1 text-sm font-semibold">End date<input required type="date" className={inputClass} value={editSemester.endDate?.slice(0,10)||""} onChange={e=>setEditSemester({...editSemester,endDate:e.target.value})}/></label><p className="text-xs text-slate-500">For sequential promotion, name the semester clearly, e.g. “Semester 3”.</p><div className="flex justify-end gap-2"><button type="button" className={`${buttonClass} border border-slate-200`} onClick={()=>setEditSemester(null)}>Cancel</button><button disabled={busy} className={`${buttonClass} bg-indigo-600 text-white`}>{busy?<Loader2 size={16} className="animate-spin"/>:"Save changes"}</button></div></form></div>}

    {editSubject && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4"><form onSubmit={saveSubject} className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900"><h2 className="text-xl font-bold">Edit subject</h2><label className="block space-y-1 text-sm font-semibold">Subject code<input required className={inputClass} value={editSubject.code} onChange={e=>setEditSubject({...editSubject,code:e.target.value})}/></label><label className="block space-y-1 text-sm font-semibold">Subject name<input required className={inputClass} value={editSubject.name} onChange={e=>setEditSubject({...editSubject,name:e.target.value})}/></label><label className="block space-y-1 text-sm font-semibold">Teacher UID<input required className={inputClass} value={editSubject.teacherId} onChange={e=>setEditSubject({...editSubject,teacherId:e.target.value})}/><span className="text-xs font-normal text-slate-500">Enter an existing teacher account UID. The server validates it.</span></label><label className="block space-y-1 text-sm font-semibold">Teacher display name<input className={inputClass} value={editSubject.teacherName||""} onChange={e=>setEditSubject({...editSubject,teacherName:e.target.value})}/></label><label className="block space-y-1 text-sm font-semibold">Semester<select required className={inputClass} value={editSubject.semesterId} onChange={e=>setEditSubject({...editSubject,semesterId:e.target.value})}>{orderedSemesters.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><div className="flex justify-end gap-2"><button type="button" className={`${buttonClass} border border-slate-200`} onClick={()=>setEditSubject(null)}>Cancel</button><button disabled={busy} className={`${buttonClass} bg-indigo-600 text-white`}>{busy?<Loader2 size={16} className="animate-spin"/>:"Save subject"}</button></div></form></div>}
  </div>;
};
