import { useEffect, useRef, useState } from "react";
import { askElement, getElementMessages, type ChatMessage, type Element } from "../api";

const SUGGESTIONS_DEFAULT = [
  "How much concrete would this use?",
  "How much reinforcement steel?",
  "What grade is specified here?",
  "Explain this element.",
];
const SUGGESTIONS_SCHEDULE = [
  "Summarise this schedule.",
  "Total steel weight from this schedule?",
  "Which bar marks are heaviest?",
];

// Minimal, dependency-free Markdown: **bold**, `code`, "- " bullets, and strip $…$ LaTeX.
function inline(text: string, kp: string): React.ReactNode[] {
  const cleaned = text.replace(/\$([^$]*)\$/g, "$1").replace(/\$/g, "");
  const out: React.ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`)/g;
  let last = 0;
  let i = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    if (m.index > last) out.push(cleaned.slice(last, m.index));
    if (m[2] !== undefined) out.push(<strong key={`${kp}-b${i}`}>{m[2]}</strong>);
    else if (m[3] !== undefined)
      out.push(
        <code key={`${kp}-c${i}`} className="rounded bg-surface-2 px-1 font-mono text-[0.85em]">
          {m[3]}
        </code>,
      );
    last = m.index + m[0].length;
    i++;
  }
  if (last < cleaned.length) out.push(cleaned.slice(last));
  return out;
}

function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let k = 0;
  const flush = () => {
    if (!bullets.length) return;
    const items = bullets;
    blocks.push(
      <ul key={`ul${k++}`} className="my-1 list-disc space-y-0.5 pl-4">
        {items.map((b, i) => (
          <li key={i}>{inline(b, `ul${k}i${i}`)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    // horizontal rule: ---, ***, ___
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flush();
      blocks.push(<hr key={`hr${k++}`} className="my-2 border-line" />);
      continue;
    }
    // heading: #, ##, ### …  -> bold label line
    const hm = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (hm) {
      flush();
      blocks.push(
        <p key={`h${k++}`} className="mb-0.5 mt-2 font-semibold text-ink first:mt-0">
          {inline(hm[1], `h${k}`)}
        </p>,
      );
      continue;
    }
    // bullet: "- " or "* " (but not a bold marker like **)
    const bm = line.match(/^\s*[-*]\s+(.*)$/);
    if (bm) {
      bullets.push(bm[1]);
      continue;
    }
    flush();
    if (line.trim() === "") continue;
    blocks.push(
      <p key={`p${k++}`} className="my-1 first:mt-0 last:mb-0">
        {inline(line, `p${k}`)}
      </p>,
    );
  }
  flush();
  return <div className="space-y-0.5">{blocks}</div>;
}

function Bubble({ m }: { m: ChatMessage }) {
  const isUser = m.role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
          isUser
            ? "whitespace-pre-wrap rounded-br-sm bg-accent text-white"
            : "rounded-bl-sm border border-line bg-surface text-body"
        }`}
      >
        {isUser ? m.content : <Markdown text={m.content} />}
      </div>
    </div>
  );
}

export function ElementChat({
  element,
  sheetTitle,
  onBack,
}: {
  element: Element;
  sheetTitle: string;
  onBack: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLoaded(false);
    setMessages([]);
    getElementMessages(element.id)
      .then((m) => setMessages(m))
      .catch(() => setMessages([]))
      .finally(() => setLoaded(true));
  }, [element.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  const send = async (q: string) => {
    const text = q.trim();
    if (!text || busy) return;
    setInput("");
    setError(null);
    setMessages((m) => [
      ...m,
      { id: `u-${Date.now()}`, role: "user", content: text, created_at: "" },
    ]);
    setBusy(true);
    try {
      const reply = await askElement(element.id, text);
      setMessages((m) => [...m, reply]);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const suggestions =
    element.kind === "schedule" ? SUGGESTIONS_SCHEDULE : SUGGESTIONS_DEFAULT;
  const empty = loaded && messages.length === 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* header */}
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <button
          onClick={onBack}
          className="shrink-0 rounded-md px-1.5 py-1 text-muted hover:bg-surface-2 hover:text-ink"
          aria-label="Back to sheet index"
        >
          ←
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-ink">{element.label}</span>
            <span className="shrink-0 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] uppercase text-muted">
              {element.kind}
            </span>
          </div>
          <div className="truncate text-[11px] text-muted">
            Ask AI · grounded in {sheetTitle}
          </div>
        </div>
      </div>

      {/* thread */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!loaded && <div className="text-sm text-muted">Loading…</div>}

        {empty && (
          <div className="rounded-lg border border-dashed border-line bg-surface p-3">
            <p className="text-sm text-body">
              Ask anything about <span className="font-medium text-ink">{element.label}</span>. It
              has the whole sheet as context — notes, grades, and the other views.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs text-body hover:border-accent/50 hover:text-accent-ink"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}

        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm border border-line bg-surface px-3 py-2 text-sm text-muted">
              <span className="inline-flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" />
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* composer */}
      <div className="shrink-0 border-t border-line p-2.5">
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder="Ask about this element…"
            className="max-h-32 min-h-[38px] flex-1 resize-none rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-accent/60"
          />
          <button
            onClick={() => send(input)}
            disabled={busy || !input.trim()}
            className="btn-primary shrink-0 text-sm disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
