import "dotenv/config";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import {
  getFirestore,
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

/**
 * EduSync AI synthetic bulk seed.
 *
 * Safety:
 * - Never deletes records.
 * - Creates only missing synthetic records.
 * - Updates only records tagged with SEED_TAG.
 * - If a generated email/academic record collides with an untagged record, it skips it.
 * - Requires an explicit SEED_DEFAULT_PASSWORD; no password is hard-coded.
 */

const SEED_TAG = "edusync-bulk-test-v1";
const TOTAL_SEMESTERS = 4;
const STUDENTS_PER_SEMESTER = 20;
const DIVISIONS_PER_SEMESTER = 2;
const TEACHER_COUNT = 6;
const ADMIN_COUNT = 2;
const DEPARTMENT = "Information Technology (Demo)";

const firstNames = [
  "Aarav", "Aditi", "Arjun", "Diya", "Ishaan", "Kavya", "Krish", "Meera",
  "Neel", "Nisha", "Om", "Pari", "Rahul", "Riya", "Rohan", "Saanvi",
  "Samar", "Tanvi", "Ved", "Zara",
];
const lastNames = [
  "Patel", "Shah", "Desai", "Joshi", "Mehta", "Trivedi", "Panchal",
  "Sharma", "Rathod", "Dave", "Parmar", "Bhatt", "Mistry", "Pandya",
  "Soni", "Thakkar", "Chauhan", "Gandhi", "Modi", "Vyas",
];
const teacherNames = [
  "Ananya Shah", "Kunal Mehta", "Priya Desai",
  "Rohan Patel", "Neha Joshi", "Vivek Trivedi",
];
const adminNames = ["EduSync Demo Admin One", "EduSync Demo Admin Two"];
const subjectTemplates = [
  { code: "IT", name: "Information Technology Fundamentals", credits: 4 },
  { code: "DB", name: "Database Management Systems", credits: 4 },
  { code: "NW", name: "Computer Networks", credits: 3 },
  { code: "PR", name: "Programming with Python", credits: 4 },
  { code: "WD", name: "Web Development", credits: 3 },
  { code: "CY", name: "Cyber Security Basics", credits: 3 },
];

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}. See scripts/SEED_README.md.`);
  return value;
}

function makeSeedKey(...parts: Array<string | number>): string {
  return parts.join("_").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
}

function emailFor(role: "admin" | "teacher" | "student", index: number): string {
  const prefix = role === "admin" ? "admin" : role === "teacher" ? "teacher" : "student";
  return `${prefix}.${String(index).padStart(3, "0")}@example.com`;
}

async function findTaggedDoc(
  collection: string,
  seedKey: string,
): Promise<QueryDocumentSnapshot<DocumentData> | null> {
  const snap = await db.collection(collection)
    .where("seedTag", "==", SEED_TAG)
    .where("seedKey", "==", seedKey)
    .limit(1)
    .get();
  return snap.empty ? null : snap.docs[0];
}

async function findOrCreateAcademicDoc(
  collection: string,
  seedKey: string,
  data: Record<string, unknown>,
): Promise<string> {
  const existing = await findTaggedDoc(collection, seedKey);
  if (existing) {
    await existing.ref.set({ ...data, seedTag: SEED_TAG, seedKey }, { merge: true });
    return existing.id;
  }

  const ref = db.collection(collection).doc();
  await ref.create({ ...data, seedTag: SEED_TAG, seedKey });
  return ref.id;
}

async function ensureAuthAndProfile(args: {
  role: "admin" | "teacher" | "student";
  index: number;
  name: string;
  department: string;
  semesterId?: string;
  divisionId?: string;
  divisionName?: string;
}) {
  const email = emailFor(args.role, args.index);
  const auth = getAuth();
  let authUser;

  try {
    authUser = await auth.getUserByEmail(email);
    const claims = authUser.customClaims ?? {};
    if (claims.seedTag !== SEED_TAG) {
      console.warn(`SKIP ${email}: Firebase Auth account already exists and is not marked as this seed's account.`);
      return null;
    }
  } catch (error: any) {
    if (error?.code !== "auth/user-not-found") throw error;
    authUser = await auth.createUser({
      email,
      password: requiredEnv("SEED_DEFAULT_PASSWORD"),
      displayName: args.name,
      emailVerified: false,
      disabled: false,
    });
  }

  const oldClaims = authUser.customClaims ?? {};
  await auth.setCustomUserClaims(authUser.uid, {
    ...oldClaims,
    role: args.role,
    seedTag: SEED_TAG,
  });

  const userRef = db.collection("users").doc(authUser.uid);
  const userSnap = await userRef.get();
  const userData = {
    uid: authUser.uid,
    name: args.name,
    email,
    role: args.role,
    status: "Active",
    department: args.department,
    seedTag: SEED_TAG,
    seedKey: makeSeedKey("user", args.role, args.index),
    createdAt: new Date().toISOString(),
  };

  if (!userSnap.exists || userSnap.data()?.seedTag === SEED_TAG) {
    await userRef.set(userData, { merge: true });
  } else {
    console.warn(`SKIP users/${authUser.uid}: Firestore profile exists and is not seed-tagged.`);
    return null;
  }

  if (args.role === "teacher") {
    const teacherRef = db.collection("teachers").doc(authUser.uid);
    const teacherSnap = await teacherRef.get();
    if (!teacherSnap.exists || teacherSnap.data()?.seedTag === SEED_TAG) {
      await teacherRef.set({
        uid: authUser.uid,
        department: args.department,
        subjectIds: [],
        createdAt: new Date().toISOString(),
        seedTag: SEED_TAG,
        seedKey: makeSeedKey("teacher", args.index),
      }, { merge: true });
    } else {
      console.warn(`SKIP teachers/${authUser.uid}: existing record is not seed-tagged.`);
    }
  }

  if (args.role === "student") {
    const studentRef = db.collection("students").doc(authUser.uid);
    const studentSnap = await studentRef.get();
    const enrollmentNo = `DEMO-S${String(args.semesterId).slice(-1)}-${String(args.index).padStart(3, "0")}`;
    const studentData = {
      id: authUser.uid,
      uid: authUser.uid,
      enrollmentNo,
      name: args.name,
      email,
      divisionId: args.divisionId!,
      divisionName: args.divisionName!,
      semesterId: args.semesterId!,
      department: args.department,
      overallAttendance: 78 + (args.index % 20),
      gpa: Number((6.2 + (args.index % 35) / 10).toFixed(2)),
      riskCategory: args.index % 11 === 0 ? "High" : args.index % 4 === 0 ? "Medium" : "Low",
      status: "Active",
      seedTag: SEED_TAG,
      seedKey: makeSeedKey("student", args.index),
    };

    if (!studentSnap.exists || studentSnap.data()?.seedTag === SEED_TAG) {
      await studentRef.set(studentData, { merge: true });
    } else {
      console.warn(`SKIP students/${authUser.uid}: existing record is not seed-tagged.`);
      return null;
    }

    const enrollmentId = `${authUser.uid}_${args.semesterId}`;
    const enrollmentRef = db.collection("enrollments").doc(enrollmentId);
    const enrollmentSnap = await enrollmentRef.get();
    if (!enrollmentSnap.exists || enrollmentSnap.data()?.seedTag === SEED_TAG) {
      await enrollmentRef.set({
        id: enrollmentId,
        studentId: authUser.uid,
        semesterId: args.semesterId,
        divisionId: args.divisionId!,
        subjectIds: [],
        enrolledAt: new Date().toISOString(),
        seedTag: SEED_TAG,
        seedKey: makeSeedKey("enrollment", args.index),
      }, { merge: true });
    } else {
      console.warn(`SKIP enrollments/${enrollmentId}: existing record is not seed-tagged.`);
    }
  }

  return { uid: authUser.uid, email, role: args.role, name: args.name };
}

