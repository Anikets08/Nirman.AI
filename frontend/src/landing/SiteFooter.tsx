import { Link } from "react-router-dom";
import { Wordmark } from "./Logo";

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-paper">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-xs">
          <Wordmark />
          <p className="mt-3 font-mono text-xs leading-relaxed text-muted">
            Blueprint intelligence for Indian construction & EPC teams. निर्माण — to build.
          </p>
        </div>

        <div className="flex flex-wrap gap-x-10 gap-y-3 font-mono text-xs text-body">
          <a href="#features" className="hover:text-ink">
            Features
          </a>
          <a href="#pipeline" className="hover:text-ink">
            How it works
          </a>
          <a href="#metrics" className="hover:text-ink">
            Results
          </a>
          <Link to="/app" className="hover:text-ink">
            Workspace
          </Link>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto max-w-6xl px-6 py-5 font-mono text-xs text-faint">
          © {2026} Nirman.AI · Built for the Indian tender room.
        </div>
      </div>
    </footer>
  );
}
