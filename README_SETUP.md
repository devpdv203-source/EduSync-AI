# EduSync AI — Supabase PDF replacement files

## Replace/add
1. Replace `src/components/teacher/StudyMaterialUpload.tsx`.
2. Replace `src/components/student/StudentMaterialsView.tsx`.
3. Add `backend/routes/studyMaterials.routes.ts`.
4. In `server.ts`, add `import studyMaterialsRoutes from "./backend/routes/studyMaterials.routes";` with the other imports and `app.use("/api/study-materials", studyMaterialsRoutes);` next to the other API mounts.
5. Install packages:
   `npm install @supabase/supabase-js multer`
   `npm install -D @types/multer`

## Backend .env only
`SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co`
`SUPABASE_SECRET_KEY=YOUR_SERVER_SECRET_KEY`
`SUPABASE_BUCKET=edusync-files`

Use your existing secret key only on the backend. Never put it in a VITE_ variable or commit `.env`; rotate it if it was exposed. The bucket should remain Private. The server creates 90-second signed download URLs; see https://supabase.com/docs/reference/javascript/file-buckets-createsignedurl.

## Assignment text
The GitHub version of `src/components/teacher/AssignmentManager.tsx` already has the `Assignment Text / Requirements` textarea and sends `description`. If your local version lacks it, restore that section and keep `description: description.trim()` in both create/update payloads. Backend currently requires `description`.

## Test
Restart `npm run dev`; upload a PDF as a teacher; log in as a student in the correct semester/division and download. Old demo URLs are not real uploaded files, so re-upload those materials. Student visibility depends on `divisions.subjectIds` containing the subject.
