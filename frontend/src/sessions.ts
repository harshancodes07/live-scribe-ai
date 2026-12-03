export type QA = { question: string; answer: string };

export type Session = {
  id: string;
  title: string;
  createdAt: number;
  transcript: string;
  answer: string | null;
  qa: QA[];
};

const KEY = "livescribe.sessions";

export function loadSessions(): Session[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function saveSessions(sessions: Session[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(sessions));
  } catch {
    // storage full or blocked; history just won't persist
  }
}

export function newSession(
  title: string,
  transcript: string,
  answer: string | null
): Session {
  return {
    id: crypto.randomUUID(),
    title,
    createdAt: Date.now(),
    transcript,
    answer,
    qa: [],
  };
}
