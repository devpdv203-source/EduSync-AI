/**
 * EduSync AI — remove ONLY Firestore documents tagged by the demo seed.
 * Default is DRY RUN. Set CONFIRM_DELETE_SEED_TAGGED=true to apply deletion.
 */
import "dotenv/config";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type DocumentReference, type CollectionReference } from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
const TARGET_TAG = "edusync-bulk-test-v1";
const APPLY = process.env.CONFIRM_DELETE_SEED_TAGGED === "true";

if (!projectId) throw new Error("Missing FIREBASE_PROJECT_ID in .env.");
if (!clientEmail || !privateKey) throw new Error("Missing FIREBASE_CLIENT_EMAIL or FIREBASE_PRIVATE_KEY in .env.");
if (!getApps().length) initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });

const db = getFirestore();
const auth = getAuth();
type TaggedDoc = { ref: DocumentReference; data: Record<string, any> };

async function scanCollection(collection: CollectionReference): Promise<TaggedDoc[]> {
  const found: TaggedDoc[] = [];
  const snap = await collection.get();
  for (const doc of snap.docs) {
    const data = doc.data() as Record<string, any>;
    if (data.seedTag === TARGET_TAG) found.push({ ref: doc.ref, data });
    for (const sub of await doc.ref.listCollections()) found.push(...await scanCollection(sub));
  }
  return found;
}
async function listAuthUsers() {
  const all = [];
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    all.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return all;
}
async function main() {
  console.log(`Project: ${projectId}`);
  console.log(`Target seedTag: ${TARGET_TAG}`);
  const taggedDocs: TaggedDoc[] = [];
  for (const col of await db.listCollections()) taggedDocs.push(...await scanCollection(col));

  const profileUids = new Set<string>();
  const profileEmails = new Set<string>();
  for (const item of taggedDocs) {
    const top = item.ref.path.split("/")[0];
    if (top === "users" || top === "students") {
      profileUids.add(item.ref.id);
      if (typeof item.data.uid === "string") profileUids.add(item.data.uid);
      if (typeof item.data.email === "string") profileEmails.add(item.data.email.toLowerCase());
    }
  }
  console.log(`Tagged Firestore documents found: ${taggedDocs.length}`);
  const counts = new Map<string, number>();
  for (const item of taggedDocs) {
    const name = item.ref.path.split("/")[0];
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, count] of counts) console.log(`  ${name}: ${count}`);

  const authUsers = await listAuthUsers();
  const authTargets = authUsers.filter(u => profileUids.has(u.uid) ||
    (typeof u.email === "string" && profileEmails.has(u.email.toLowerCase())));
  console.log(`Firebase Auth accounts associated with tagged profiles: ${authTargets.length}`);
  for (const u of authTargets) console.log(`  ${u.email ?? "(no email)"} | uid=${u.uid}`);

  if (!APPLY) {
    console.log("\nDRY RUN ONLY — nothing was deleted.");
    console.log("Review project, counts, and account list. If correct, set CONFIRM_DELETE_SEED_TAGGED=true in .env and rerun.");
    return;
  }
  for (let i = 0; i < taggedDocs.length; i += 400) {
    const batch = db.batch();
    for (const item of taggedDocs.slice(i, i + 400)) batch.delete(item.ref);
    await batch.commit();
  }
  let deleted = 0;
  for (const u of authTargets) {
    try { await auth.deleteUser(u.uid); deleted++; }
    catch (err: any) { if (err?.code !== "auth/user-not-found") throw err; }
  }
  console.log(`Deleted ${taggedDocs.length} tagged Firestore documents.`);
  console.log(`Deleted ${deleted} associated Firebase Auth accounts.`);
  console.log("Untagged Firestore documents were not deleted.");
}
main().catch(err => { console.error("Seed cleanup failed:", err); process.exitCode = 1; });
