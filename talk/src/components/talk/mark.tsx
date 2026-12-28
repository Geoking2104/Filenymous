import { cn } from "@/lib/cn";

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden="true">
      <rect width="32" height="32" rx="10" className="fill-accent" />
      <path d="M6.5 19c1.4-6 6.2-9 11.2-7.2 1.4 3.4-.8 6.8-4.2 7.8" className="fill-surface" />
      <ellipse cx="16.2" cy="19.2" rx="6.1" ry="4.5" className="fill-surface" />
      <circle cx="22.4" cy="15.4" r="2.6" className="fill-surface" />
      <circle cx="23.2" cy="15" r="0.7" className="fill-accent" />
    </svg>
  );
}
