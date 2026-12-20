import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import authRoutes from "./backend/routes/auth.routes";
import usersRoutes from "./backend/routes/users.routes";
import studentsRoutes from "./backend/routes/students.routes";
import teachersRoutes from "./backend/routes/teachers.routes";
import semestersRoutes from "./backend/routes/semesters.routes";
import divisionsRoutes from "./backend/routes/divisions.routes";
import subjectsRoutes from "./backend/routes/subjects.routes";
import enrollmentsRoutes from "./backend/routes/enrollments.routes";
import attendanceRoutes from "./backend/routes/attendance.routes";
import marksRoutes from "./backend/routes/marks.routes";
import midExamMarksRoutes from "./backend/routes/midExamMarks.routes";
import assignmentsRoutes from "./backend/routes/assignments.routes";
import aiAssignmentGradingRoutes from "./backend/routes/aiAssignmentGrading.routes";
import teacherAdvisorRoutes from "./backend/routes/teacherAdvisor.routes";
import { isFirebaseAdminConfigured, getFirebaseAdminError } from "./backend/config/firebase";
import reportsRoutes from "./backend/routes/reports.routes";
import filesRoutes from "./backend/routes/files.routes";
import studyMaterialsRoutes from "./backend/routes/studyMaterials.routes";
import timetableRoutes from "./backend/routes/timetable.routes";
import studentPromotionRoutes from "./backend/routes/studentPromotion.routes";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "36mb" }));


// Firebase Admin SDK check at boot — logs a clear warning instead of a cryptic failure
// the first time a protected route is hit. Does not crash the server: Gemini routes and
// the rest of the existing app must keep working even if Firebase isn't configured yet.
if (isFirebaseAdminConfigured()) {
  console.log("Firebase Admin SDK initialized (Auth + Firestore ready).");
} else {
  console.warn(`Firebase Admin SDK not configured: ${getFirebaseAdminError()}`);
  console.warn("Routes under /api/auth will return 500 until Firebase env vars are set.");
}

// Firebase-authenticated session + RBAC verification routes (Phase 3).
app.use("/api/auth", authRoutes);

// Phase 4: Firestore foundation for users/students/teachers/semesters/divisions/subjects/
// enrollments. All real Firestore reads/writes, verified-token auth, no mockData.ts usage.
app.use("/api/users", usersRoutes);
app.use("/api/students", studentsRoutes);
app.use("/api/teachers", teachersRoutes);
app.use("/api/semesters", semestersRoutes);
app.use("/api/divisions", divisionsRoutes);
app.use("/api/subjects", subjectsRoutes);
app.use("/api/enrollments", enrollmentsRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/marks", marksRoutes);
app.use("/api/mid-exam-marks", midExamMarksRoutes);
app.use("/api/assignments", assignmentsRoutes);
app.use("/api/ai-assignment-grading", aiAssignmentGradingRoutes);
app.use("/api/teacher-advisor", teacherAdvisorRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/files", filesRoutes);
app.use("/api/study-materials", studyMaterialsRoutes);
app.use("/api/timetable", timetableRoutes);
app.use("/api/student-promotion", studentPromotionRoutes);


// Initialize Gemini API client lazily
let aiClient: GoogleGenAI | null = null;
function getGenAIClient(): GoogleGenAI | null {
  if (!aiClient && process.env.GEMINI_API_KEY) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// Health Check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "EduSync AI Backend", timestamp: new Date().toISOString() });
});

// AI Prediction & Risk Analysis API Endpoint
app.post("/api/ai/predict", async (req, res) => {
  try {
    const { studentName, attendancePct, subjects, internalMarks } = req.body;

    const ai = getGenAIClient();
    if (!ai) {
      // Fallback deterministic ML calculation if API key is not configured
      const avgInternal = Object.values(internalMarks as Record<string, number>).reduce((a, b) => a + b, 0) / (Object.keys(internalMarks).length || 1);
      const projectedAttendance = Math.min(100, Math.round(attendancePct * 1.02));
      const predictedMarks = Math.min(100, Math.round(avgInternal * 4 + (attendancePct > 80 ? 5 : -5)));
      const riskCategory = attendancePct < 75 || avgInternal < 12 ? "High" : avgInternal < 15 ? "Medium" : "Low";

      return res.json({
        success: true,
        source: "local-ml-engine",
        predictions: {
          projectedAttendance,
          predictedFinalMarks: predictedMarks,
          riskCategory,
          weakSubjects: Object.entries(internalMarks as Record<string, number>)
            .filter(([_, score]) => score < 14)
            .map(([subj]) => subj),
          studyRecommendations: [
            "Focus on weak subjects with score below 14/20.",
            "Maintain at least 75% attendance to qualify for term-end examinations.",
            "Complete pending practice assignments to boost internal scores."
          ]
        }
      });
    }

    const prompt = `You are EduSync AI, an academic performance prediction assistant. Analyze the following student record:
Student Name: ${studentName || "Student"}
Current Attendance: ${attendancePct}%
Subjects: ${JSON.stringify(subjects)}
Internal Marks (out of 20): ${JSON.stringify(internalMarks)}

Respond with a JSON object ONLY in the following format:
{
  "projectedAttendance": number (0-100),
  "predictedFinalMarks": number (0-100 percentage overall),
  "riskCategory": "Low" | "Medium" | "High",
  "weakSubjects": [string],
  "studyRecommendations": [string (3 actionable tips)]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json"
      }
    });

    const resultText = response.text || "{}";
    const parsed = JSON.parse(resultText);

    return res.json({
      success: true,
      source: "gemini-3.6-flash",
      predictions: parsed
    });
  } catch (err: any) {
    console.error("AI Prediction Error:", err);
    res.status(500).json({
      success: false,
      error: "Failed to generate prediction",
      message: err?.message || String(err)
    });
  }
});

// AI Class Interventions & Analytics Endpoint
app.post("/api/ai/teacher-insights", async (req, res) => {
  try {
    const { className, totalStudents, atRiskCount, weakSubjects } = req.body;
    const ai = getGenAIClient();

    if (!ai) {
      return res.json({
        success: true,
        source: "local-ml-engine",
        insights: [
          `Conduct remedial sessions for ${weakSubjects.join(", ") || "underperforming subjects"}.`,
          `Schedule 1-on-1 academic counseling with the ${atRiskCount} at-risk students.`,
          "Distribute revision notes and unit study packages before upcoming term-end exams."
        ]
      });
    }

    const prompt = `You are EduSync AI Teacher Advisor. Class: ${className}, Total Students: ${totalStudents}, At Risk Count: ${atRiskCount}, Weak Subjects: ${JSON.stringify(weakSubjects)}. Provide 3 concise, highly actionable teaching strategy recommendations for the teacher in JSON format: {"insights": [string]}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json"
      }
    });

    const parsed = JSON.parse(response.text || '{"insights": []}');
    return res.json({ success: true, insights: parsed.insights });
  } catch (err) {
    res.json({
      success: true,
      insights: [
        "Schedule additional tutorial classes for high-risk students.",
        "Review attendance patterns for lectures with frequent absenteeism.",
        "Provide supplementary online study materials via Firebase storage."
      ]
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`EduSync AI Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
