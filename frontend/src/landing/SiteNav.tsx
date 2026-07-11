import { Link } from "react-router-dom";
import { Wordmark } from "./Logo";

const LINKS = [
  ["Features", "#features"],
  ["How it works", "#pipeline"],
  ["Results", "#metrics"],
];

export function SiteNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-paper/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
        <Link to="/" aria-label="Nirman.AI home">
          <Wordmark />
        </Link>

        <nav className="hidden items-center gap-8 md:flex">
          {LINKS.map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="text-sm text-body transition-colors hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link to="/app" className="btn-ghost hidden sm:inline-flex">
            Open workspace
          </Link>
          <a href="#contact" className="btn-primary">
            Book a demo
          </a>
        </div>
      </div>
    </header>
  );
}
