const fs = require("fs");
const path = require("path");

const root = process.cwd();
function read(rel) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) throw new Error(`Required file not found: ${rel}. Run this script from the EduSync-AI project root.`);
  return fs.readFileSync(p, "utf8");
}
function backupAndWrite(rel, content) {
  const p = path.join(root, rel);
  const backup = `${p}.before-academic-in-place.bak`;
  if (!fs.existsSync(backup)) fs.copyFileSync(p, backup);
  fs.writeFileSync(p, content, "utf8");
  console.log(`Updated ${rel} (backup: ${path.basename(backup)})`);
}
function replaceOnce(source, from, to, label) {
  const count = source.split(from).length - 1;
  if (count !== 1) throw new Error(`${label}: expected exactly one match, found ${count}. No automatic edit was applied to this file.`);
  return source.replace(from, to);
}

let sidebar = read("src/components/layout/Sidebar.tsx");
sidebar = sidebar.replace(/\s*\{ id: "academic_management", label: "Academic Management", icon: BookOpen, badge: "ADMIN" \},?\r?\n/g, "\n");
backupAndWrite("src/components/layout/Sidebar.tsx", sidebar);

let app = read("src/App.tsx");
if (!app.includes('import { AcademicManagementView } from "./components/admin/AcademicManagementView";')) {
  app = replaceOnce(app,
    'import { UserManagementView } from "./components/admin/UserManagementView";',
    'import { UserManagementView } from "./components/admin/UserManagementView";\nimport { AcademicManagementView } from "./components/admin/AcademicManagementView";',
    "App.tsx AcademicManagementView import");
}
if (!app.includes('import { StudentPromotionPanel } from "./components/admin/StudentPromotionPanel";')) {
  app = replaceOnce(app,
    'import { UserManagementView } from "./components/admin/UserManagementView";',
    'import { UserManagementView } from "./components/admin/UserManagementView";\nimport { StudentPromotionPanel } from "./components/admin/StudentPromotionPanel";',
    "App.tsx StudentPromotionPanel import");
}

// Remove the old dedicated sidebar page route if a previous installation added it.
app = app.replace(/\r?\n\s*case "academic_management":\s*\r?\n\s*return <AcademicManagementView \/>;\s*/g, "\n");

// Replace the existing dashboard rendering, keeping the current teacher dashboard intact.
const dashboardOld = `      case "dashboard":
        return role === "student" ? (
          <StudentDashboard onNavigateTab={setActiveTab} />
        ) : (
          <TeacherDashboard onNavigateTab={setActiveTab} />
        );`;
const dashboardNew = `      case "dashboard":
        return role === "student" ? (
          <StudentDashboard onNavigateTab={setActiveTab} />
        ) : role === "admin" ? (
          <div className="space-y-6">
            <TeacherDashboard onNavigateTab={setActiveTab} />
            <AcademicManagementView />
          </div>
        ) : (
          <TeacherDashboard onNavigateTab={setActiveTab} />
        );`;
if (app.includes(dashboardOld)) {
  app = replaceOnce(app, dashboardOld, dashboardNew, "App.tsx dashboard route");
} else if (!app.includes('<AcademicManagementView />')) {
  throw new Error("Could not find the expected dashboard route and no AcademicManagementView is rendered. No App.tsx changes were written.");
}

// Add promotion controls inside the existing Class & Students page.
const studentsOld = '      case "semester_students":\n        return <SemesterStudentManager />;';
const studentsNew = '      case "semester_students":\n        return <><SemesterStudentManager /><StudentPromotionPanel /></>;';
if (app.includes(studentsOld)) {
  app = replaceOnce(app, studentsOld, studentsNew, "App.tsx Class & Students route");
} else if (!app.includes("<StudentPromotionPanel />")) {
  throw new Error("Could not find the expected Class & Students route. No App.tsx changes were written.");
}
backupAndWrite("src/App.tsx", app);

let server = read("server.ts");
if (!server.includes('import studentPromotionRoutes from "./backend/routes/studentPromotion.routes";')) {
  server = replaceOnce(server,
    'import timetableRoutes from "./backend/routes/timetable.routes";',
    'import timetableRoutes from "./backend/routes/timetable.routes";\nimport studentPromotionRoutes from "./backend/routes/studentPromotion.routes";',
    "server.ts route import");
}
if (!server.includes('app.use("/api/student-promotion", studentPromotionRoutes);')) {
  server = replaceOnce(server,
    'app.use("/api/timetable", timetableRoutes);',
    'app.use("/api/timetable", timetableRoutes);\napp.use("/api/student-promotion", studentPromotionRoutes);',
    "server.ts route mount");
}
backupAndWrite("server.ts", server);

console.log("\nIntegration applied. Now run: npm run lint && npm run build");
console.log("This script does not run promotions or change Firestore data.");
