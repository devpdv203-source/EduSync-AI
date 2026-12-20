# EduSync AI bulk testing seed

This seed script was prepared against the repository schema in `devpdv203-source/EduSync-AI`:
- Firebase Admin configuration: `backend/config/firebase.ts`
- Role/profile model: `src/types.ts`
- Auth/user provisioning conventions: `backend/routes/users.routes.ts`
- Academic collections: `backend/routes/semesters.routes.ts`, `divisions.routes.ts`, `subjects.routes.ts`
- Teacher records: `backend/routes/teachers.routes.ts`
- Attendance and assignment fields: `backend/routes/attendance.routes.ts`, `assignments.routes.ts`
- Timetable shape based on the provided `timetable.routes.ts` source.

## What it seeds

- 4 semesters
- 20 students per semester (80 total)
- 2 divisions per semester (8 total)
- 6 teachers
- 2 admins
- 12 subjects (3 per semester)
- 24 timetable slots (one per subject/division)
- 12 assignments (one per subject)
- 24 attendance records (one per subject/division)

All people and records are synthetic. The seed creates Firebase Authentication users and the matching Firestore profiles.

## Safety and repeat runs

- It never deletes documents.
- It adds `seedTag: "edusync-bulk-test-v1"` and a stable `seedKey` to generated Firestore documents.
- On rerun, seed-tagged documents are reused and updated.
- Existing untagged Auth accounts with the same synthetic email are skipped rather than adopted.
- Existing untagged Firestore profile documents are not overwritten.
- It does not create submissions because the app requires real submission file URLs; it deliberately avoids fake/broken PDF links.
- The script does not print the password.

**Important:** This is a production-data-writing script. Prefer a separate Firebase project or emulator. Run only after verifying `.env` points to the intended test project.

## Requirements

Node.js and the repository's existing dependencies (`firebase-admin`, `dotenv`, `tsx`).

## Configure environment variables

Use the same Firebase Admin credentials already expected by `backend/config/firebase.ts`:

```env
FIREBASE_PROJECT_ID=your-test-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-test-project-id.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_PRIVATE_KEY_CONTENT\n-----END PRIVATE KEY-----\n"
SEED_DEFAULT_PASSWORD=choose-your-own-strong-test-password
```

Do not paste credentials or passwords into chat or commit them to Git. Keep `.env` out of version control. The private key must be the private key for the intended test Firebase project. No password is embedded in this script.

`SEED_DEFAULT_PASSWORD` is used for newly created demo accounts only. Existing seed-owned Auth accounts keep their current password; the script does not reset it. If a synthetic email already belongs to a non-seed account, it is skipped.

## Install and run

From the repository root:

1. Copy `scripts/seed-bulk-test-data.ts` into your repo's `scripts/` directory.
2. Confirm `.env` is configured for your **test** Firebase project.
3. Run:

```bash
npx tsx scripts/seed-bulk-test-data.ts
```

The script prints a summary. It may take a little while because it creates Auth users individually.

## Demo account email list

All accounts share the password you set in `SEED_DEFAULT_PASSWORD` when first created.

- Admins: `admin.001@example.com`, `admin.002@example.com`
- Teachers: `teacher.001@example.com` through `teacher.006@example.com`
- Students: `student.001@example.com` through `student.080@example.com`

Firebase may require a password reset or email verification policy depending on your project settings. Email verification is not set to true by this script.

## After seeding

- Sign in using a demo account and the password you configured.
- If your frontend restricts access based on role custom claims, sign out and sign in again after seeding so Firebase issues a fresh ID token.
- Confirm the active semester in the admin UI if the app expects a specific active semester. The seed marks Semester 1 active only if it creates/updates its own tagged semester record; it does not deactivate unrelated existing semesters.
- The script was prepared from repository source inspection but was not executed against your Firebase project. Review the schema and run `npm run lint`/`npm run build` in your repo after copying it.
