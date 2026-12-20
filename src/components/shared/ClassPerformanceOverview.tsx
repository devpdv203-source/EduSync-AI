
import React, { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import {
  Users,
  GraduationCap,
  CalendarCheck,
  ClipboardList,
  Search
} from "lucide-react";

export const ClassPerformanceOverview: React.FC = () => {
  const {
    students,
    semesters,
    divisions,
    selectedSemesterId,
    marks,
    midExamMarks,
    attendance,
    assignments,
    submissions,
    getStudentOverallAttendanceSummary
  } = useApp();

  const [semesterId, setSemesterId] = useState(
    selectedSemesterId || semesters[0]?.id || ""
  );

  const [divisionId, setDivisionId] = useState("all");
  const [query, setQuery] = useState("");

  const semesterDivisions = useMemo(
    () => divisions.filter(d => d.semesterId === semesterId),
    [divisions, semesterId]
  );

  const roster = useMemo(() => {
    let list = students.filter(
      s => !s.semesterId || s.semesterId === semesterId
    );

    if (divisionId !== "all") {
      list = list.filter(s => s.divisionId === divisionId);
    }

    if (query.trim()) {
      const q = query.toLowerCase();

      list = list.filter(s =>
        `${s.name} ${s.enrollmentNo} ${s.email}`
          .toLowerCase()
          .includes(q)
      );
    }

    return list;
  }, [students, semesterId, divisionId, query]);

  const ids = useMemo(
    () => new Set(roster.flatMap(s => [s.id, s.uid, s.enrollmentNo])),
    [roster]
  );

  const markRows = marks.filter(
    m => ids.has(m.studentId) &&
      (!m.semesterId || m.semesterId === semesterId)
  );

  const midRows = midExamMarks.filter(
    m => ids.has(m.studentId) &&
      (!m.semesterId || m.semesterId === semesterId)
  );

  // Common attendance calculation for every student.
  const studentAttendance = roster.map(student => ({
    student,
    summary: getStudentOverallAttendanceSummary(
      student.id,
      semesterId
    )
  }));

  // Class attendance uses the same late-attendance weighting
  // as the individual student attendance summary.
  const totalConducted = studentAttendance.reduce(
    (total, item) => total + item.summary.totalConducted,
    0
  );

  const totalWeightedPresent = studentAttendance.reduce(
    (total, item) =>
      total +
      item.summary.totalPresent +
      item.summary.totalLate * 0.5,
    0
  );

  const attendancePct = totalConducted > 0
    ? Math.round((totalWeightedPresent / totalConducted) * 1000) / 10
    : null;

  const sessions = attendance.filter(
    a =>
      (!a.semesterId || a.semesterId === semesterId) &&
      (
        divisionId === "all" ||
        a.divisionId === divisionId ||
        (a.targetDivisionIds || []).includes(divisionId)
      )
  );

  const assignmentRows = assignments.filter(
    a =>
      (!a.semesterId || a.semesterId === semesterId) &&
      (
        divisionId === "all" ||
        a.divisionId === "all" ||
        a.divisionId === divisionId ||
        (a.targetDivisionIds || []).includes(divisionId)
      )
  );

  const assignmentIds = new Set(
    assignmentRows.map(a => a.id)
  );

  const submissionRows = submissions.filter(
    s => ids.has(s.studentId) &&
      assignmentIds.has(s.assignmentId)
  );

  const avgMarks = markRows.length
    ? Math.round(
        markRows.reduce(
          (n, m) => n + Number(m.total || 0),
          0
        ) / markRows.length * 10
      ) / 10
    : null;

  const avgMid = midRows.length
    ? Math.round(
        midRows.reduce(
          (n, m) =>
            n +
            Number(m.score || 0) /
            Math.max(1, Number(m.maxScore || 30)) * 100,
          0
        ) / midRows.length
      )
    : null;

  const completion =
    roster.length && assignmentRows.length
      ? Math.min(
          100,
          Math.round(
            submissionRows.length /
            (roster.length * assignmentRows.length) * 100
          )
        )
      : null;

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-indigo-600">
              <GraduationCap className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-widest">
                EduSync AI · Academic Insights
              </span>
            </div>

            <h2 className="mt-2 text-2xl font-bold">
              Class Performance Overview
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Summary from recorded academic data. Missing records are shown as "No data".
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={semesterId}
              onChange={e => {
                setSemesterId(e.target.value);
                setDivisionId("all");
              }}
              className="rounded-xl border px-3 py-2 text-sm"
            >
              {semesters.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={divisionId}
              onChange={e => setDivisionId(e.target.value)}
              className="rounded-xl border px-3 py-2 text-sm"
            >
              <option value="all">All divisions</option>

              {semesterDivisions.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric
            icon={<Users />}
            label="Students"
            value={String(roster.length)}
            hint="Selected class roster"
          />

          <Metric
            icon={<GraduationCap />}
            label="Average marks"
            value={avgMarks === null ? "No data" : `${avgMarks}%`}
            hint={`${markRows.length} recorded subject results`}
          />

          <Metric
            icon={<CalendarCheck />}
            label="Attendance"
            value={
              attendancePct === null
                ? "No data"
                : `${attendancePct}%`
            }
            hint={`${sessions.length} attendance sessions`}
          />

          <Metric
            icon={<ClipboardList />}
            label="Assignment completion"
            value={
              completion === null
                ? "No data"
                : `${completion}%`
            }
            hint={`${submissionRows.length} recorded submissions`}
          />
        </div>

        <div className="mt-4 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
          <p className="text-sm font-semibold">
            Mid-exam average
          </p>

          <p className="mt-1 text-xl font-bold">
            {avgMid === null ? "No data" : `${avgMid}%`}
          </p>

          <p className="text-xs text-slate-500">
            {midRows.length} recorded exam results
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold">
              Student-wise details
            </h3>

            <p className="text-sm text-slate-500">
              Students in the selected semester and division.
            </p>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />

            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search student"
              className="rounded-xl border py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs uppercase text-slate-500">
                <th className="py-3 pr-4">Student</th>
                <th className="py-3 pr-4">Enrollment</th>
                <th className="py-3 pr-4">Division</th>
                <th className="py-3 pr-4">Attendance</th>
                <th className="py-3 pr-4">GPA</th>
                <th className="py-3">Status</th>
              </tr>
            </thead>

            <tbody>
              {studentAttendance.map(({ student, summary }) => (
                <tr
                  key={student.id}
                  className="border-b border-slate-100"
                >
                  <td className="py-3 pr-4 font-medium">
                    {student.name}
                  </td>

                  <td className="py-3 pr-4">
                    {student.enrollmentNo || "—"}
                  </td>

                  <td className="py-3 pr-4">
                    {student.divisionName || "—"}
                  </td>

                  <td className="py-3 pr-4">
                    {summary.totalConducted > 0
                      ? `${summary.overallPercentage}%`
                      : "No data"}
                  </td>

                  <td className="py-3 pr-4">
                    {Number.isFinite(student.gpa)
                      ? student.gpa.toFixed(2)
                      : "No data"}
                  </td>

                  <td className="py-3">
                    {student.status || "—"}
                  </td>
                </tr>
              ))}

              {!roster.length && (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-slate-500"
                  >
                    No students found for this selection.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const Metric: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  hint: string;
}> = ({ icon, label, value, hint }) => (
  <div className="rounded-2xl border border-slate-100 p-4">
    <div className="flex items-center justify-between text-slate-500">
      <span className="text-sm">{label}</span>

      <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
        {icon}
      </span>
    </div>

    <p className="mt-3 text-2xl font-bold">
      {value}
    </p>

    <p className="mt-1 text-xs text-slate-500">
      {hint}
    </p>
  </div>
);
