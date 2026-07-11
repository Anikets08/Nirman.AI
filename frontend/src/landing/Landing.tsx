import { useEffect } from "react";
import { CTA } from "./CTA";
import { Features } from "./Features";
import { Hero } from "./Hero";
import { Metrics } from "./Metrics";
import { Pipeline } from "./Pipeline";
import { SiteFooter } from "./SiteFooter";
import { SiteNav } from "./SiteNav";

export function Landing() {
  // The workspace locks body scroll; the marketing site must scroll freely.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "auto";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div className="min-h-full scroll-smooth bg-paper">
      <SiteNav />
      <main>
        <Hero />
        <Metrics />
        <Features />
        <Pipeline />
        <CTA />
      </main>
      <SiteFooter />
    </div>
  );
}
