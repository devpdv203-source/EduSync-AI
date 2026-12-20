/** Firestore-backed subjects API. Subject writes are admin-only. */
import { Router, type Request, type Response } from "express";
import type { Query } from "firebase-admin/firestore";
import { getAdminDb } from "../config/firebase";
import { verifyFirebaseToken } from "../middleware/auth";
import { requireRole } from "../middleware/authorize";
import { parsePageParams, paginate } from "../utils/pagination";
import type { Subject } from "../types";

const router = Router();

router.get("/", verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    let query: Query = getAdminDb().collection("subjects");
    if (typeof req.query.semesterId === "string" && req.query.semesterId) query = query.where("semesterId", "==", req.query.semesterId);
    if (typeof req.query.teacherId === "string" && req.query.teacherId) query = query.where("teacherId", "==", req.query.teacherId);
    const page = await paginate<Subject>(query, parsePageParams(req));
    res.json({ success: true, ...page });
  } catch (err: any) {
    console.error("GET /api/subjects error:", err);
    res.status(500).json({ success: false, error: "Failed to list subjects.", message: err?.message });
  }
});

router.get("/:id", verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    const snap = await getAdminDb().collection("subjects").doc(req.params.id).get();
    if (!snap.exists) { res.status(404).json({ success: false, error: "Subject not found." }); return; }
    res.json({ success: true, subject: { id: snap.id, ...(snap.data() as object) } });
  } catch (err: any) {
    console.error("GET /api/subjects/:id error:", err);
    res.status(500).json({ success: false, error: "Failed to load subject.", message: err?.message });
  }
});

router.post("/", verifyFirebaseToken, requireRole("admin"), async (req: Request, res: Response) => {
  try {
    const { code, name, teacherId, teacherName, semesterId } = req.body ?? {};
    const missing = ["code", "name", "teacherId", "semesterId"].filter((f) => req.body?.[f] === undefined || req.body?.[f] === "");
    if (missing.length) { res.status(400).json({ success: false, error: `Missing required field(s): ${missing.join(", ")}.` }); return; }
    const db = getAdminDb();
    const [semesterSnap, teacherUserSnap] = await Promise.all([db.collection("semesters").doc(semesterId).get(), db.collection("users").doc(teacherId).get()]);
    if (!semesterSnap.exists) { res.status(400).json({ success: false, error: "semesterId does not reference an existing semester." }); return; }
    if (!teacherUserSnap.exists || teacherUserSnap.data()?.role !== "teacher") { res.status(400).json({ success: false, error: "teacherId does not reference an existing teacher account." }); return; }
    const docRef = db.collection("subjects").doc();
    const subjectDoc: Subject = { id: docRef.id, code: String(code).trim(), name: String(name).trim(), teacherId, teacherName: teacherName || teacherUserSnap.data()?.name || "", semesterId, credits: 0 };
    await docRef.set(subjectDoc);
    res.status(201).json({ success: true, subject: subjectDoc });
  } catch (err: any) {
    console.error("POST /api/subjects error:", err);
    res.status(500).json({ success: false, error: "Failed to create subject.", message: err?.message });
  }
});

router.patch("/:id", verifyFirebaseToken, requireRole("admin"), async (req: Request, res: Response) => {
  try {
    const db = getAdminDb();
    const subjectRef = db.collection("subjects").doc(req.params.id);
    const snap = await subjectRef.get();
    if (!snap.exists) { res.status(404).json({ success: false, error: "Subject not found." }); return; }
    const allowedFields = ["code", "name", "teacherId", "teacherName", "credits", "semesterId"];
    const updates: Record<string, unknown> = {};
    for (const field of allowedFields) if (field in (req.body ?? {})) updates[field] = req.body[field];
    if (Object.keys(updates).length === 0) { res.status(400).json({ success: false, error: "No updatable fields provided." }); return; }
    if ("semesterId" in updates) {
      if (typeof updates.semesterId !== "string" || !(await db.collection("semesters").doc(updates.semesterId).get()).exists) {
        res.status(400).json({ success: false, error: "semesterId must reference an existing semester." }); return;
      }
    }
    if ("teacherId" in updates) {
      const teacher = await db.collection("users").doc(String(updates.teacherId)).get();
      if (!teacher.exists || teacher.data()?.role !== "teacher") { res.status(400).json({ success: false, error: "teacherId must reference an existing teacher account." }); return; }
      if (!("teacherName" in updates)) updates.teacherName = teacher.data()?.name || "";
    }
    if ("code" in updates) updates.code = String(updates.code).trim();
    if ("name" in updates) updates.name = String(updates.name).trim();
    if ("credits" in updates) {
      const credits = Number(updates.credits);
      if (!Number.isFinite(credits) || credits < 0) { res.status(400).json({ success: false, error: "credits must be a non-negative number." }); return; }
      updates.credits = credits;
    }
    await subjectRef.update(updates);
    const updated = await subjectRef.get();
    res.json({ success: true, subject: { id: updated.id, ...(updated.data() as object) } });
  } catch (err: any) {
    console.error("PATCH /api/subjects/:id error:", err);
    res.status(500).json({ success: false, error: "Failed to update subject.", message: err?.message });
  }
});

export default router;
