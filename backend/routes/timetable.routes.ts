import { Router, type Request, type Response } from "express";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { getAdminDb } from "../config/firebase";
import { verifyFirebaseToken } from "../middleware/auth";
import { requireRole } from "../middleware/authorize";

const router = Router();
type Day = "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday";
type SessionType = "lecture" | "lab" | "extra";
const days: Day[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

class RouteError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const asText = (v: unknown, fallback = "") => typeof v === "string" ? v.trim() : fallback;
const validTime = (v: unknown) => typeof v === "string" && /^([0]?[1-9]|1[0-2]):[0-5]\d\s(AM|PM)$/i.test(v.trim());
const minutes = (v: string) => {
  const m = v.trim().match(/^(\d{1,2}):(\d{2})\s(AM|PM)$/i);
  if (!m) return -1;
  return (Number(m[1]) % 12 + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m[2]);
};
const serialize = (id: string, data: Record<string, unknown>) => ({
  id, ...data,
  createdAt: data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : data.createdAt,
  updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt.toDate().toISOString() : data.updatedAt,
});

async function studentContext(db: Firestore, uid: string) {
  const direct = await db.collection("students").doc(uid).get();
  if (direct.exists) return direct.data() || {};
  const byUid = await db.collection("students").where("uid", "==", uid).limit(1).get();
  if (!byUid.empty) return byUid.docs[0].data();
  throw new RouteError(404, "Student profile not found.");
}
async function validateSlot(db: Firestore, body: any, uid: string, role: string) {
  const semesterId = asText(body.semesterId);
  const subjectId = asText(body.subjectId);
  const divisionId = asText(body.divisionId);
  const day = asText(body.day) as Day;
  const startTime = asText(body.startTime).toUpperCase();
  const endTime = asText(body.endTime).toUpperCase();
  if (!semesterId || !subjectId || !divisionId) throw new RouteError(400, "Semester, subject and division are required.");
  if (!days.includes(day)) throw new RouteError(400, "Select a valid teaching day.");
  if (!validTime(startTime) || !validTime(endTime) || minutes(endTime) <= minutes(startTime)) {
    throw new RouteError(400, "Use times like 09:00 AM; end time must be after start time.");
  }
  const [semesterSnap, subjectSnap] = await Promise.all([
    db.collection("semesters").doc(semesterId).get(),
    db.collection("subjects").doc(subjectId).get(),
  ]);
  if (!semesterSnap.exists) throw new RouteError(404, "Semester not found.");
  if (!subjectSnap.exists) throw new RouteError(404, "Subject not found.");
  const subject = subjectSnap.data() || {};
  if (subject.semesterId !== semesterId) throw new RouteError(409, "Subject does not belong to the selected semester.");
  if (role === "teacher" && subject.teacherId !== uid) throw new RouteError(403, "You can schedule only subjects assigned to you.");
 const targetDivisionIds: string[] = Array.isArray(body.targetDivisionIds)
 
  ? body.targetDivisionIds.filter(
      (id): id is string => typeof id === "string"
    )
  : [];
  const allDivisionIds = divisionId === "all" ? targetDivisionIds : [divisionId];
  if (!allDivisionIds.length) throw new RouteError(400, "Select at least one target division.");
  const divisionSnaps = await Promise.all(allDivisionIds.map(id => db.collection("divisions").doc(id).get()));
  for (const snap of divisionSnaps) {
    if (!snap.exists || snap.data()?.semesterId !== semesterId) throw new RouteError(409, "Every target division must belong to the selected semester.");
  }
  const sessionType = (["lecture", "lab", "extra"].includes(body.sessionType) ? body.sessionType : "lecture") as SessionType;
  return {
    semesterId, subjectId, subjectName: asText(subject.name, "Subject"),
    divisionId, targetDivisionIds: allDivisionIds, day, startTime, endTime,
    period: Number.isInteger(body.period) && body.period > 0 ? body.period : 1,
    roomNo: asText(body.roomNo, "TBA"),
    sessionType,
    teacherId: role === "admin" ? asText(body.teacherId, asText(subject.teacherId)) : uid,
    teacherName: role === "admin" ? asText(body.teacherName, asText(subject.teacherName, "Teacher")) : asText((await db.collection("users").doc(uid).get()).data()?.name, asText(subject.teacherName, "Teacher")),
    status: body.status === "cancelled" ? "cancelled" : "scheduled",
    updatedAt: Timestamp.now(),
  };
}

router.get("/", verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    const db = getAdminDb();
    const role = req.user!.role;
    let docs = (await db.collection("timetable").get()).docs;
    const semesterId = typeof req.query.semesterId === "string" ? req.query.semesterId : "";
    if (role === "student") {
      const student = await studentContext(db, req.user!.uid);
      docs = docs.filter(d => {
        const s = d.data();
        const sem = asText(s.semesterId);
        const div = asText(student.divisionId);
        return (!semesterId || sem === semesterId) && sem === asText(student.semesterId) &&
          (s.divisionId === "all" || s.divisionId === div || (Array.isArray(s.targetDivisionIds) && s.targetDivisionIds.includes(div)));
      });
    } else if (role === "teacher") {
      // Teachers may view the complete semester grid, but edit/delete permissions
      // are still restricted to their own assigned timetable slots below.
      if (semesterId) docs = docs.filter(d => asText(d.data().semesterId) === semesterId);
    } else if (semesterId) {
      docs = docs.filter(d => asText(d.data().semesterId) === semesterId);
    }
    res.json({ success: true, items: docs.map(d => serialize(d.id, d.data() as Record<string, unknown>)) });
  } catch (e) {
    const status = e instanceof RouteError ? e.status : 500;
    res.status(status).json({ success: false, error: e instanceof Error ? e.message : "Failed to load timetable." });
  }
});

