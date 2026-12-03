import { useEffect, useRef, useState } from "react";
import "./App.css";
import { askQuestion, openLive, transcribeFile, type Source } from "./api";
import {
  Icon,
  Orb,
  RichText,
  Waveform,
  type AssistantState,
} from "./components";
import {
  loadSessions,
  newSession,
  saveSessions,
  type Session,
} from "./sessions";

const SOURCES: { value: Source; label: string; hint: string }[] = [
  { value: "mic", label: "Mic", hint: "Your voice, through the Mac's microphone." },
  {
    value: "system",
    label: "System",
    hint: "What your Mac plays, through BlackHole. Set sound output to the Multi-Output Device.",
  },
  {
    value: "both",
    label: "Both",
    hint: "Your voice plus system audio, for online meetings.",
  },
];

const QUICK_ACTIONS = [
  { label: "Summarize", prompt: "Summarize this conversation in 3 to 4 sentences." },
  { label: "Key points", prompt: "List the key points as short bullet points." },
  { label: "Explain simply", prompt: "Explain the main topic simply, as if to a beginner." },
  {
    label: "Next steps",
    prompt: "List any action items, decisions or next steps mentioned. If there are none, say so.",
  },
];

const LEVEL_BARS = 32;
const POS_KEY = "livescribe.position";
const OPEN_KEY = "livescribe.open";

type Position = { right: number; bottom: number };

function loadPosition(): Position {
  try {
    return JSON.parse(localStorage.getItem(POS_KEY) ?? "") as Position;
  } catch {
    return { right: 28, bottom: 28 };
  }
}

