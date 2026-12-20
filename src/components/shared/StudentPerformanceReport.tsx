
import React, { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import { ReportIssueCategory } from "../../types";
import {
  Activity, AlertCircle, ArrowDownRight, ArrowUpRight, BookOpen, CalendarDays,
  CheckCircle2, ChevronDown, ClipboardList, Download, FileText, GraduationCap,
  Printer, RefreshCw, Search, ShieldCheck, Users, X
} from "lucide-react";

const cardClass =
  "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900";
const mutedClass = "text-sm text-slate-500 dark:text-slate-400";

const formatPercent = (value: number) =>
  Number.isFinite(value) ? `${Math.round(value)}%` : "—";

export const StudentPerformanceReport: React.FC<{
  initialStudentId?: string;
  onClose?: () => void;
  isModal?: boolean;
}> = ({ initialStudentId, onClose, isModal = false }) => {
  const {
    students, currentUser, role, filteredMarks: marks, midExamMarks,
    filteredAssignments: assignments, submissions, filteredSubjects: subjects,
    selectedSemesterId, selectedSemester, getStudentReportMetadata,
    getStudentOverallAttendanceSummary,
    submitReportIssue, regenerateStudentReport
  } = useApp();

  const isStudent = role === "student";

  const ownStudent = useMemo(
    () => students.find((s) =>
      s.uid === currentUser?.uid ||
      s.id === currentUser?.uid ||
      s.email?.toLowerCase() === currentUser?.email?.toLowerCase()
    ),
    [students, currentUser]
  );

  const [selectedStudentId, setSelectedStudentId] = useState(
    initialStudentId || ownStudent?.id || students[0]?.id || ""
  );
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [showIssue, setShowIssue] = useState(false);
  const [issueCategory, setIssueCategory] = useState<ReportIssueCategory>(
    "Incorrect Mid Examination Score"
  );
  const [issueDescription, setIssueDescription] = useState("");
  const [issueMessage, setIssueMessage] = useState("");
  const [issueError, setIssueError] = useState("");
  const [submittingIssue, setSubmittingIssue] = useState(false);

  const activeStudent = isStudent
    ? ownStudent
    : (students.find((s) => s.id === selectedStudentId || s.uid === selectedStudentId) || students[0]);

  const visibleStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return students;

    return students.filter((s) =>
      `${s.name} ${s.enrollmentNo} ${s.divisionName}`.toLowerCase().includes(query)
    );
  }, [students, search]);

  const studentMarks = useMemo(() => {
    if (!activeStudent) return [];

    return marks.filter((m) =>
      m.studentId === activeStudent.id || m.studentId === activeStudent.uid
    );
  }, [marks, activeStudent]);

  const studentMidMarks = useMemo(() => {
    if (!activeStudent) return [];

    return midExamMarks.filter((m) =>
      (m.studentId === activeStudent.id || m.studentId === activeStudent.uid) &&
      subjects.some((subject) => subject.id === m.subjectId)
    );
  }, [midExamMarks, activeStudent, subjects]);

  const studentAssignments = useMemo(() => {
    if (!activeStudent) return [];

    return assignments.filter((a) => a.divisionId === activeStudent.divisionId);
  }, [assignments, activeStudent]);

  const studentSubmissions = useMemo(() => {
    if (!activeStudent) return [];

    return submissions.filter((s) =>
      s.studentId === activeStudent.id || s.studentId === activeStudent.uid
    );
  }, [submissions, activeStudent]);

  const evaluatedSubmissions = studentSubmissions.filter(
    (s) => s.status === "evaluated"
  );

  const averageMarks = studentMarks.length
    ? Math.round(
        studentMarks.reduce((sum, item) => sum + Number(item.total || 0), 0) /
        studentMarks.length
      )
    : null;

  const midMax = studentMidMarks.reduce(
    (sum, item) => sum + Number(item.maxScore || 0), 0
  );

  const midScored = studentMidMarks.reduce(
    (sum, item) => sum + Number(item.score || 0), 0
  );

  const midPercent = midMax > 0
    ? Math.round((midScored / midMax) * 100)
    : null;

  // Use the same attendance calculation as Teacher Attendance
  // and Class Performance Overview.
  const attendanceSummary = activeStudent
    ? getStudentOverallAttendanceSummary(
        activeStudent.id,
        selectedSemesterId
      )
    : null;

  const attendancePercent =
    attendanceSummary && attendanceSummary.totalConducted > 0
      ? attendanceSummary.overallPercentage
      : null;

  const completion = studentAssignments.length
    ? Math.round(
        (Math.min(studentSubmissions.length, studentAssignments.length) /
          studentAssignments.length) * 100
      )
    : null;

  const reportMeta = activeStudent
    ? getStudentReportMetadata(activeStudent.id)
    : null;

  const handleRefresh = async () => {
    if (!activeStudent || !selectedSemesterId || refreshing) return;

    setRefreshing(true);

    try {
      await regenerateStudentReport(
        activeStudent.id,
        "Report refreshed from the selected semester's recorded data."
      );
    } catch {
      // The context reports the failure through its notification system.
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmitIssue = async (event: React.FormEvent) => {
    event.preventDefault();
    setIssueError("");
    setIssueMessage("");

    if (!activeStudent) {
      setIssueError("Student record is not available.");
      return;
    }

    if (!issueDescription.trim()) {
      setIssueError("Please describe the information that needs to be reviewed.");
      return;
    }

    setSubmittingIssue(true);

    try {
      const result = await submitReportIssue({
        studentId: activeStudent.id,
        studentName: activeStudent.name,
        studentEnrollmentNo: activeStudent.enrollmentNo,
        divisionId: activeStudent.divisionId,
        reportId: reportMeta?.reportId,
        reportVersion: reportMeta?.version,
        category: issueCategory,
        description: issueDescription.trim()
      });

      if (result.success) {
        setIssueMessage(
          `Issue submitted successfully${result.issueId ? ` (Ticket #${result.issueId.slice(-6)})` : ""}.`
        );
        setIssueDescription("");
        setShowIssue(false);
      } else {
        setIssueError(result.message || "Could not submit the issue.");
      }
    } catch {
      setIssueError("Something went wrong while submitting the issue.");
    } finally {
      setSubmittingIssue(false);
    }
  };

  const handlePrint = () => window.print();

  if (!selectedSemesterId) {
    return (
      <div className={`${cardClass} text-center`}>
        <CalendarDays className="mx-auto mb-3 h-8 w-8 text-indigo-500" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Select a semester
        </h2>
        <p className={`${mutedClass} mt-1`}>
          Choose an academic semester to view its report data.
        </p>
      </div>
    );
  }

  if (!activeStudent) {
    return (
      <div className={`${cardClass} py-12 text-center`}>
        <Users className="mx-auto mb-3 h-9 w-9 text-slate-400" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {isStudent ? "Student record not available" : "Choose a student"}
        </h2>
        <p className={`${mutedClass} mx-auto mt-2 max-w-lg`}>
          {isStudent
            ? "We couldn't match your signed-in account to a student record. No sample identity or estimated grades are shown. Please contact your administrator."
            : "Select a student from the list to open their academic report."}
        </p>

        {!isStudent && students.length > 0 && (
          <select
            value={selectedStudentId}
            onChange={(event) => setSelectedStudentId(event.target.value)}
            className="mt-5 w-full max-w-sm rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select student…</option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.name} · {student.enrollmentNo}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  }

  const kpis = [
    {
      label: "Overall marks average",
      value: averageMarks === null ? "No data" : `${averageMarks}/100`,
      icon: Activity,
      note: `${studentMarks.length} recorded subject result(s)`
    },
    {
      label: "Mid-exam performance",
      value: midPercent === null ? "No data" : formatPercent(midPercent),
      icon: BookOpen,
      note: `${studentMidMarks.length} recorded exam result(s)`
    },
    {
      label: "Attendance",
      value: attendancePercent === null ? "No data" : `${attendancePercent}%`,
      icon: CalendarDays,
      note: `${attendanceSummary?.totalConducted ?? 0} attendance record(s)`
    },
    {
      label: "Assignment completion",
      value: completion === null ? "No data" : formatPercent(completion),
      icon: ClipboardList,
      note: `${studentSubmissions.length} submission(s) recorded`
    }
  ];

  return (
    <div className="space-y-6 text-slate-800 dark:text-slate-100">
      <style>{`
        @media print {
          body { background: white !important; }
          .report-no-print { display: none !important; }
          .report-print-card { break-inside: avoid; box-shadow: none !important; }
          .report-print-root { color: #0f172a !important; }
        }
      `}</style>

      <header className={`${cardClass} report-print-card overflow-hidden`}>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
              <GraduationCap className="h-7 w-7" />
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-300">
                EduSync AI · Academic insights
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                {isStudent ? "My Academic Report" : "Student Performance Report"}
              </h1>
              <p className={`${mutedClass} mt-1`}>
                {selectedSemester?.name || "Selected semester"} · Recorded academic data
              </p>
            </div>
          </div>

          <div className="report-no-print flex flex-wrap gap-2">
            {!isStudent && (
              <label className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search students"
                  className="w-48 rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            )}

            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>

            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Printer className="h-4 w-4" /> Print / Save PDF
            </button>

            {onClose && isModal && (
              <button
                onClick={onClose}
                aria-label="Close report"
                className="rounded-xl border border-slate-200 p-2 dark:border-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {!isStudent && (
          <div className="report-no-print mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">
              Select student
            </label>

            <div className="relative max-w-xl">
              <select
                value={activeStudent.id}
                onChange={(event) => setSelectedStudentId(event.target.value)}
                className="w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 pr-10 text-sm font-semibold outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
              >
                {visibleStudents.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.name} · {student.enrollmentNo} · {student.divisionName}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-slate-400" />
            </div>
          </div>
        )}
      </header>

      {issueMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> {issueMessage}
        </div>
      )}

      <section className={`${cardClass} report-print-card`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold">Student profile</h2>
            <p className={`${mutedClass} mt-1`}>
              Identity details from the current student record.
            </p>
          </div>

          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <ShieldCheck className="h-3.5 w-3.5" /> {activeStudent.status || "Status not recorded"}
          </span>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Full name", activeStudent.name],
            ["Enrollment number", activeStudent.enrollmentNo],
            ["Division", activeStudent.divisionName],
            ["Email", activeStudent.email]
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/70">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-1 break-words text-sm font-semibold">
                {value || "Not recorded"}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, icon: Icon, note }) => (
          <article key={label} className={`${cardClass} report-print-card`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  {label}
                </p>
                <p className="mt-3 text-2xl font-bold tracking-tight">{value}</p>
              </div>
              <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                <Icon className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{note}</p>
          </article>
        ))}
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
        <div className={`${cardClass} report-print-card`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Subject-wise marks</h2>
              <p className={`${mutedClass} mt-1`}>
                Recorded results for the selected semester.
              </p>
            </div>
            <BookOpen className="h-5 w-5 text-indigo-500" />
          </div>

          {studentMarks.length === 0 ? (
            <div className="py-10 text-center">
              <FileText className="mx-auto mb-2 h-7 w-7 text-slate-300" />
              <p className="font-semibold">No subject marks recorded</p>
              <p className={`${mutedClass} mt-1`}>
                Results will appear here when they are available.
              </p>
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              {studentMarks.map((item) => {
                const score = Math.max(0, Math.min(100, Number(item.total || 0)));

                return (
                  <div key={item.id}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold">{item.subjectName}</span>
                      <span className="text-sm font-bold tabular-nums">{item.total}/100</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Internal: {item.internal ?? "—"} · Practical: {item.practical ?? "—"} · Grade: {item.grade || "—"}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className={`${cardClass} report-print-card`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Mid-exam results</h2>
              <p className={`${mutedClass} mt-1`}>
                Only saved examination scores are included.
              </p>
            </div>
            <Activity className="h-5 w-5 text-indigo-500" />
          </div>

          {studentMidMarks.length === 0 ? (
            <div className="py-10 text-center">
              <ClipboardList className="mx-auto mb-2 h-7 w-7 text-slate-300" />
              <p className="font-semibold">No mid-exam results recorded</p>
              <p className={`${mutedClass} mt-1`}>
                No estimated or sample scores are displayed.
              </p>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {studentMidMarks.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold">
                      {item.subjectName || subjects.find((s) => s.id === item.subjectId)?.name || "Subject"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {item.examDate || "Date not recorded"}
                    </p>
                  </div>
                  <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-bold dark:bg-slate-800">
                    {item.score}/{item.maxScore}
                  </span>
                </div>
              ))}

              <div className="flex items-center justify-between pt-4 text-sm">
                <span className="font-semibold text-slate-500">
                  Overall mid-exam average
                </span>
                <span className="font-bold">{formatPercent(midPercent ?? 0)}</span>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className={`${cardClass} report-print-card`}>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Assignments</h2>
              <p className={mutedClass}>
                Submission activity available in the system.
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <p className="text-xs text-slate-500">Assigned</p>
              <p className="mt-1 text-xl font-bold">{studentAssignments.length}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <p className="text-xs text-slate-500">Submitted</p>
              <p className="mt-1 text-xl font-bold">{studentSubmissions.length}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <p className="text-xs text-slate-500">Evaluated</p>
              <p className="mt-1 text-xl font-bold">{evaluatedSubmissions.length}</p>
            </div>
          </div>

          {studentAssignments.length === 0 && (
            <p className={`${mutedClass} mt-4`}>
              No assignments are recorded for this student's division.
            </p>
          )}
        </div>

        <div className={`${cardClass} report-print-card`}>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-amber-50 p-2.5 text-amber-600 dark:bg-amber-950 dark:text-amber-300">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Report actions</h2>
              <p className={mutedClass}>Review and maintain report accuracy.</p>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-start gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold">Data transparency</p>
                <p className="text-xs text-slate-500">
                  Missing values are shown as unavailable instead of being estimated.
                </p>
              </div>
            </div>

            {isStudent ? (
              <button
                onClick={() => {
                  setIssueError("");
                  setIssueMessage("");
                  setShowIssue(true);
                }}
                className="report-no-print inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 px-4 py-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
              >
                <AlertCircle className="h-4 w-4" /> Report incorrect information
              </button>
            ) : (
              <p className="text-xs text-slate-500">
                To correct source records, use the relevant marks, attendance, or student-management section.
              </p>
            )}

            {reportMeta?.lastGeneratedAt && (
              <p className="text-xs text-slate-500">
                Report metadata available · Version {reportMeta.version}
              </p>
            )}
          </div>
        </div>
      </section>

      {!isStudent && (
        <section className={`${cardClass} report-no-print`}>
          <div className="flex items-center gap-3">
            <Users className="h-5 w-5 text-indigo-500" />
            <div>
              <h2 className="font-bold">Student roster</h2>
              <p className={mutedClass}>
                Select another student to inspect their report.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {visibleStudents.slice(0, 9).map((student) => (
              <button
                key={student.id}
                onClick={() => setSelectedStudentId(student.id)}
                className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                  student.id === activeStudent.id
                    ? "border-indigo-300 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/50"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">
                    {student.name}
                  </span>
                  <span className="mt-1 block truncate text-xs text-slate-500">
                    {student.enrollmentNo} · {student.divisionName}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                  {student.id === activeStudent.id ? "Selected" : "View"}
                </span>
              </button>
            ))}
          </div>

          {visibleStudents.length === 0 && (
            <p className={`${mutedClass} mt-4`}>
              No students match that search.
            </p>
          )}
        </section>
      )}

      {showIssue && isStudent && (
        <div className="report-no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-issue-title"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="report-issue-title" className="text-lg font-bold">
                  Report an issue
                </h2>
                <p className={`${mutedClass} mt-1`}>
                  Tell your teacher what needs to be checked.
                </p>
              </div>
              <button
                onClick={() => setShowIssue(false)}
                aria-label="Close"
                className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitIssue} className="mt-5 space-y-4">
              <label className="block text-sm font-semibold">
                Issue category
                <select
                  value={issueCategory}
                  onChange={(event) =>
                    setIssueCategory(event.target.value as ReportIssueCategory)
                  }
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal dark:border-slate-700 dark:bg-slate-950"
                >
                  <option>Incorrect Mid Examination Score</option>
                  <option>Incorrect Attendance</option>
                  <option>Incorrect Assignment/Activity Score</option>
                  <option>Incorrect Student Information</option>
                  <option>Incorrect Performance Calculation</option>
                  <option>Report Generation Error</option>
                  <option>Other</option>
                </select>
              </label>

              <label className="block text-sm font-semibold">
                Description
                <textarea
                  value={issueDescription}
                  onChange={(event) => setIssueDescription(event.target.value)}
                  rows={4}
                  maxLength={1500}
                  placeholder="Describe what appears incorrect…"
                  className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>

              {issueError && (
                <p role="alert" className="text-sm text-rose-600">
                  {issueError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowIssue(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingIssue}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {submittingIssue ? "Submitting…" : "Submit issue"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
