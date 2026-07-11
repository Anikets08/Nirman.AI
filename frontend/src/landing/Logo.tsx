// Nirman.AI brand mark + wordmark.
// The mark is an "N" built from structural beams — the diagonal is the load-
// bearing member, drawn in the Kiln Green accent. Fully self-contained SVG.

export function Mark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      aria-hidden="true"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* left + right columns */}
      <path d="M6 26V6" stroke="currentColor" strokeWidth="3.2" />
      <path d="M26 26V6" stroke="currentColor" strokeWidth="3.2" />
      {/* diagonal beam — the accent member */}
      <path d="M6 6L26 26" stroke="var(--color-accent)" strokeWidth="3.2" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-ink ${className}`}>
      <Mark className="h-6 w-6 text-ink" />
      <span className="text-[1.05rem] font-semibold leading-none tracking-tight">
        Nirman<span className="text-accent">.AI</span>
      </span>
    </span>
  );
}