function App() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const [view, setView] = useState<"main" | "history">("main");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [sessions, setSessions] = useState<Session[]>(loadSessions);
  const [activeId, setActiveId] = useState<string | null>(
    () => sessions[0]?.id ?? null
  );
  const active = sessions.find((s) => s.id === activeId) ?? null;
  const [showTranscript, setShowTranscript] = useState(false);

  // live recording
  const wsRef = useRef<WebSocket | null>(null);
  const [source, setSource] = useState<Source>("mic");
  const [recording, setRecording] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [levels, setLevels] = useState<number[]>(() => Array(LEVEL_BARS).fill(0));
  const [elapsed, setElapsed] = useState(0);

  // Q&A
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const state: AssistantState = error
    ? "error"
    : recording
      ? "listening"
      : status
        ? "processing"
        : pending
          ? "responding"
          : "idle";
  const busy = recording || Boolean(status) || Boolean(pending);

  const mmss = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const statusLabel = {
    idle: active ? "Ready for questions" : "Ready",
    listening: `Listening · ${mmss}`,
    processing: status,
    responding: "Thinking…",
    error: "Something went wrong",
  }[state];

  useEffect(() => saveSessions(sessions), [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, String(open));
    } catch {
      // per-viewer convenience only
    }
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const start = Date.now();
    const timer = setInterval(
      () => setElapsed(Math.floor((Date.now() - start) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
  }, [liveText, pending, active?.qa.length]);

  useEffect(() => () => wsRef.current?.close(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- dragging -------------------------------------------------------

  const [pos, setPos] = useState<Position>(loadPosition);
  const drag = useRef<{ x: number; y: number; start: Position; moved: boolean } | null>(null);

  function onPointerDown(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
    drag.current = { x: e.clientX, y: e.clientY, start: pos, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    setPos({
      right: clamp(d.start.right - dx, 8, window.innerWidth - 72),
      bottom: clamp(d.start.bottom - dy, 8, window.innerHeight - 72),
    });
  }

  function onPointerUp() {
    const moved = drag.current?.moved;
    drag.current = null;
    if (moved) {
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(pos));
      } catch {
        // per-viewer convenience only
      }
    }
    return moved;
  }

  // ---- actions --------------------------------------------------------

  function addSession(session: Session) {
    setSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
    setShowTranscript(false);
    setView("main");
  }

  async function handleFile(file: File) {
    setError("");
    setView("main");
    setStatus("Transcribing your file…");
    try {
      const data = await transcribeFile(file);
      addSession(newSession(file.name, data.transcript, data.answer));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setStatus("");
    }
  }

  function startLive() {
    setError("");
    setView("main");
    setLiveText("");
    setElapsed(0);
    setLevels(Array(LEVEL_BARS).fill(0));

    const ws = openLive(source, (message) => {
      switch (message.type) {
        case "level":
          setLevels((prev) => [...prev.slice(1), message.value]);
          break;
        case "segment":
          setLiveText((prev) => (prev ? `${prev} ${message.text}` : message.text));
          break;
        case "status":
          setStatus(message.detail);
          break;
        case "error":
          setError(message.detail);
          break;
        case "final":
          addSession(
            newSession(
              `${SOURCES.find((s) => s.value === source)?.label} · ${new Date().toLocaleString()}`,
              message.transcript,
              message.answer
            )
          );
          setLiveText("");
          break;
      }
    });
    ws.onopen = () => setRecording(true);
    ws.onclose = () => {
      setRecording(false);
      setStatus("");
      wsRef.current = null;
    };
    ws.onerror = () =>
      setError("Can't reach the LiveScribe backend. Is it running?");
    wsRef.current = ws;
  }

  function stopLive() {
    wsRef.current?.send("stop");
    setRecording(false);
    setStatus("Finishing up…");
  }

  async function ask(label: string, prompt = label) {
    if (!active || busy) return;
    setError("");
    setPending(label);
    try {
      const { answer } = await askQuestion(active.transcript, prompt);
      const id = active.id;
      setSessions((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, qa: [...s.qa, { question: label, answer }] } : s
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setPending(null);
    }
  }

  function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion("");
    ask(q);
  }

  function newChat() {
    setActiveId(null);
    setView("main");
    setError("");
  }

  function deleteSession(id: string) {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (id === activeId) setActiveId(null);
  }

  // ---- render ---------------------------------------------------------

  const canAsk = Boolean(active) && !busy;

  return (
    <div className="stage">
      <p className="stage-hint">
        LiveScribe floats over this page. Drag the orb anywhere.
      </p>

      <div
        className="widget"
        style={{ right: pos.right, bottom: pos.bottom }}
      >
        {open && (
          <section className="panel" aria-label="LiveScribe assistant">
            <div className="panel-glow" aria-hidden="true" />

            <header
              className="panel-header"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
            >
              <Orb state={state} size={26} level={levels[LEVEL_BARS - 1]} />
              <div className="brand">
                <strong>LiveScribe</strong>
                <span className={`status status-${state}`} aria-live="polite">
                  {statusLabel}
                </span>
              </div>
              <div className="header-actions" data-nodrag>
                {view === "history" ? (
                  <button className="icon-btn" onClick={() => setView("main")} aria-label="Back">
                    <Icon name="back" />
                  </button>
                ) : (
                  <>
                    {active && (
                      <button className="icon-btn" onClick={newChat} disabled={busy} aria-label="New session" title="New session">
                        <Icon name="compose" size={16} />
                      </button>
                    )}
                    <button className="icon-btn" onClick={() => setView("history")} disabled={busy} aria-label="History" title="History">
                      <Icon name="history" size={17} />
                    </button>
                  </>
                )}
                <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Minimize" title="Minimize (Esc)">
                  <Icon name="minus" />
                </button>
              </div>
            </header>

            <div className="panel-body" ref={bodyRef}>
              {view === "history" ? (
                <History
                  sessions={sessions}
                  activeId={activeId}
                  onOpen={(id) => {
                    setActiveId(id);
                    setShowTranscript(false);
                    setView("main");
                  }}
                  onDelete={deleteSession}
                />
              ) : recording ? (
                <div className="listening">
                  <Waveform levels={levels} />
                  <p className="listening-meta">
                    {SOURCES.find((s) => s.value === source)?.label} · {mmss}
                  </p>
                  <p className={liveText ? "live-text" : "live-text placeholder"}>
                    {liveText || "Listening… text appears every few seconds."}
                  </p>
                </div>
              ) : active ? (
                <div className="thread">
                  <article className="card transcript">
                    <div className="card-head">
                      <span className="eyebrow">Transcript</span>
                      <span className="card-title">{active.title}</span>
                    </div>
                    <p className={showTranscript ? "" : "clamped"}>{active.transcript}</p>
                    {active.transcript.length > 180 && (
                      <button className="text-btn" onClick={() => setShowTranscript((v) => !v)}>
                        {showTranscript ? "Show less" : "Show full transcript"}
                      </button>
                    )}
                  </article>

                  {active.answer && (
                    <div className="msg ai">
                      <span className="msg-label"><Icon name="sparkle" size={13} /> Explanation</span>
                      <RichText text={active.answer} />
                    </div>
                  )}

                  {active.qa.map((item, i) => (
                    <div key={i}>
                      <div className="msg user">{item.question}</div>
                      <div className="msg ai">
                        <RichText text={item.answer} />
                      </div>
                    </div>
                  ))}

                  {pending && (
                    <>
                      <div className="msg user">{pending}</div>
                      <div className="msg ai typing" aria-label="Thinking">
                        <span /><span /><span />
                      </div>
                    </>
                  )}

                  {status && <p className="processing">{status}</p>}
                </div>
              ) : (
                <div className="welcome">
                  <span className="eyebrow">Your live companion</span>
                  <h1>
                    How can I help you <em>today?</em>
                  </h1>
                  <p>
                    Listen to a meeting or lecture, or drop in a recording. Then
                    ask anything about it.
                  </p>

                  {status ? (
                    <p className="processing">{status}</p>
                  ) : (
                    <>
                      <div className="sources" role="radiogroup" aria-label="Audio source">
                        {SOURCES.map((s) => (
                          <button
                            key={s.value}
                            role="radio"
                            aria-checked={source === s.value}
                            className={source === s.value ? "active" : ""}
                            onClick={() => setSource(s.value)}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                      <p className="source-hint">
                        {SOURCES.find((s) => s.value === source)?.hint}
                      </p>

                      <div className="start-actions">
                        <button className="start-card" onClick={startLive}>
                          <Icon name="mic" />
                          <span>Start listening</span>
                        </button>
                        <button className="start-card" onClick={() => fileRef.current?.click()}>
                          <Icon name="file" />
                          <span>Transcribe a file</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {error && (
                <div className="error" role="alert">
                  <span>{error}</span>
                  <button className="icon-btn" onClick={() => setError("")} aria-label="Dismiss">
                    <Icon name="x" size={14} />
                  </button>
                </div>
              )}
            </div>

            {view === "main" && active && !recording && (
              <div className="chips">
                {QUICK_ACTIONS.map((a) => (
                  <button key={a.label} className="chip" disabled={!canAsk} onClick={() => ask(a.label, a.prompt)}>
                    {a.label}
                  </button>
                ))}
              </div>
            )}

            <form className="composer" onSubmit={submit}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                aria-label="Transcribe an audio file"
                title="Transcribe an audio file"
              >
                <Icon name="plus" />
              </button>
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={
                  recording
                    ? "Listening…"
                    : active
                      ? "Ask about this conversation…"
                      : "Start listening to ask questions"
                }
                disabled={!canAsk}
                aria-label="Ask a question"
              />
              {question.trim() ? (
                <button type="submit" className="mic-btn" disabled={!canAsk} aria-label="Send">
                  <Icon name="send" />
                </button>
              ) : recording ? (
                <button type="button" className="mic-btn stop" onClick={stopLive} aria-label="Stop listening">
                  <Icon name="stop" />
                </button>
              ) : (
                <button
                  type="button"
                  className="mic-btn"
                  onClick={startLive}
                  disabled={busy}
                  aria-label={`Start listening (${SOURCES.find((s) => s.value === source)?.label})`}
                >
                  <Icon name="mic" />
                </button>
              )}
            </form>

            <input
              ref={fileRef}
              type="file"
              accept=".m4a,.mp3,.wav,.mp4,audio/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) handleFile(file);
              }}
            />
          </section>
        )}

        <div className="launcher-row">
          {!open && state !== "idle" && (
            <span className={`launcher-status status-${state}`}>{statusLabel}</span>
          )}
          <button
            className="launcher"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => {
              if (!onPointerUp()) setOpen((v) => !v);
            }}
            aria-label={open ? "Minimize LiveScribe" : `Open LiveScribe (${statusLabel})`}
            aria-expanded={open}
          >
            <Orb state={state} level={levels[LEVEL_BARS - 1]} />
          </button>
        </div>
      </div>
    </div>
  );
}

function History({
  sessions,
  activeId,
  onOpen,
  onDelete,
}: {
  sessions: Session[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (!sessions.length) {
    return <p className="empty">No sessions yet. Your transcripts will appear here.</p>;
  }
  return (
    <ul className="history">
      <li className="eyebrow">History</li>
      {sessions.map((s) => (
        <li key={s.id} className={s.id === activeId ? "active" : ""}>
          <button className="history-item" onClick={() => onOpen(s.id)}>
            <span>{s.title}</span>
            <small>
              {new Date(s.createdAt).toLocaleString()} · {s.qa.length} question
              {s.qa.length === 1 ? "" : "s"}
            </small>
          </button>
          <button className="icon-btn" onClick={() => onDelete(s.id)} aria-label={`Delete ${s.title}`}>
            <Icon name="x" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max);
}

export default App;
