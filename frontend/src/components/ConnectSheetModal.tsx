import { useState } from "react";
import { connectSheet, type Settings } from "../api";

// Modal: guide the user to create + share a Google Sheet, then paste its link. We store the id
// per project and populate it on the next (or current) BOQ.
export function ConnectSheetModal({
  settings,
  onClose,
  onConnected,
}: {
  settings: Settings;
  onClose: () => void;
  onConnected: (url: string) => void;
}) {
  const [url, setUrl] = useState(settings.sheet_url ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await connectSheet(url);
      onConnected(r.sheet_url);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const copyEmail = () => {
    if (settings.sa_email) {
      navigator.clipboard.writeText(settings.sa_email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-line bg-paper p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="eyebrow">Google Sheets</div>
            <h2 className="mt-1 text-lg font-semibold text-ink">Connect a sheet to export the BOQ</h2>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>

        {!settings.creds_ready && (
          <div className="mt-3 rounded-lg border border-warn/20 bg-warn-soft px-3 py-2 text-sm text-warn">
            The server has no service-account credentials (sa.json). Sheets export is unavailable
            until that's added.
          </div>
        )}

        <ol className="mt-4 space-y-3 text-sm text-body">
          <li>
            <span className="font-medium text-ink">1.</span> Create a blank Google Sheet in your
            Drive.
          </li>
          <li>
            <span className="font-medium text-ink">2.</span> Click <b>Share</b> and add this
            service account as <b>Editor</b>:
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 truncate rounded bg-surface-2 px-2 py-1 font-mono text-xs text-ink">
                {settings.sa_email ?? "— (no service account) —"}
              </code>
              <button
                onClick={copyEmail}
                disabled={!settings.sa_email}
                className="btn-ghost px-3 py-1 text-xs disabled:opacity-50"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </li>
          <li>
            <span className="font-medium text-ink">3.</span> Paste the sheet link here:
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/…/edit"
              className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </li>
        </ol>

        {error && <p className="mt-3 text-sm text-danger">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost text-sm">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving || !url.trim()}
            className="btn-primary text-sm disabled:opacity-50"
          >
            {saving ? "Connecting…" : "Connect & export"}
          </button>
        </div>
      </div>
    </div>
  );
}