router.post("/", verifyFirebaseToken, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
  try {
    const db = getAdminDb();
    const data = await validateSlot(db, req.body, req.user!.uid, req.user!.role);
    const ref = db.collection("timetable").doc();
    const record = { ...data, createdBy: req.user!.uid, createdAt: Timestamp.now() };
    await ref.set(record);
    res.status(201).json({ success: true, item: serialize(ref.id, record) });
  } catch (e) {
    const status = e instanceof RouteError ? e.status : 500;
    res.status(status).json({ success: false, error: e instanceof Error ? e.message : "Failed to create timetable slot." });
  }
});

router.patch("/:id", verifyFirebaseToken, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
  try {
    const db = getAdminDb();
    const ref = db.collection("timetable").doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) throw new RouteError(404, "Timetable slot not found.");
    if (req.user!.role === "teacher" && snap.data()?.teacherId !== req.user!.uid) throw new RouteError(403, "You can edit only your own teaching slots.");
    const data = await validateSlot(db, req.body, req.user!.uid, req.user!.role);
    await ref.set(data, { merge: true });
    const updated = await ref.get();
    res.json({ success: true, item: serialize(updated.id, updated.data() as Record<string, unknown>) });
  } catch (e) {
    const status = e instanceof RouteError ? e.status : 500;
    res.status(status).json({ success: false, error: e instanceof Error ? e.message : "Failed to update timetable slot." });
  }
});

router.delete("/:id", verifyFirebaseToken, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
  try {
    const db = getAdminDb();
    const ref = db.collection("timetable").doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) throw new RouteError(404, "Timetable slot not found.");
    if (req.user!.role === "teacher" && snap.data()?.teacherId !== req.user!.uid) throw new RouteError(403, "You can delete only your own teaching slots.");
    await ref.delete();
    res.json({ success: true, message: "Timetable slot deleted." });
  } catch (e) {
    const status = e instanceof RouteError ? e.status : 500;
    res.status(status).json({ success: false, error: e instanceof Error ? e.message : "Failed to delete timetable slot." });
  }
});

export default router;
