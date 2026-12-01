export const API_URL =
  import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

export type Result = { transcript: string; answer: string | null };

export type LiveMessage =
  | { type: "segment"; text: string }
  | { type: "level"; value: number }
  | { type: "status"; detail: string }
  | { type: "error"; detail: string }
  | ({ type: "final" } & Result);

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new Error(detail ?? `Request failed: ${response.status}`);
  }
  return response.json();
}

export function transcribeFile(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  return request<Result>("/transcribe", { method: "POST", body: formData });
}

export function askQuestion(transcript: string, question: string) {
  return request<{ answer: string }>("/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript, question }),
  });
}

export type Source = "mic" | "system" | "both";

export function openLive(
  source: Source,
  onMessage: (message: LiveMessage) => void
) {
  const ws = new WebSocket(
    `${API_URL.replace(/^http/, "ws")}/ws/live?source=${source}`
  );
  ws.onmessage = (event) => onMessage(JSON.parse(event.data));
  return ws;
}
