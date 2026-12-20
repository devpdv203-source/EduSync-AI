
import React, { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import {
  FileSpreadsheet, Download, FileText, Printer, GraduationCap,
  CalendarCheck, ClipboardList, ShieldCheck, Search, ArrowUpRight
} from "lucide-react";
import { StudentPerformanceReport } from "./StudentPerformanceReport";
import { ClassPerformanceOverview } from "./ClassPerformanceOverview";

type ExportRow = Record<string, string | number | boolean | null | undefined>;

function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, rows: ExportRow[]) {
  if (!rows.length) {
    window.alert("No recorded data is available for this ledger yet.");
    return;
  }

  const headers = Array.from(new Set(rows.flatMap(row => Object.keys(row))));
  const csv = [
    headers.map(csvCell).join(","),
    ...rows.map(row => headers.map(key => csvCell(row[key])).join(","))
  ].join("\r\n");

  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const LedgerCard: React.FC<{
  icon: React.ReactNode;
  eyebrow: string;
  title: string;
  description: string;
  count: string;
  onCsv: () => void;
  onPdf: () => void;
}> = ({ icon, eyebrow, title, description, count, onCsv, onPdf }) => (
  <article className="group flex min-h-[285px] flex-col rounded-3xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-start justify-between gap-3">
      <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
        {icon}
      </div>
      <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {eyebrow}
      </span>
    </div>

    <h3 className="mt-5 text-lg font-bold text-slate-900 dark:text-white">
      {title}
    </h3>

    <p className="mt-2 flex-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
      {description}
    </p>

    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800">
      <span>{count}</span>
      <span className="flex items-center gap-1 text-indigo-600">
        Export options <ArrowUpRight className="h-3.5 w-3.5" />
      </span>
    </div>

    <div className="mt-3 grid grid-cols-2 gap-2">
      <button
        onClick={onCsv}
        className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
      >
        <Download className="h-4 w-4" />
        Download CSV
      </button>

      <button
        onClick={onPdf}
        className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Printer className="h-4 w-4" />
        Save PDF
      </button>
    </div>
  </article>
);

export const ReportsExporter: React.FC = () => {
  const {
    role,
    students,
    selectedSemester,
    selectedSemesterId,
    divisions,
    attendance,
    marks,
    midExamMarks,
    assignments,
    submissions,
    aiPredictions,
    getStudentOverallAttendanceSummary
  } = useApp();

  const [activeSubTab, setActiveSubTab] = useState<"performance_report" | "export_files">("performance_report");
  const [search, setSearch] = useState("");

  if (role === "student") return <StudentPerformanceReport />;

  const semesterStudents = useMemo(
    () => students.filter(s => !s.semesterId || s.semesterId === selectedSemesterId),
    [students, selectedSemesterId]
  );

  const visibleStudents = useMemo(() => {
    const q = search.trim().toLowerCase();

    return q
      ? semesterStudents.filter(s =>
          `${s.name} ${s.enrollmentNo} ${s.email}`.toLowerCase().includes(q)
        )
      : semesterStudents;
  }, [semesterStudents, search]);

  const studentKeys = useMemo(
    () => new Set(semesterStudents.flatMap(s => [s.id, s.uid, s.enrollmentNo])),
    [semesterStudents]
  );

  const studentName = (id: string) =>
    semesterStudents.find(s =>
      s.id === id || s.uid === id || s.enrollmentNo === id
    )?.name || id;

  const enrollment = (id: string) =>
    semesterStudents.find(s =>
      s.id === id || s.uid === id || s.enrollmentNo === id
    )?.enrollmentNo || "";

  const divisionName = (id: string) =>
    divisions.find(d => d.id === id)?.name || id || "—";

  const safeSemester = selectedSemesterId || "selected-semester";
  const printPdf = () => window.print();

  const attendanceRows: ExportRow[] = attendance
    .filter(a => !a.semesterId || a.semesterId === selectedSemesterId)
    .map(a => {
      const present = a.presentStudentIds.filter(id => studentKeys.has(id));
      const absent = a.absentStudentIds.filter(id => studentKeys.has(id));
      const late = (a.lateStudentIds || []).filter(id => studentKeys.has(id));

      return {
        semester: selectedSemester?.name || selectedSemesterId,
        date: a.date,
        period: a.period,
        subject: a.subjectName,
        division: divisionName(a.divisionId),
        presentCount: present.length,
        absentCount: absent.length,
        lateCount: late.length,
        presentStudents: present.map(studentName).join("; "),
        absentStudents: absent.map(studentName).join("; "),
        lateStudents: late.map(studentName).join("; "),
        recordedBy: a.recordedBy
      };
    });

  const markRows: ExportRow[] = marks
    .filter(m =>
      studentKeys.has(m.studentId) &&
      (!m.semesterId || m.semesterId === selectedSemesterId)
    )
    .map(m => ({
      semester: selectedSemester?.name || selectedSemesterId,
      student: studentName(m.studentId),
      enrollmentNo: enrollment(m.studentId),
      subject: m.subjectName,
      internal: m.internal,
      practical: m.practical,
      termEnd: m.termEnd,
      total: m.total,
      grade: m.grade,
      updatedAt: m.updatedAt
    }));

  const midRows: ExportRow[] = midExamMarks
    .filter(m =>
      studentKeys.has(m.studentId) &&
      (!m.semesterId || m.semesterId === selectedSemesterId)
    )
    .map(m => ({
      semester: selectedSemester?.name || selectedSemesterId,
      student: studentName(m.studentId),
      enrollmentNo: enrollment(m.studentId),
      subject: m.subjectName,
      score: m.score,
      maxScore: m.maxScore,
      percentage: m.maxScore
        ? Math.round(m.score / m.maxScore * 1000) / 10
        : "",
      examDate: m.examDate || "",
      updatedAt: m.updatedAt
    }));

  const semesterAssignments = assignments.filter(
    a => !a.semesterId || a.semesterId === selectedSemesterId
  );

  const assignmentIds = new Set(semesterAssignments.map(a => a.id));

  const assignmentRows: ExportRow[] = submissions
    .filter(s =>
      studentKeys.has(s.studentId) &&
      assignmentIds.has(s.assignmentId)
    )
    .map(s => ({
      semester: selectedSemester?.name || selectedSemesterId,
      student: studentName(s.studentId),
      enrollmentNo: enrollment(s.studentId),
      assignment: s.assignmentTitle,
      status: s.status,
      grade: s.grade ?? "",
      submittedAt: s.submittedAt,
      feedback: s.feedback || ""
    }));

  const riskRows: ExportRow[] = aiPredictions
    .filter(p => studentKeys.has(p.studentId))
    .map(p => ({
      semester: selectedSemester?.name || selectedSemesterId,
      student: p.studentName || studentName(p.studentId),
      subject: p.subjectName,
      predictedMarks: p.predictedMarks,
      predictedAttendance: p.predictedAttendance,
      riskCategory: p.riskCategory,
      weakTopics: p.weakTopics.join("; "),
      recommendations: p.recommendations.join("; "),
      generatedAt: p.generatedAt
    }));

  const exportRows = (label: string, rows: ExportRow[]) => () =>
    downloadCsv(`${label}-${safeSemester}.csv`, rows);

  const cards = [
    {
      title: "Division Attendance Ledger",
      eyebrow: "ATTENDANCE",
      description: "Session-wise attendance with present, absent and late counts, including student names.",
      count: `${attendanceRows.length} session records`,
      icon: <CalendarCheck className="h-6 w-6" />,
      rows: attendanceRows,
      slug: "attendance-ledger"
    },
    {
      title: "Official Marks & Grades",
      eyebrow: "ASSESSMENTS",
      description: "Recorded internal, practical and term-end marks, totals and grades for each student.",
      count: `${markRows.length} mark records`,
      icon: <FileSpreadsheet className="h-6 w-6" />,
      rows: markRows,
      slug: "marks-ledger"
    },
    {
      title: "Mid-Exam Ledger",
      eyebrow: "EXAM RESULTS",
      description: "Recorded mid-exam scores, maximum marks and calculated percentages.",
      count: `${midRows.length} exam records`,
      icon: <GraduationCap className="h-6 w-6" />,
      rows: midRows,
      slug: "mid-exam-ledger"
    },
    {
      title: "Assignment Submissions",
      eyebrow: "COURSEWORK",
      description: "Submission status, grades, timestamps and feedback for recorded assignments.",
      count: `${assignmentRows.length} submission records`,
      icon: <ClipboardList className="h-6 w-6" />,
      rows: assignmentRows,
      slug: "assignment-ledger"
    },
    {
      title: "AI Academic Risk Ledger",
      eyebrow: "AI INSIGHTS",
      description: "Existing predictions, risk labels, weak topics and recommendations, when available.",
      count: `${riskRows.length} prediction records`,
      icon: <ShieldCheck className="h-6 w-6" />,
      rows: riskRows,
      slug: "academic-risk-ledger"
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <button
          onClick={() => setActiveSubTab("performance_report")}
          className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition ${
            activeSubTab === "performance_report"
              ? "bg-indigo-600 text-white shadow-md"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          <GraduationCap className="h-4 w-4" />
          Class Performance Report
        </button>

        <button
          onClick={() => setActiveSubTab("export_files")}
          className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition ${
            activeSubTab === "export_files"
              ? "bg-indigo-600 text-white shadow-md"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Batch Data Ledger Exports
        </button>
      </div>

      {activeSubTab === "performance_report" ? (
        <div className="space-y-4">
          <ClassPerformanceOverview />

          <details className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <summary className="cursor-pointer font-semibold">
              Open individual student report
            </summary>
            <div className="mt-4">
              <StudentPerformanceReport />
            </div>
          </details>
        </div>
      ) : (
        <div className="space-y-6">
          <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-violet-700 to-purple-800 p-7 text-white shadow-lg">
            <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />

            <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div>
                <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold">
                  <FileSpreadsheet className="h-4 w-4" />
                  ACADEMIC DATA CENTER
                </div>

                <h2 className="text-2xl font-bold md:text-3xl">
                  Batch Data Ledger Exports
                </h2>

                <p className="mt-2 max-w-2xl text-sm leading-6 text-indigo-100">
                  Download clean, structured records for academic reporting and spreadsheet analysis. Exports use data currently available in EduSync.
                </p>
              </div>

              <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3 backdrop-blur">
                <p className="text-xs text-indigo-100">Selected semester</p>
                <p className="mt-1 font-semibold">
                  {selectedSemester?.name || "Not selected"}
                </p>
              </div>
            </div>
          </header>

          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryTile
              label="Students in scope"
              value={String(semesterStudents.length)}
              note="Selected semester"
              icon={<GraduationCap className="h-5 w-5" />}
            />

            <SummaryTile
              label="Attendance sessions"
              value={String(attendanceRows.length)}
              note="Recorded sessions"
              icon={<CalendarCheck className="h-5 w-5" />}
            />

            <SummaryTile
              label="Marks records"
              value={String(markRows.length)}
              note="Recorded results"
              icon={<FileSpreadsheet className="h-5 w-5" />}
            />

            <SummaryTile
              label="Submissions"
              value={String(assignmentRows.length)}
              note="Recorded submissions"
              icon={<ClipboardList className="h-5 w-5" />}
            />
          </section>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Available ledgers
              </h3>
              <p className="text-sm text-slate-500">
                Choose a ledger to download CSV or print/save the current page as PDF.
              </p>
            </div>

            <label className="relative block">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search student roster"
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400 sm:w-64 dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {cards.map(card => (
              <LedgerCard
                key={card.slug}
                icon={card.icon}
                eyebrow={card.eyebrow}
                title={card.title}
                description={card.description}
                count={card.count}
                onCsv={exportRows(card.slug, card.rows)}
                onPdf={printPdf}
              />
            ))}
          </div>

          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <div>
                <h3 className="font-bold">Semester student roster</h3>
                <p className="text-sm text-slate-500">
                  Preview of the student records included in the current semester scope.
                </p>
              </div>

              <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {visibleStudents.length} students shown
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/70">
                  <tr>
                    <th className="px-5 py-3">Student</th>
                    <th className="px-5 py-3">Enrollment</th>
                    <th className="px-5 py-3">Division</th>
                    <th className="px-5 py-3">Attendance</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>

                <tbody>
                  {visibleStudents.slice(0, 12).map(s => {
                    const attendanceSummary = getStudentOverallAttendanceSummary(
                      s.id,
                      selectedSemesterId
                    );

                    return (
                      <tr
                        key={s.id}
                        className="border-t border-slate-100 dark:border-slate-800"
                      >
                        <td className="px-5 py-3 font-medium">{s.name}</td>

                        <td className="px-5 py-3 text-slate-500">
                          {s.enrollmentNo || "—"}
                        </td>

                        <td className="px-5 py-3">
                          {s.divisionName || "—"}
                        </td>

                        <td className="px-5 py-3">
                          {attendanceSummary.totalConducted > 0
                            ? `${attendanceSummary.overallPercentage}%`
                            : "No data"}
                        </td>

                        <td className="px-5 py-3">
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                            {s.status || "—"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}

                  {!visibleStudents.length && (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                        No students found for this semester.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {visibleStudents.length > 12 && (
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800">
                Showing first 12 rows. The ledger CSV contains all matching records.
              </p>
            )}
          </section>

          <p className="text-xs text-slate-500">
            Privacy note: batch ledgers are available to authorized staff roles only. CSV export contains actual recorded data; unavailable metrics are not fabricated.
          </p>
        </div>
      )}
    </div>
  );
};

const SummaryTile: React.FC<{
  label: string;
  value: string;
  note: string;
  icon: React.ReactNode;
}> = ({ label, value, note, icon }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-center justify-between gap-2 text-slate-500">
      <span className="text-sm">{label}</span>
      <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600 dark:bg-indigo-950">
        {icon}
      </span>
    </div>

    <p className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
      {value}
    </p>

    <p className="mt-1 text-xs text-slate-500">{note}</p>
  </div>
);
