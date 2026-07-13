import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <section className={cn("rounded-card border border-cp-border bg-cp-surface shadow-xs", className)} {...props} />;
}

export function CardHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        {eyebrow && <p className="type-caption mb-1 font-semibold tracking-[0.08em] text-cp-blue uppercase">{eyebrow}</p>}
        <h2 className="type-h4 text-cp-app-ink">{title}</h2>
        {description && <p className="type-small mt-1 text-cp-slate">{description}</p>}
      </div>
      {action}
    </div>
  );
}
