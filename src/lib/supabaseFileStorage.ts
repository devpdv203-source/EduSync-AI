import { firebaseAuth } from "../firebase";

export type UploadCategory = "assignment-submission" | "personal" | "study-material" | "assignment-attachment";

export interface UploadedPdf {
  storagePath: string;
  fileName: string;
  fileSize: number;
  contentType: string;
}

async function getIdToken(): Promise<string> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error("Please sign in again before uploading or downloading files.");
  return user.getIdToken();
}

export async function uploadPdf(file: File, category: UploadCategory): Promise<UploadedPdf> {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Please select a PDF file.");
  }
  if (file.size > 10 * 1024 * 1024) throw new Error("PDF must be 10 MB or smaller.");
  const token = await getIdToken();
  const body = new FormData();
  body.append("file", file);
  body.append("category", category);
  const response = await fetch("/api/files/upload", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "PDF upload failed.");
  return data as UploadedPdf;
}

export async function downloadStoredFile(storagePath: string, suggestedName = "download.pdf"): Promise<void> {
  const token = await getIdToken();
  const response = await fetch("/api/files/signed-url", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ storagePath })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.signedUrl) throw new Error(data.error || "Unable to download this file.");
  const link = document.createElement("a");
  link.href = data.signedUrl;
  link.download = suggestedName;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}
