# EduSync AI — AI-assisted assignment grading integration

This bundle is prepared against the current `devpdv203-source/EduSync-AI` repository structure. It adds an authenticated backend route and a teacher UI component without replacing existing manual grading or student submission code.

## Files
- `backend/routes/aiAssignmentGrading.routes.ts`
- `src/components/teacher/AssignmentGradingAI.tsx`
- `INTEGRATION.md`

## Required backend environment variables
Set these in the backend hosting provider's secret/environment settings (never in Vite `VITE_*` variables):
-  GCP_API_KEY=YOUR_GCP_API_KEY
- `https://lyghexpghkkrstqhfnih.supabase.co` (project URL, e.g. `https://YOUR_PROJECT.supabase.co`)
-  SUPABASE_SECRET_KEY=YOUR_SUPABASE_SECRET_KEY

PDF objects must be stored in the same Supabase project as `SUPABASE_URL`, and submissions must keep the Supabase Storage object URL in the existing `submissions.fileUrl` field. The backend validates URL origin/path, fetches the PDF with the server-only service role key, limits size to 15 MB, checks the PDF signature, and sends the PDF plus rubric to Gemini.

## Integration steps

1. Copy `backend/routes/aiAssignmentGrading.routes.ts` into the matching repository folder.
2. In `server.ts`, add:
   ```ts
   import aiAssignmentGradingRoutes from "./backend/routes/aiAssignmentGrading.routes";
   ```
   and mount it next to the existing assignments route:
   ```ts
   app.use("/api/ai-assignment-grading", aiAssignmentGradingRoutes);
   ```
3. Copy `src/components/teacher/AssignmentGradingAI.tsx` into the matching repository folder.
4. In `src/components/teacher/AssignmentManager.tsx`, add:
   ```tsx
   import { AssignmentGradingAI } from "./AssignmentGradingAI";
   ```
   Then, inside the selected-assignment detail card, add this below the existing `Student Submissions` section:
   ```tsx
   <AssignmentGradingAI assignment={selectedAssignment} submissions={currentSubmissions} />
   ```
   This component is teacher-side only and relies on the existing Firebase-token-aware `apiGet`/`apiPost` helper.
5. Configure the three backend environment variables above and redeploy/restart the backend.
6. Run `npm run lint` and `npm run build`, then test with a real teacher account and a PDF submission in the configured Supabase bucket.

## New endpoints
- `GET /api/ai-assignment-grading/:assignmentId/answer-key` — teacher/admin only
- `PUT /api/ai-assignment-grading/:assignmentId/answer-key` — teacher/admin only
- `POST /api/ai-assignment-grading/submissions/:submissionId/ai-grade` — creates/replaces a draft, does **not** save a final grade
- `GET /api/ai-assignment-grading/submissions/:submissionId/ai-grade` — teacher/admin only
- `POST /api/ai-assignment-grading/submissions/:submissionId/approve-ai-grade` — teacher/admin only; transaction checks draft is still pending

## Data protection and behaviour
- Answer keys are stored in a separate Firestore collection `assignmentAnswerKeys`, never embedded in normal `assignments` documents returned to students.
- Drafts are stored separately in `aiGradingDrafts`.
- Final `submissions.grade`, `feedback`, `status: "evaluated"`, `evaluatedAt`, and `evaluatedBy` are written only when the teacher approves the draft.
- Existing manual grading endpoint remains unchanged.
- Teacher can edit the final total and overall feedback before approval. Question-level suggestions are displayed for review.
- The AI is an assistive suggestion, not a substitute for teacher judgment.

## Important checks before production
- Confirm your Supabase bucket's Storage policies do not permit public access if submissions should be private. The service role key bypasses RLS and must stay server-side.
- If your existing submission stores a signed URL that has expired, update the existing upload flow to store a stable Supabase object URL/path, or add a server-side object-path field. Do not paste service-role keys into the browser.
- This bundle cannot be built or run against your deployed secrets from this environment. Run the lint/build commands above in your project and fix any repo-specific TypeScript differences before merging.
