import { Router, type Request, type Response } from "express";
import { getAdminDb } from "../config/firebase";
import { verifyFirebaseToken } from "../middleware/auth";
import { requireRole } from "../middleware/authorize";

const router = Router();

function semesterNumber(name: unknown): number | null {
  if (typeof name !== "string") return null;
  const match = name.match(/semester\s*(1|2|3|4|5|6|I|II|III|IV|V|VI)\b/i) || name.match(/\b(1|2|3|4|5|6)\s*(st|nd|rd|th)?\s*semester\b/i);
  if (!match) return null;
  const token = match[1].toUpperCase();
  const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
  return roman[token] ?? (Number(token) || null);
}

/**
 * POST /api/student-promotion
 * Body: { sourceSemesterId, destinationSemesterId }
 * Promotes all students in the source semester, matching each student's division
 * by name in the destination semester. No division is selected by the admin.
 */
router.post("/", verifyFirebaseToken, requireRole("admin"), async (req: Request, res: Response) => {
  try {
    const { sourceSemesterId, destinationSemesterId } = req.body ?? {};
    if (!sourceSemesterId || !destinationSemesterId) {
      res.status(400).json({ success: false, error: "sourceSemesterId and destinationSemesterId are required." });
      return;
    }
    if (sourceSemesterId === destinationSemesterId) {
      res.status(400).json({ success: false, error: "Source and destination semesters must be different." });
      return;
    }

    const db = getAdminDb();
    const [sourceSnap, destinationSnap, sourceDivisionsSnap, destinationDivisionsSnap] = await Promise.all([
      db.collection("semesters").doc(sourceSemesterId).get(),
      db.collection("semesters").doc(destinationSemesterId).get(),
      db.collection("divisions").where("semesterId", "==", sourceSemesterId).get(),
      db.collection("divisions").where("semesterId", "==", destinationSemesterId).get(),
    ]);
    if (!sourceSnap.exists || !destinationSnap.exists) {
      res.status(400).json({ success: false, error: "Source or destination semester does not exist." });
      return;
    }
    const sourceNumber = semesterNumber(sourceSnap.data()?.name);
    const destinationNumber = semesterNumber(destinationSnap.data()?.name);
    if (sourceNumber === null || destinationNumber === null) {
      res.status(400).json({ success: false, error: "Semester names must identify Semester 1 through Semester 6." });
      return;
    }
    if (sourceNumber === 6) {
      res.status(400).json({ success: false, error: "Semester 6 is the final semester and cannot be promoted further." });
      return;
    }
    if (destinationNumber !== sourceNumber + 1) {
      res.status(400).json({ success: false, error: `Promotion must be sequential: Semester ${sourceNumber} can only move to Semester ${sourceNumber + 1}.` });
      return;
    }

    const sourceDivisionNames = new Map<string, string>();
    for (const doc of sourceDivisionsSnap.docs) {
      const name = doc.data().name;
      if (typeof name === "string") sourceDivisionNames.set(doc.id, name.trim().toLowerCase());
    }
    const destinationByName = new Map<string, { id: string; data: FirebaseFirestore.DocumentData }>();
    for (const doc of destinationDivisionsSnap.docs) {
      const name = doc.data().name;
      if (typeof name === "string") destinationByName.set(name.trim().toLowerCase(), { id: doc.id, data: doc.data() });
    }
    if (sourceDivisionNames.size === 0 || destinationByName.size === 0) {
      res.status(400).json({ success: false, error: "Source and destination semesters must both have divisions configured." });
      return;
    }

    const studentSnap = await db.collection("students").where("semesterId", "==", sourceSemesterId).get();
    let promoted = 0;
    let skipped = 0;
    const failures: Array<{ studentId: string; error: string }> = [];

    for (const studentDoc of studentSnap.docs) {
      const studentId = studentDoc.id;
      const initial = studentDoc.data();
      const sourceDivisionName = sourceDivisionNames.get(String(initial.divisionId ?? "")) ||
        (typeof initial.divisionName === "string" ? initial.divisionName.trim().toLowerCase() : "");
      const targetDivision = sourceDivisionName ? destinationByName.get(sourceDivisionName) : undefined;
      if (!targetDivision) { skipped++; continue; }

      const destinationEnrollmentRef = db.collection("enrollments").doc(`${studentId}_${destinationSemesterId}`);
      const studentRef = db.collection("students").doc(studentId);
      try {
        const didPromote = await db.runTransaction(async (tx) => {
          const [freshStudent, existingDestinationEnrollment] = await Promise.all([
            tx.get(studentRef), tx.get(destinationEnrollmentRef),
          ]);
          if (!freshStudent.exists) return false;
          const current = freshStudent.data() ?? {};
          if (current.semesterId !== sourceSemesterId || existingDestinationEnrollment.exists) return false;
          const freshSourceName = sourceDivisionNames.get(String(current.divisionId ?? "")) ||
            (typeof current.divisionName === "string" ? current.divisionName.trim().toLowerCase() : "");
          const freshTarget = freshSourceName ? destinationByName.get(freshSourceName) : undefined;
          if (!freshTarget) return false;
          const enrollment = {
            id: destinationEnrollmentRef.id, studentId, semesterId: destinationSemesterId,
            divisionId: freshTarget.id,
            subjectIds: Array.isArray(freshTarget.data.subjectIds) ? freshTarget.data.subjectIds : [],
            enrolledAt: new Date().toISOString(), promotedFromSemesterId: sourceSemesterId,
            promotedBy: req.user!.uid,
          };
          tx.create(destinationEnrollmentRef, enrollment);
          tx.update(studentRef, {
            semesterId: destinationSemesterId, divisionId: freshTarget.id,
            divisionName: typeof freshTarget.data.name === "string" ? freshTarget.data.name : "",
            updatedAt: new Date().toISOString(),
          });
          return true;
        });
        if (didPromote) promoted++; else skipped++;
      } catch (error: any) {
        failures.push({ studentId, error: error?.message || "Unknown error" });
      }
    }

    res.json({ success: true, sourceSemesterId, destinationSemesterId, totalEligible: studentSnap.size, promoted, skipped, failed: failures.length, failures });
  } catch (err: any) {
    console.error("POST /api/student-promotion error:", err);
    res.status(500).json({ success: false, error: "Student promotion failed.", message: err?.message });
  }
});

export default router;
