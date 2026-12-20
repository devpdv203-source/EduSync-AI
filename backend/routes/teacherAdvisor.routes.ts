import { Router, type Request, type Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { getAdminDb } from "../config/firebase";
import { verifyFirebaseToken } from "../middleware/auth";
import { requireRole } from "../middleware/authorize";
import { getTeacherAuthorizedDivisionIds } from "../utils/teacherScope";

const router = Router();
type AnyDoc = Record<string, any>;
const asNum = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : 0;
const inList = (value: unknown, ids: Set<string>) => typeof value === "string" && ids.has(value);

router.get("/", verifyFirebaseToken, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
  try {
    const db = getAdminDb();
    const semesterId = typeof req.query.semesterId === "string" ? req.query.semesterId : "";
    const requestedDivision = typeof req.query.divisionId === "string" ? req.query.divisionId : "all";
    if (!semesterId) return res.status(400).json({ success: false, error: "semesterId is required." });

    const [studentSnap, subjectSnap, attendanceSnap, marksSnap, assignmentSnap, submissionSnap] = await Promise.all([
      db.collection("students").where("semesterId", "==", semesterId).get(),
      db.collection("subjects").where("semesterId", "==", semesterId).get(),
      db.collection("attendance").where("semesterId", "==", semesterId).get(),
      db.collection("marks").where("semesterId", "==", semesterId).get(),
      db.collection("assignments").where("semesterId", "==", semesterId).get(),
      db.collection("submissions").where("semesterId", "==", semesterId).get(),
    ]);

    let subjects = subjectSnap.docs.map(d => ({ id: d.id, ...d.data() } as AnyDoc));
    let students = studentSnap.docs.map(d => ({ id: d.id, ...d.data() } as AnyDoc));
    let attendance = attendanceSnap.docs.map(d => ({ id: d.id, ...d.data() } as AnyDoc));
    let marks = marksSnap.docs.map(d => ({ id: d.id, ...d.data() } as AnyDoc));
    let assignments = assignmentSnap.docs.map(d => ({ id: d.id, ...d.data() } as AnyDoc));
    let submissions = submissionSnap.docs.map(d => ({ id: d.id, ...d.data() } as AnyDoc));

    if (req.user!.role === "teacher") {
      const ownedSubjectIds = new Set(subjects.filter(s => s.teacherId === req.user!.uid).map(s => s.id));
      const authorizedDivisions = await getTeacherAuthorizedDivisionIds(db, req.user!.uid, semesterId);
      subjects = subjects.filter(s => ownedSubjectIds.has(s.id));
      students = students.filter(s => authorizedDivisions.has(String(s.divisionId || "")));
      const ownedIds = new Set(subjects.map(s => s.id));
      const studentIds = new Set(students.flatMap(s => [String(s.id), String(s.uid || ""), String(s.enrollmentNo || "")]).filter(Boolean));
      attendance = attendance.filter(a => ownedIds.has(String(a.subjectId)) && (authorizedDivisions.has(String(a.divisionId)) || (Array.isArray(a.targetDivisionIds) && a.targetDivisionIds.some((id: string) => authorizedDivisions.has(id)))));
      marks = marks.filter(m => ownedIds.has(String(m.subjectId)) && studentIds.has(String(m.studentId)));
      assignments = assignments.filter(a => ownedIds.has(String(a.subjectId)) && (a.divisionId === "all" || authorizedDivisions.has(String(a.divisionId)) || (Array.isArray(a.targetDivisionIds) && a.targetDivisionIds.some((id: string) => authorizedDivisions.has(id)))));
      const assignmentIds = new Set(assignments.map(a => a.id));
      submissions = submissions.filter(s => assignmentIds.has(String(s.assignmentId)));
    }

    if (requestedDivision !== "all") {
      students = students.filter(s => String(s.divisionId) === requestedDivision);
      attendance = attendance.filter(a => String(a.divisionId) === requestedDivision || (Array.isArray(a.targetDivisionIds) && a.targetDivisionIds.includes(requestedDivision)));
      marks = marks.filter(m => String(m.divisionId || students.find(s => [s.id, s.uid, s.enrollmentNo].includes(m.studentId))?.divisionId || "") === requestedDivision);
      assignments = assignments.filter(a => a.divisionId === "all" || a.divisionId === requestedDivision || (Array.isArray(a.targetDivisionIds) && a.targetDivisionIds.includes(requestedDivision)));
      const assignmentIds = new Set(assignments.map(a => a.id));
      submissions = submissions.filter(s => assignmentIds.has(String(s.assignmentId)));
    }

    const studentIds = new Set(students.flatMap(s => [String(s.id), String(s.uid || ""), String(s.enrollmentNo || "")]).filter(Boolean));
    const presentCount = attendance.reduce((n, a) => n + (Array.isArray(a.presentStudentIds) ? a.presentStudentIds.filter((id: string) => studentIds.has(String(id))).length : 0), 0);
    const absentCount = attendance.reduce((n, a) => n + (Array.isArray(a.absentStudentIds) ? a.absentStudentIds.filter((id: string) => studentIds.has(String(id))).length : 0), 0);
    const lateCount = attendance.reduce((n, a) => n + (Array.isArray(a.lateStudentIds) ? a.lateStudentIds.filter((id: string) => studentIds.has(String(id))).length : 0), 0);
    const attendanceTotal = presentCount + absentCount + lateCount;
    const attendancePct = attendanceTotal ? Math.round(((presentCount + lateCount) / attendanceTotal) * 100) : null;

    const subjectSummaries = subjects.map(subject => {
      const subjectMarks = marks.filter(m => String(m.subjectId) === subject.id);
      const avg = subjectMarks.length ? Math.round(subjectMarks.reduce((sum, m) => sum + asNum(m.total ?? (asNum(m.internal) + asNum(m.practical) + asNum(m.termEnd))), 0) / subjectMarks.length) : null;
      const subjectAttendance = attendance.filter(a => String(a.subjectId) === subject.id);
      const p = subjectAttendance.reduce((n, a) => n + (Array.isArray(a.presentStudentIds) ? a.presentStudentIds.filter((id: string) => studentIds.has(String(id))).length : 0), 0);
      const ab = subjectAttendance.reduce((n, a) => n + (Array.isArray(a.absentStudentIds) ? a.absentStudentIds.filter((id: string) => studentIds.has(String(id))).length : 0), 0);
      const late = subjectAttendance.reduce((n, a) => n + (Array.isArray(a.lateStudentIds) ? a.lateStudentIds.filter((id: string) => studentIds.has(String(id))).length : 0), 0);
      const total = p + ab + late;
      const att = total ? Math.round(((p + late) / total) * 100) : null;
      const subjectAssignments = assignments.filter(a => String(a.subjectId) === subject.id);
      const ids = new Set(subjectAssignments.map(a => a.id));
      const subjectSubmissions = submissions.filter(s => ids.has(String(s.assignmentId)) && ["submitted", "evaluated"].includes(String(s.status)));
      const expected = subjectAssignments.reduce((n, a) => n + students.filter(st => a.divisionId === "all" || a.divisionId === st.divisionId || (Array.isArray(a.targetDivisionIds) && a.targetDivisionIds.includes(String(st.divisionId)))).length, 0);
      const completion = expected ? Math.round(Math.min(1, subjectSubmissions.length / expected) * 100) : null;
      return { subjectId: subject.id, subjectName: String(subject.name || subject.code || "Subject"), studentMarksCount: subjectMarks.length, averageMarks: avg, attendancePercent: att, assignmentCompletionPercent: completion, assignmentExpected: expected, assignmentSubmitted: subjectSubmissions.length };
    });

    const studentSummaries = students.map(st => {
      const idAliases = new Set([String(st.id), String(st.uid || ""), String(st.enrollmentNo || "")].filter(Boolean));
      const sm = marks.filter(m => idAliases.has(String(m.studentId)));
      const avg = sm.length ? Math.round(sm.reduce((sum, m) => sum + asNum(m.total ?? (asNum(m.internal) + asNum(m.practical) + asNum(m.termEnd))), 0) / sm.length) : null;
      const total = attendance.reduce((sum, a) => sum + (Array.isArray(a.presentStudentIds) ? a.presentStudentIds.filter((id: string) => idAliases.has(String(id))).length : 0) + (Array.isArray(a.absentStudentIds) ? a.absentStudentIds.filter((id: string) => idAliases.has(String(id))).length : 0) + (Array.isArray(a.lateStudentIds) ? a.lateStudentIds.filter((id: string) => idAliases.has(String(id))).length : 0), 0);
      const present = attendance.reduce((sum, a) => sum + (Array.isArray(a.presentStudentIds) ? a.presentStudentIds.filter((id: string) => idAliases.has(String(id))).length : 0) + (Array.isArray(a.lateStudentIds) ? a.lateStudentIds.filter((id: string) => idAliases.has(String(id))).length : 0), 0);
      const studentAttendance = total ? Math.round((present / total) * 100) : null;
      const studentAssignments = assignments.filter(a => a.divisionId === "all" || a.divisionId === st.divisionId || (Array.isArray(a.targetDivisionIds) && a.targetDivisionIds.includes(String(st.divisionId))));
      const completed = studentAssignments.filter(a => submissions.some(s => String(s.assignmentId) === a.id && [String(st.id), String(st.uid || ""), String(st.enrollmentNo || "")].includes(String(s.studentId)) && ["submitted", "evaluated"].includes(String(s.status)))).length;
      const completion = studentAssignments.length ? Math.round(completed / studentAssignments.length * 100) : null;
      return { studentId: String(st.id), studentName: String(st.name || "Student"), divisionId: String(st.divisionId || ""), averageMarks: avg, attendancePercent: studentAttendance, assignmentCompletionPercent: completion };
    });

    const lowMarks = studentSummaries.filter(s => s.averageMarks !== null && s.averageMarks < 50).length;
    const lowAttendance = studentSummaries.filter(s => s.attendancePercent !== null && s.attendancePercent < 75).length;
    const lowAssignments = studentSummaries.filter(s => s.assignmentCompletionPercent !== null && s.assignmentCompletionPercent < 70).length;
    const evidence = {
      semesterId, divisionId: requestedDivision, generatedAt: new Date().toISOString(),
      coverage: { students: students.length, subjects: subjects.length, attendanceRecords: attendance.length, marksRecords: marks.length, assignments: assignments.length, submissions: submissions.length },
      classMetrics: { attendancePercent: attendancePct, averageMarks: marks.length ? Math.round(marks.reduce((sum, m) => sum + asNum(m.total ?? (asNum(m.internal) + asNum(m.practical) + asNum(m.termEnd))), 0) / marks.length) : null, studentsBelow50Marks: lowMarks, studentsBelow75Attendance: lowAttendance, studentsBelow70AssignmentCompletion: lowAssignments },
      subjects: subjectSummaries,
      students: studentSummaries.map(s => ({ ...s, studentName: s.studentName }))
    };

    const ruleRecommendations: AnyDoc[] = [];
    if (attendancePct !== null && attendancePct < 75) ruleRecommendations.push({ priority: "high", title: "Improve class attendance", evidence: `Recorded attendance is ${attendancePct}% (${presentCount + lateCount} present/late out of ${attendanceTotal} marked attendances).`, action: "Review repeat absences and contact students who need support." });
    if (lowMarks > 0) ruleRecommendations.push({ priority: "high", title: "Support students with low marks", evidence: `${lowMarks} of ${students.length} students with available marks average below 50%.`, action: "Review assessment-level errors and plan a targeted revision or practice session." });
    if (lowAssignments > 0) ruleRecommendations.push({ priority: "medium", title: "Follow up on incomplete assignments", evidence: `${lowAssignments} students have less than 70% completion among assigned work.`, action: "Share a pending-work list and set a clear completion follow-up." });
    for (const subject of subjectSummaries) {
      if (subject.averageMarks !== null && subject.averageMarks < 50) ruleRecommendations.push({ priority: "high", title: `Review ${subject.subjectName}`, evidence: `Recorded average marks: ${subject.averageMarks}% across ${subject.studentMarksCount} mark records.`, action: "Inspect weak topics and assessment questions before planning remedial practice." });
      if (subject.attendancePercent !== null && subject.attendancePercent < 75) ruleRecommendations.push({ priority: "medium", title: `Check attendance in ${subject.subjectName}`, evidence: `Recorded attendance: ${subject.attendancePercent}%.`, action: "Check whether absences cluster around this subject and discuss barriers with students." });
    }
    if (!ruleRecommendations.length) ruleRecommendations.push({ priority: "info", title: "Keep monitoring progress", evidence: "No configured warning threshold was crossed, or the current data is insufficient to flag one.", action: "Continue recording attendance, marks and assignment submissions; compare trends after more records are available." });

    let aiSummary: string | null = null;
    if (process.env.GEMINI_API_KEY) {
      try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const prompt = `You are an evidence-based academic support assistant for teachers. Use only these aggregate, de-identified statistics; do not invent facts or diagnose students. Provide a concise 2-3 sentence summary and up to 3 practical recommendations with evidence. Clearly say when data is insufficient. JSON only: {"summary":"...","recommendations":[{"priority":"high|medium|info","title":"...","evidence":"...","action":"..."}]}. Data: ${JSON.stringify({ classMetrics: evidence.classMetrics, coverage: evidence.coverage, subjects: subjectSummaries, ruleRecommendations })}`;
        const response = await ai.models.generateContent({ model: "gemini-2.5-flash", contents: prompt, config: { responseMimeType: "application/json" } });
        const parsed = JSON.parse(response.text || "{}");
        if (typeof parsed.summary === "string") aiSummary = parsed.summary;
        if (Array.isArray(parsed.recommendations)) {
          const safe = parsed.recommendations.filter((r: AnyDoc) => r && typeof r.title === "string" && typeof r.evidence === "string" && typeof r.action === "string").slice(0, 3);
          if (safe.length) ruleRecommendations.unshift(...safe.map((r: AnyDoc) => ({ priority: ["high", "medium", "info"].includes(r.priority) ? r.priority : "info", title: r.title, evidence: r.evidence, action: r.action, generatedBy: "Gemini" })));
        }
      } catch (aiError) { console.error("Teacher Advisor Gemini summary failed; using evidence-based rules:", aiError); }
    }

    res.json({ success: true, data: { ...evidence, aiSummary, recommendations: ruleRecommendations.slice(0, 10) } });
  } catch (error) {
    console.error("GET /api/teacher-advisor error:", error);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Failed to analyse academic data." });
  }
});

export default router;