const projectId = requiredEnv("FIREBASE_PROJECT_ID");
const clientEmail = requiredEnv("FIREBASE_CLIENT_EMAIL");
const privateKey = requiredEnv("FIREBASE_PRIVATE_KEY").replace(/\\n/g, "\n");
const password = requiredEnv("SEED_DEFAULT_PASSWORD");

if (password.length < 8) {
  throw new Error("SEED_DEFAULT_PASSWORD must be at least 8 characters.");
}

if (getApps().length === 0) {
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}
const db = getFirestore();

async function main() {
  console.log(`Starting ${SEED_TAG}. Existing untagged data will be preserved.`);

  // The password is only validated here; it is never printed.
  void password;

  const semesters: Array<{ id: string; name: string; index: number }> = [];
  const startBase = new Date("2026-07-01T00:00:00.000Z");

  for (let i = 1; i <= TOTAL_SEMESTERS; i++) {
    const start = new Date(startBase);
    start.setUTCMonth(start.getUTCMonth() + (i - 1) * 6);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 6);
    const seedKey = makeSeedKey("semester", i);
    const id = await findOrCreateAcademicDoc("semesters", seedKey, {
      id: "",
      name: `Semester ${i} - Demo ${2026 + Math.floor((i - 1) / 2)}`,
      startDate: Timestamp.fromDate(start),
      endDate: Timestamp.fromDate(end),
      isActive: i === 1,
    });
    // Keep stored id aligned with the Firestore document ID.
    await db.collection("semesters").doc(id).set({ id }, { merge: true });
    semesters.push({ id, name: `Semester ${i} - Demo ${2026 + Math.floor((i - 1) / 2)}`, index: i });
  }

  const admins: Array<{ uid: string; name: string }> = [];
  for (let i = 1; i <= ADMIN_COUNT; i++) {
    const user = await ensureAuthAndProfile({
      role: "admin",
      index: i,
      name: adminNames[i - 1],
      department: "Academic Administration",
    });
    if (user) admins.push({ uid: user.uid, name: user.name });
  }

  const teachers: Array<{ uid: string; name: string; index: number }> = [];
  for (let i = 1; i <= TEACHER_COUNT; i++) {
    const user = await ensureAuthAndProfile({
      role: "teacher",
      index: i,
      name: teacherNames[i - 1],
      department: DEPARTMENT,
    });
    if (user) teachers.push({ uid: user.uid, name: user.name, index: i });
  }

  if (teachers.length === 0) {
    throw new Error("No seed teachers were available. Resolve any email/profile collisions and rerun.");
  }

  const divisions: Array<{ id: string; semesterId: string; name: string; index: number; students: string[] }> = [];
  for (const semester of semesters) {
    for (let d = 0; d < DIVISIONS_PER_SEMESTER; d++) {
      const name = `Division ${d === 0 ? "A" : "B"} - Semester ${semester.index}`;
      const seedKey = makeSeedKey("division", semester.index, d + 1);
      const id = await findOrCreateAcademicDoc("divisions", seedKey, {
        id: "",
        semesterId: semester.id,
        name,
        studentCount: 0,
        subjectIds: [],
      });
      await db.collection("divisions").doc(id).set({ id }, { merge: true });
      divisions.push({ id, semesterId: semester.id, name, index: d, students: [] });
    }
  }

  const subjects: Array<{ id: string; semesterId: string; name: string; code: string; teacherId: string; teacherName: string; index: number }> = [];
  for (const semester of semesters) {
    const semesterDivisions = divisions.filter(d => d.semesterId === semester.id);
    const semSubjects = subjectTemplates.slice(0, 3);
    for (let j = 0; j < semSubjects.length; j++) {
      const template = semSubjects[j];
      const teacher = teachers[(semester.index + j - 1) % teachers.length];
      const seedKey = makeSeedKey("subject", semester.index, j + 1);
      const code = `S${semester.index}-${template.code}`;
      const id = await findOrCreateAcademicDoc("subjects", seedKey, {
        id: "",
        code,
        name: `Sem ${semester.index} ${template.name}`,
        teacherId: teacher.uid,
        teacherName: teacher.name,
        semesterId: semester.id,
        credits: template.credits,
      });
      await db.collection("subjects").doc(id).set({ id }, { merge: true });
      subjects.push({ id, semesterId: semester.id, name: `Sem ${semester.index} ${template.name}`, code, teacherId: teacher.uid, teacherName: teacher.name, index: j });
      for (const division of semesterDivisions) {
        const divisionRef = db.collection("divisions").doc(division.id);
        const snap = await divisionRef.get();
        const existing = Array.isArray(snap.data()?.subjectIds) ? snap.data()!.subjectIds.filter((v: unknown): v is string => typeof v === "string") : [];
        if (!existing.includes(id)) {
          await divisionRef.set({ subjectIds: [...existing, id], seedTag: SEED_TAG }, { merge: true });
        }
        const teacherRef = db.collection("teachers").doc(teacher.uid);
        const tSnap = await teacherRef.get();
        const tSubjects = Array.isArray(tSnap.data()?.subjectIds) ? tSnap.data()!.subjectIds.filter((v: unknown): v is string => typeof v === "string") : [];
        if (!tSubjects.includes(id)) await teacherRef.set({ subjectIds: [...tSubjects, id] }, { merge: true });
      }
    }
  }

  const students: Array<{ uid: string; name: string; email: string; semesterId: string; divisionId: string; divisionName: string; index: number }> = [];
  let globalStudentIndex = 0;
  for (const semester of semesters) {
    const semesterDivisions = divisions.filter(d => d.semesterId === semester.id);
    for (let local = 1; local <= STUDENTS_PER_SEMESTER; local++) {
      globalStudentIndex++;
      const division = semesterDivisions[Math.floor((local - 1) / (STUDENTS_PER_SEMESTER / DIVISIONS_PER_SEMESTER))];
      const first = firstNames[(globalStudentIndex - 1) % firstNames.length];
      const last = lastNames[Math.floor((globalStudentIndex - 1) / firstNames.length) % lastNames.length];
      const name = `${first} ${last}`;
      const user = await ensureAuthAndProfile({
        role: "student",
        index: globalStudentIndex,
        name,
        department: DEPARTMENT,
        semesterId: semester.id,
        divisionId: division.id,
        divisionName: division.name,
      });
      if (user) {
        students.push({ uid: user.uid, name, email: user.email, semesterId: semester.id, divisionId: division.id, divisionName: division.name, index: globalStudentIndex });
        division.students.push(user.uid);
      }
    }
  }

  // Recompute studentCount only for the seed-owned divisions; app code derives this on reads.
  for (const division of divisions) {
    await db.collection("divisions").doc(division.id).set({ studentCount: division.students.length }, { merge: true });
  }

  // Sample timetable: one weekly slot per subject/division combination, on non-overlapping days.
  const timetableDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  let timetableCount = 0;
  for (const division of divisions) {
    const divisionSubjects = subjects.filter(s => s.semesterId === division.semesterId);
    for (let i = 0; i < divisionSubjects.length; i++) {
      const subject = divisionSubjects[i];
      const seedKey = makeSeedKey("timetable", division.id, subject.id);
      const existing = await findTaggedDoc("timetable", seedKey);
      const slotData = {
        semesterId: division.semesterId,
        subjectId: subject.id,
        subjectName: subject.name,
        divisionId: division.id,
        targetDivisionIds: [division.id],
        day: timetableDays[i],
        startTime: ["09:00 AM", "10:00 AM", "11:00 AM"][i],
        endTime: ["10:00 AM", "11:00 AM", "12:00 PM"][i],
        period: i + 1,
        roomNo: `LAB-${(division.index + i) % 4 + 1}`,
        sessionType: i === 1 ? "lab" : "lecture",
        teacherId: subject.teacherId,
        teacherName: subject.teacherName,
        status: "scheduled",
        createdBy: admins[0]?.uid ?? teachers[0].uid,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
        seedTag: SEED_TAG,
        seedKey,
      };
      if (existing) await existing.ref.set(slotData, { merge: true });
      else {
        const ref = db.collection("timetable").doc();
        await ref.create(slotData);
      }
      timetableCount++;
    }
  }

  // Sample assignments, one per subject and semester. No fake submission URLs are created.
  let assignmentCount = 0;
  for (const semester of semesters) {
    const semesterSubjects = subjects.filter(s => s.semesterId === semester.id);
    const semesterDivisions = divisions.filter(d => d.semesterId === semester.id);
    for (const subject of semesterSubjects) {
      const seedKey = makeSeedKey("assignment", semester.index, subject.index + 1);
      const existing = await findTaggedDoc("assignments", seedKey);
      const assignmentData = {
        subjectId: subject.id,
        subjectName: subject.name,
        divisionId: "all",
        targetDivisionIds: semesterDivisions.map(d => d.id),
        semesterId: semester.id,
        title: `Demo Assignment ${subject.code}`,
        description: `Synthetic testing assignment for ${subject.name}. Submit a short explanation with examples.`,
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        maxScore: 100,
        rubric: "Understanding 40%; correctness 30%; examples 20%; clarity 10%.",
        note: "Synthetic seed data for testing only.",
        createdBy: subject.teacherId,
        createdAt: Timestamp.now(),
        seedTag: SEED_TAG,
        seedKey,
      };
      if (existing) await existing.ref.set(assignmentData, { merge: true });
      else {
        const ref = db.collection("assignments").doc();
        await ref.create(assignmentData);
      }
      assignmentCount++;
    }
  }

  // Sample attendance records: one record per subject and division, with realistic present/absent IDs.
  let attendanceCount = 0;
  const attendanceDate = new Date();
  attendanceDate.setUTCDate(attendanceDate.getUTCDate() - 2);
  const dateString = attendanceDate.toISOString().slice(0, 10);
  for (const division of divisions) {
    const divisionSubjects = subjects.filter(s => s.semesterId === division.semesterId);
    for (let i = 0; i < divisionSubjects.length; i++) {
      const subject = divisionSubjects[i];
      const presentStudentIds = division.students.filter((_, idx) => idx % 6 !== 0);
      const absentStudentIds = division.students.filter((_, idx) => idx % 6 === 0);
      const seedKey = makeSeedKey("attendance", division.id, subject.id, dateString);
      const existing = await findTaggedDoc("attendance", seedKey);
      const attendanceData = {
        subjectId: subject.id,
        subjectName: subject.name,
        semesterId: division.semesterId,
        divisionId: division.id,
        targetDivisionIds: [division.id],
        teacherId: subject.teacherId,
        sessionType: i === 1 ? "lab" : "lecture",
        date: Timestamp.fromDate(new Date(`${dateString}T00:00:00.000Z`)),
        period: i + 1,
        timeSlot: `${["09:00 AM", "10:00 AM", "11:00 AM"][i]} - ${["10:00 AM", "11:00 AM", "12:00 PM"][i]}`,
        recordedBy: subject.teacherId,
        presentStudentIds,
        absentStudentIds,
        lateStudentIds: [],
        notes: "Synthetic bulk-test attendance record.",
        updatedAt: Timestamp.now(),
        updatedBy: subject.teacherId,
        seedTag: SEED_TAG,
        seedKey,
      };
      if (existing) await existing.ref.set(attendanceData, { merge: true });
      else {
        const ref = db.collection("attendance").doc();
        await ref.create(attendanceData);
      }
      attendanceCount++;
    }
  }

  console.log("\nSeed complete. No existing untagged documents were intentionally overwritten or deleted.");
  console.log(JSON.stringify({
    seedTag: SEED_TAG,
    requested: {
      semesters: TOTAL_SEMESTERS,
      studentsPerSemester: STUDENTS_PER_SEMESTER,
      totalStudents: TOTAL_SEMESTERS * STUDENTS_PER_SEMESTER,
      divisions: TOTAL_SEMESTERS * DIVISIONS_PER_SEMESTER,
      teachers: TEACHER_COUNT,
      admins: ADMIN_COUNT,
    },
    createdOrUpdatedBySeed: {
      semesters: semesters.length,
      divisions: divisions.length,
      subjects: subjects.length,
      studentProfiles: students.length,
      timetableSlots: timetableCount,
      assignments: assignmentCount,
      attendanceRecords: attendanceCount,
    },
    accounts: [
      "admin.001@example.com",
      "admin.002@example.com",
      "teacher.001@example.com through teacher.006@example.com",
      "student.001@example.com through student.080@example.com",
    ],
    password: "Not printed. Use SEED_DEFAULT_PASSWORD from your local environment.",
  }, null, 2));
}

main().catch((error) => {
  console.error("Bulk seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
