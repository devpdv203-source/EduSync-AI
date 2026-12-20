import React, { useEffect, useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../lib/apiClient";
import type { AttendanceSessionContext, TimetableSlot } from "../../types";
import { CalendarDays, Clock, Building, CheckCircle2, LockKeyhole, Plus, Pencil, Trash2, UserRound, RefreshCw } from "lucide-react";

interface Props { onTakeAttendance?: (context: AttendanceSessionContext) => void; }
type Slot = TimetableSlot & { teacherId?: string };
type Day = TimetableSlot["day"];
const DAYS: Day[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const timeMinutes = (v: string) => {
  const m = v.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return -1;
  return (Number(m[1]) % 12 + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m[2]);
};
const dateLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const dayToday = () => DAYS[(new Date().getDay() + 6) % 7] || "Monday";

export const TimetableManager: React.FC<Props> = ({ onTakeAttendance }) => {
  const { divisions, subjects, semesters, selectedSemesterId, currentUser, role, students } = useApp();
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedSemester, setSelectedSemester] = useState(selectedSemesterId);
  const [selectedDivision, setSelectedDivision] = useState("all");
  const [view, setView] = useState<"semester" | "teacher">("semester");
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const blankForm = () => ({ semesterId: selectedSemesterId, divisionId: "", subjectId: "", day: "Monday" as Day, startTime: "09:00 AM", endTime: "10:00 AM", period: "1", roomNo: "", sessionType: "lecture" as "lecture"|"lab"|"extra", targetAll: false, status: "scheduled" as "scheduled"|"cancelled", teacherId: currentUser.uid, teacherName: currentUser.name });
  const [form, setForm] = useState(blankForm);

  const load = async () => {
    setLoading(true); setError("");
    try {
      const result = await apiGet<{items: Slot[]}>(`/api/timetable${role === "student" ? "" : `?semesterId=${encodeURIComponent(selectedSemester)}`}`);
      setSlots(Array.isArray(result.items) ? result.items : []);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load timetable."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [role, selectedSemester]);

  const formDivisions = useMemo(() => divisions.filter(d => d.semesterId === form.semesterId), [divisions, form.semesterId]);
  const formSubjects = useMemo(() => subjects.filter(s => s.semesterId === form.semesterId && (role === "admin" || s.teacherId === currentUser.uid)), [subjects, form.semesterId, role, currentUser.uid]);
  useEffect(() => {
    if (!formDivisions.some(d => d.id === form.divisionId)) setForm(p => ({...p, divisionId: formDivisions[0]?.id || ""}));
  }, [formDivisions, form.divisionId]);
  useEffect(() => {
    if (!formSubjects.some(s => s.id === form.subjectId)) setForm(p => ({...p, subjectId: formSubjects[0]?.id || ""}));
  }, [formSubjects, form.subjectId]);

  const student = students.find(s => s.uid === currentUser.uid || s.id === currentUser.uid || s.email === currentUser.email);
  const studentDivisionId = student?.divisionId || currentUser.divisionId || "";
  const studentSemesterId = student?.semesterId || selectedSemesterId;
  const visibleSlots = useMemo(() => slots.filter(s => {
    if (role === "student") return (s.semesterId || selectedSemesterId) === studentSemesterId &&
      (s.divisionId === "all" || s.divisionId === studentDivisionId || (s.targetDivisionIds || []).includes(studentDivisionId));
    const semesterMatch = (s.semesterId || selectedSemester) === selectedSemester;
    const divisionMatch = selectedDivision === "all" || s.divisionId === selectedDivision || (s.targetDivisionIds || []).includes(selectedDivision);
    const teacherMatch = view !== "teacher" || s.teacherId === currentUser.uid;
    return semesterMatch && divisionMatch && teacherMatch;
  }), [slots, role, selectedSemesterId, studentSemesterId, studentDivisionId, selectedSemester, selectedDivision, view, currentUser.uid]);

  const openNew = () => { setEditing(null); setForm({...blankForm(), semesterId: selectedSemester, divisionId: divisions.find(d => d.semesterId === selectedSemester)?.id || "", subjectId: subjects.find(s => s.semesterId === selectedSemester && (role === "admin" || s.teacherId === currentUser.uid))?.id || ""}); setModal(true); };
  const openEdit = (slot: Slot) => {
    setEditing(slot.id);
    setForm({ semesterId: slot.semesterId || selectedSemester, divisionId: slot.divisionId === "all" ? (slot.targetDivisionIds?.[0] || "") : slot.divisionId, subjectId: slot.subjectId, day: slot.day, startTime: slot.startTime, endTime: slot.endTime, period: String(slot.period || 1), roomNo: slot.roomNo || "", sessionType: (String(slot.sessionType).toLowerCase() === "lab" ? "lab" : String(slot.sessionType).toLowerCase() === "extra" ? "extra" : "lecture"), targetAll: slot.divisionId === "all", status: String(slot.status).toLowerCase() === "cancelled" ? "cancelled" : "scheduled", teacherId: slot.teacherId || currentUser.uid, teacherName: slot.teacherName || currentUser.name });
    setModal(true);
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subjectId || !form.divisionId) { alert("Select a subject and division."); return; }
    if (timeMinutes(form.startTime) < 0 || timeMinutes(form.endTime) <= timeMinutes(form.startTime)) { alert("Use times like 09:00 AM and make sure the end time is later."); return; }
    const targetDivisionIds = form.targetAll ? formDivisions.map(d => d.id) : [form.divisionId];
    const body = { semesterId: form.semesterId, divisionId: form.targetAll ? "all" : form.divisionId, targetDivisionIds, subjectId: form.subjectId, day: form.day, startTime: form.startTime.toUpperCase(), endTime: form.endTime.toUpperCase(), period: Number(form.period) || 1, roomNo: form.roomNo, sessionType: form.sessionType, status: form.status, teacherId: form.teacherId, teacherName: form.teacherName };
    try {
      if (editing) await apiPatch(`/api/timetable/${encodeURIComponent(editing)}`, body);
      else await apiPost("/api/timetable", body);
      setModal(false); await load();
    } catch (e) { alert(e instanceof Error ? e.message : "Could not save timetable slot."); }
  };
  const remove = async (slot: Slot) => {
    if (!window.confirm(`Delete ${slot.subjectName} on ${slot.day}?`)) return;
    try { await apiDelete(`/api/timetable/${encodeURIComponent(slot.id)}`); await load(); }
    catch (e) { alert(e instanceof Error ? e.message : "Could not delete timetable slot."); }
  };
  const buildContext = (slot: Slot): AttendanceSessionContext => {
    const ids = slot.targetDivisionIds?.length ? slot.targetDivisionIds : slot.divisionId === "all" ? divisions.filter(d => d.semesterId === slot.semesterId).map(d => d.id) : [slot.divisionId];
    return { sessionId: slot.sessionId || slot.id, semesterId: slot.semesterId || selectedSemester, subjectId: slot.subjectId, teacherId: slot.teacherId || currentUser.uid, divisionId: slot.divisionId, targetDivisionIds: ids, date: dateLocal(), timeSlot: `${slot.startTime} - ${slot.endTime}`, period: slot.period || 1, sessionType: String(slot.sessionType).toLowerCase() === "lab" ? "lab" : String(slot.sessionType).toLowerCase() === "extra" ? "extra" : "lecture", status: String(slot.status).toLowerCase() === "cancelled" ? "cancelled" : "scheduled" };
  };
  const now = new Date();
  const activeSlot = slots.find(s => s.teacherId === currentUser.uid && s.day === dayToday() && now.getHours()*60+now.getMinutes() >= timeMinutes(s.startTime) && now.getHours()*60+now.getMinutes() <= timeMinutes(s.endTime));
  const divisionName = (id: string) => id === "all" ? "All divisions" : divisions.find(d => d.id === id)?.name || id;

  return <div className="space-y-6">
    <header className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div><div className="flex items-center gap-2 text-indigo-600"><CalendarDays className="w-5 h-5"/><h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{role === "student" ? "My Class Timetable" : "Timetable Management"}</h2></div><p className="text-xs text-slate-500 mt-1">{role === "student" ? "Your semester and division schedule." : "Create, edit, and manage class schedules and your teaching periods."}</p></div>
      {role !== "student" && <div className="flex flex-wrap gap-2"><button onClick={() => setView("semester")} className={`px-3 py-2 rounded-xl text-xs font-bold ${view === "semester" ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"}`}>Semester timetable</button><button onClick={() => setView("teacher")} className={`px-3 py-2 rounded-xl text-xs font-bold ${view === "teacher" ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"}`}><UserRound className="w-3 h-3 inline mr-1"/>My teaching timetable</button><button onClick={openNew} className="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"><Plus className="w-3 h-3 inline mr-1"/>Create timetable</button></div>}
    </header>
    {error && <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">{error}<button onClick={() => void load()} className="ml-3 underline">Retry</button></div>}
    {role !== "student" && <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border flex flex-wrap items-center gap-3"><label className="text-xs font-bold">Semester</label><select value={selectedSemester} onChange={e => {setSelectedSemester(e.target.value);setSelectedDivision("all");}} className="px-3 py-2 rounded-xl border bg-transparent text-xs">{semesters.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{view === "semester" && <><label className="text-xs font-bold">Division</label><select value={selectedDivision} onChange={e => setSelectedDivision(e.target.value)} className="px-3 py-2 rounded-xl border bg-transparent text-xs"><option value="all">All divisions</option>{divisions.filter(d => d.semesterId === selectedSemester).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></>}<button onClick={() => void load()} className="ml-auto px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"><RefreshCw className="w-3 h-3 inline mr-1"/>Refresh</button></div>}
    {role !== "student" && view === "teacher" && activeSlot && <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 text-sm"><strong>Class in progress:</strong> {activeSlot.subjectName} · {activeSlot.startTime}–{activeSlot.endTime} · {divisionName(activeSlot.divisionId)} <button onClick={() => onTakeAttendance?.(buildContext(activeSlot))} className="ml-3 mt-2 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Take attendance</button></div>}
    {modal && <form onSubmit={save} className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <h3 className="sm:col-span-2 lg:col-span-3 font-bold">{editing ? "Edit timetable slot" : "Create timetable slot"}</h3>
      <label className="text-xs font-semibold">Semester<select value={form.semesterId} onChange={e => setForm(p => ({...p, semesterId:e.target.value, divisionId:"", subjectId:""}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent">{semesters.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="text-xs font-semibold">Division<select required value={form.divisionId} onChange={e => setForm(p => ({...p, divisionId:e.target.value, targetAll:false}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent">{formDivisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className="text-xs font-semibold">Subject<select required value={form.subjectId} onChange={e => setForm(p => ({...p, subjectId:e.target.value}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent">{formSubjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {role === "admin" && <><label className="text-xs font-semibold">Teacher UID<input value={form.teacherId} onChange={e => setForm(p => ({...p, teacherId:e.target.value}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent"/></label><label className="text-xs font-semibold">Teacher name<input value={form.teacherName} onChange={e => setForm(p => ({...p, teacherName:e.target.value}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent"/></label></>}
      <label className="text-xs font-semibold">Day<select value={form.day} onChange={e => setForm(p => ({...p, day:e.target.value as Day}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent">{DAYS.map(d => <option key={d}>{d}</option>)}</select></label>
      <label className="text-xs font-semibold">Start time<input required value={form.startTime} onChange={e => setForm(p => ({...p, startTime:e.target.value}))} placeholder="09:00 AM" className="mt-1 w-full p-2 rounded-xl border bg-transparent"/></label>
      <label className="text-xs font-semibold">End time<input required value={form.endTime} onChange={e => setForm(p => ({...p, endTime:e.target.value}))} placeholder="10:00 AM" className="mt-1 w-full p-2 rounded-xl border bg-transparent"/></label>
      <label className="text-xs font-semibold">Period<input type="number" min="1" value={form.period} onChange={e => setForm(p => ({...p, period:e.target.value}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent"/></label>
      <label className="text-xs font-semibold">Room / Lab<input value={form.roomNo} onChange={e => setForm(p => ({...p, roomNo:e.target.value}))} placeholder="Lab 2 / Room 101" className="mt-1 w-full p-2 rounded-xl border bg-transparent"/></label>
      <label className="text-xs font-semibold">Session type<select value={form.sessionType} onChange={e => setForm(p => ({...p, sessionType:e.target.value as "lecture"|"lab"|"extra"}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent"><option value="lecture">Lecture</option><option value="lab">Lab</option><option value="extra">Extra</option></select></label>
      <label className="text-xs font-semibold">Status<select value={form.status} onChange={e => setForm(p => ({...p, status:e.target.value as "scheduled"|"cancelled"}))} className="mt-1 w-full p-2 rounded-xl border bg-transparent"><option value="scheduled">Scheduled</option><option value="cancelled">Cancelled</option></select></label>
      <label className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={form.targetAll} onChange={e => setForm(p => ({...p, targetAll:e.target.checked}))}/> Apply this class to every division in this semester</label>
      <div className="sm:col-span-2 lg:col-span-3 flex gap-2"><button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">{editing ? "Save changes" : "Create class"}</button><button type="button" onClick={() => setModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">Cancel</button></div>
    </form>}
    {loading ? <div className="p-8 text-center text-sm text-slate-500">Loading timetable…</div> : <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{DAYS.map(day => {
      const list = visibleSlots.filter(s => s.day === day).sort((a,b) => timeMinutes(a.startTime)-timeMinutes(b.startTime));
      return <section key={day} className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3"><div className="pb-3 border-b flex items-center justify-between"><h3 className="text-sm font-bold">{day}</h3><span className="text-[10px] text-slate-400">{list.length} classes</span></div>
        {!list.length ? <p className="py-6 text-center text-[11px] text-slate-400">No classes scheduled.</p> : list.map(slot => {
          const cancelled = String(slot.status || "scheduled").toLowerCase() === "cancelled";
          const editable = role !== "student" && (role === "admin" || slot.teacherId === currentUser.uid);
          return <article key={slot.id} className={`p-3 rounded-2xl border space-y-2 ${cancelled ? "bg-rose-50 border-rose-200" : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/60"}`}><div className="flex items-center gap-1 text-[10px] font-bold text-indigo-600"><Clock className="w-3 h-3"/>{slot.startTime} – {slot.endTime}</div><h4 className="text-xs font-bold">{slot.subjectName || subjects.find(s => s.id === slot.subjectId)?.name || "Class"}</h4><div className="text-[10px] text-slate-500"><Building className="w-3 h-3 inline mr-1"/>{slot.roomNo || "TBA"} · {divisionName(slot.divisionId)}</div>{role !== "student" && <div className="text-[10px] text-slate-500">Teacher: {slot.teacherName || slot.teacherId}</div>}
          {cancelled ? <div className="text-[10px] font-bold text-rose-600"><LockKeyhole className="w-3 h-3 inline mr-1"/>Cancelled</div> : role !== "student" ? <button onClick={() => onTakeAttendance?.(buildContext(slot))} className="w-full px-2.5 py-2 rounded-xl bg-indigo-600 text-white text-[10px] font-bold"><CheckCircle2 className="w-3.5 h-3.5 inline mr-1"/>Take attendance</button> : null}
          {editable && <div className="flex gap-3"><button onClick={() => openEdit(slot)} className="text-[10px] font-bold text-indigo-600"><Pencil className="w-3 h-3 inline mr-1"/>Edit</button><button onClick={() => void remove(slot)} className="text-[10px] font-bold text-rose-600"><Trash2 className="w-3 h-3 inline mr-1"/>Delete</button></div>}
          </article>;
        })}</section>;
    })}</div>}
    {role === "student" && !loading && visibleSlots.length === 0 && <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border text-sm text-slate-500">No timetable published for your semester/division yet.</div>}
  </div>;
};
