/**
 * EduSync AI — targeted cleanup for the synthetic CSV roster only.
 *
 * Default mode is DRY RUN. It only reports matches.
 * To actually delete, set CONFIRM_DELETE_TEST_STUDENTS=true in .env.
 *
 * Matches only:
 *   email: student.NNN@example.com (001–080)
 *   OR enrollmentNo starting with TEST-IT-S
 *
 * It does NOT delete teachers, admins, semesters, divisions, subjects, or other
 * unrelated records. Review the dry-run output before enabling deletion.
 */
import "dotenv/config";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!projectId) throw new Error("Missing FIREBASE_PROJECT_ID.");
if (!clientEmail || !privateKey) {
  throw new Error("Missing FIREBASE_CLIENT_EMAIL or FIREBASE_PRIVATE_KEY in .env.");
}

if (!getApps().length) {
  initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  });
}

const auth = getAuth();
const db = getFirestore();
const DELETE_ENABLED = process.env.CONFIRM_DELETE_TEST_STUDENTS === "true";

const isTestEmail = (value: unknown): value is string =>
  typeof value === "string" && /^student\.(00[1-9]|0[1-7]\d|080)@example\.com$/i.test(value);

const isTestEnrollment = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith("TEST-IT-S");

async function listAllAuthUsers() {
  const users = [];
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function main() {
  const [studentsSnap, usersSnap, authUsers] = await Promise.all([
    db.collection("students").get(),
    db.collection("users").get(),
    listAllAuthUsers(),
  ]);

  const candidateUids = new Set<string>();
  for (const doc of studentsSnap.docs) {
    const d = doc.data();
    if (isTestEmail(d.email) || isTestEnrollment(d.enrollmentNo)) {
      candidateUids.add(doc.id);
      if (typeof d.uid === "string") candidateUids.add(d.uid);
    }
  }
  for (const doc of usersSnap.docs) {
    const d = doc.data();
    if (isTestEmail(d.email)) {
      candidateUids.add(doc.id);
      if (typeof d.uid === "string") candidateUids.add(d.uid);
    }
  }
  for (const user of authUsers) {
    if (isTestEmail(user.email)) candidateUids.add(user.uid);
  }

  const targets = [...candidateUids];
  console.log(`Project: ${projectId}`);
  console.log(`Matched unique UIDs: ${targets.length}`);
  console.log("Matched test accounts:");
  for (const uid of targets) {
    const student = studentsSnap.docs.find(d => d.id === uid || d.data().uid === uid)?.data();
    const profile = usersSnap.docs.find(d => d.id === uid || d.data().uid === uid)?.data();
    const authUser = authUsers.find(u => u.uid === uid);
    console.log(`- uid=${uid} email=${student?.email ?? profile?.email ?? authUser?.email ?? "(not found)"} enrollmentNo=${student?.enrollmentNo ?? "(not found)"}`);
  }

  if (!DELETE_ENABLED) {
    console.log("\nDRY RUN ONLY — nothing was deleted.");
    console.log("Review the list. If every row is the intended synthetic CSV test data, set CONFIRM_DELETE_TEST_STUDENTS=true in .env and rerun.");
    return;
  }

  const targetSet = new Set(targets);
  // Delete only enrollments whose studentId matches a targeted UID, or whose
  // document ID starts with that UID + "_", matching the app's enrollment ID scheme.
  const enrollmentSnap = await db.collection("enrollments").get();
  const enrollmentTargets = enrollmentSnap.docs.filter(doc => {
    const d = doc.data();
    return (typeof d.studentId === "string" && targetSet.has(d.studentId)) ||
      targets.some(uid => doc.id.startsWith(`${uid}_`));
  });

  // Delete linked Firestore docs in chunks under the batch limit.
  const docsToDelete = [
    ...targets.map(uid => db.collection("students").doc(uid)),
    ...targets.map(uid => db.collection("users").doc(uid)),
    ...enrollmentTargets.map(doc => doc.ref),
  ];
  for (let i = 0; i < docsToDelete.length; i += 400) {
    const batch = db.batch();
    for (const ref of docsToDelete.slice(i, i + 400)) batch.delete(ref);
    await batch.commit();
  }

  // Auth accounts are removed only when their email matches the known synthetic pattern.
  const authTargets = authUsers.filter(user => isTestEmail(user.email));
  const authResults = await Promise.allSettled(authTargets.map(user => auth.deleteUser(user.uid)));
  const authDeleted = authResults.filter(r => r.status === "fulfilled").length;

  console.log(`Deleted linked Firestore documents for ${targets.length} matched UIDs.`);
  console.log(`Deleted ${authDeleted}/${authTargets.length} matching Firebase Auth test accounts.`);
  console.log("Other users, teachers, admins, semesters, divisions, and subjects were not targeted.");
}

main().catch(err => {
  console.error("Cleanup failed:", err);
  process.exitCode = 1;
});
