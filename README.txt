EduSync AI — Teacher Academic Performance Advisor
================================================

This package adds a teacher-facing advisor that analyses actual Firestore records for a selected semester/division and displays evidence-backed actions, subject comparisons, and students who may need support. It refreshes every 5 minutes and includes an Analyse Now button.

FILES
- backend/routes/teacherAdvisor.routes.ts
- src/components/teacher/TeacherAcademicAdvisor.tsx

1) Copy both files to the matching paths in your existing project. Do not replace your whole server.ts or TeacherDashboard.tsx.

2) Register the backend route in the root server.ts (the same file you shared):
   Add with the other imports:
     import teacherAdvisorRoutes from "./backend/routes/teacherAdvisor.routes";
   Add with the other app.use route registrations:
     app.use("/api/teacher-advisor", teacherAdvisorRoutes);

3) Add the component to the teacher dashboard:
   In src/components/teacher/TeacherDashboard.tsx, add this import:
     import { TeacherAcademicAdvisor } from "./TeacherAcademicAdvisor";
   Then render <TeacherAcademicAdvisor /> inside the main dashboard JSX, ideally immediately after the top banner and before the semester context/metrics. Do not place it outside the component's returned JSX.

4) Backend uses existing Firebase token verification, role checks, Firestore Admin SDK, teacher subject ownership, and teacher-authorised divisions. The endpoint reads these collections:
   students, subjects, attendance, marks, assignments, submissions.
   It expects documents to have the same fields used by the existing EduSync routes (semesterId, divisionId, subjectId, studentId, presentStudentIds, absentStudentIds, assignmentId, status, etc.).

5) For Gemini-written summaries/recommendations, set GEMINI_API_KEY in the backend environment. Without the key, evidence-based rule recommendations still work; AI summary is omitted. The route sends aggregate/de-identified statistics to Gemini, not student names.

6) Restart backend and run checks:
   npm run lint
   npm run build
   Use the scripts defined in your package.json. Test with real teacher and admin accounts. Verify a teacher only sees subjects/divisions they are authorised to access.

Important implementation notes
- This package has not been compiled or tested against your live Firebase project in this environment.
- Recommendations are decision support, not automatic student diagnoses. Teachers should review context before taking action.
- Data coverage matters: if your submissions documents do not include semesterId, this query may not find them. If you see zero submissions despite saved submissions, check backend/routes/assignments.routes.ts and adjust the advisor's submissions query to the actual stored schema.
- The five-minute refresh reloads the latest saved data; it does not itself create new attendance/marks/assignment records.
