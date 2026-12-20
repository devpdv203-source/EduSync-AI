import { Router, type Request, type Response } from "express";
import multer from "multer";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { verifyFirebaseToken } from "../middleware/auth";
import { getAdminDb } from "../config/firebase";

dotenv.config();
const router = Router();
const BUCKET = "edusync-files";
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, callback) => {
    if (file.mimetype !== "application/pdf") return callback(new Error("Only PDF files are allowed."));
    callback(null, true);
  },
});

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase environment variables are missing.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function safeFileName(name: string) {
  return name.replace(/\\/g, "/").split("/").pop()!.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "document.pdf";
}

type FileCategory = "assignment-submission" | "personal" | "study-material" | "assignment-attachment";

router.post("/upload", verifyFirebaseToken, upload.single("file"), async (req: Request, res: Response) => {
  try {
    if (!req.user) return void res.status(401).json({ error: "Authentication required." });
    const file = req.file;
    if (!file) return void res.status(400).json({ error: "Choose a PDF file to upload." });
    if (file.buffer.subarray(0, 5).toString("ascii") !== "%PDF-") return void res.status(400).json({ error: "The selected file is not a valid PDF." });
    const category = req.body.category as FileCategory;
    const allowed: FileCategory[] = ["assignment-submission", "personal", "study-material", "assignment-attachment"];
    if (!allowed.includes(category)) return void res.status(400).json({ error: "Invalid file category." });
    const role = req.user.role;
    const studentCategory = category === "assignment-submission" || category === "personal";
    const teacherCategory = category === "study-material" || category === "assignment-attachment";
    if ((studentCategory && role !== "student") || (teacherCategory && role !== "teacher" && role !== "admin")) {
      return void res.status(403).json({ error: "Your account is not allowed to upload this file category." });
    }
    const fileName = safeFileName(file.originalname);
    const storagePath = `${category}/${req.user.uid}/${Date.now()}-${fileName}`;
    const { error } = await getSupabase().storage.from(BUCKET).upload(storagePath, file.buffer, { contentType: "application/pdf", upsert: false });
    if (error) {
      console.error("Supabase upload failed:", error.message);
      return void res.status(502).json({ error: "File upload failed. Please try again." });
    }
    return void res.status(201).json({ message: "PDF uploaded successfully.", bucket: BUCKET, storagePath, fileName, fileSize: file.size, contentType: "application/pdf" });
  } catch (error) {
    console.error("File upload error:", error);
    return void res.status(500).json({ error: "Unable to upload the file." });
  }
});

async function studentCanAccessAssignmentAttachment(storagePath: string, uid: string): Promise<boolean> {
  const db = getAdminDb();
  const studentQuery = await db.collection("students").where("uid", "==", uid).limit(1).get();
  const studentSnap = studentQuery.empty ? await db.collection("students").doc(uid).get() : studentQuery.docs[0];
  if (!studentSnap.exists) return false;
  const student = studentSnap.data() as { semesterId?: string; divisionId?: string };
  const assignments = await db.collection("assignments").where("attachmentUrl", "==", storagePath).get();
  return assignments.docs.some(doc => {
    const a = doc.data() as Record<string, unknown>;
    const targets = Array.isArray(a.targetDivisionIds) ? a.targetDivisionIds.filter((v): v is string => typeof v === "string") : [];
    const visible = a.divisionId === "all" || a.divisionId === student.divisionId || targets.includes(student.divisionId || "");
    return visible && a.semesterId === student.semesterId;
  });
}

router.post("/signed-url", verifyFirebaseToken, async (req: Request, res: Response) => {
  try {
    if (!req.user) return void res.status(401).json({ error: "Authentication required." });
    const storagePath = req.body?.storagePath;
    if (typeof storagePath !== "string" || storagePath.includes("..")) return void res.status(400).json({ error: "A valid storagePath is required." });
    const role = req.user.role;
    const ownPrefixes = role === "student"
      ? [`personal/${req.user.uid}/`, `assignment-submission/${req.user.uid}/`]
      : role === "teacher" || role === "admin"
        ? [`study-material/${req.user.uid}/`, `assignment-attachment/${req.user.uid}/`]
        : [];
    let allowed = ownPrefixes.some(prefix => storagePath.startsWith(prefix));
    if (!allowed && role === "student" && storagePath.startsWith("assignment-attachment/")) {
      allowed = await studentCanAccessAssignmentAttachment(storagePath, req.user.uid);
    }
    if (!allowed) return void res.status(403).json({ error: "You are not authorized to download this file." });
    const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(storagePath, 60);
    if (error || !data?.signedUrl) return void res.status(404).json({ error: "File not found or unavailable." });
    return void res.json({ signedUrl: data.signedUrl, expiresInSeconds: 60 });
  } catch (error) {
    console.error("Signed URL error:", error);
    return void res.status(500).json({ error: "Unable to create download link." });
  }
});

router.use((error: unknown, _req: Request, res: Response, _next: (err?: unknown) => void) => {
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") return void res.status(413).json({ error: "PDF must be 10 MB or smaller." });
  if (error instanceof Error && error.message === "Only PDF files are allowed.") return void res.status(400).json({ error: error.message });
  console.error("Files route error:", error);
  return void res.status(500).json({ error: "File request failed." });
});

export default router;
