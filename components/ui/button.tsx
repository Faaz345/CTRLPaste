import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg" | "icon";

const variants: Record<ButtonVariant, string> = {
  primary: "border-cp-blue bg-cp-blue text-white shadow-xs hover:bg-cp-blue-hover hover:shadow-sm active:bg-[#1747aa]",
  secondary: "border-cp-border bg-cp-surface text-cp-app-ink shadow-xs hover:border-cp-border-strong hover:bg-cp-muted",
  ghost: "border-transparent bg-transparent text-cp-slate hover:bg-cp-muted hover:text-cp-app-ink",
  danger: "border-cp-danger bg-cp-danger text-white shadow-xs hover:brightness-95",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3 text-xs",
  md: "h-9 gap-2 px-3.5 text-sm",
  lg: "h-11 gap-2 px-4 text-sm",
  icon: "h-9 w-9 p-0",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "focus-ring inline-flex shrink-0 items-center justify-center rounded-control border font-medium whitespace-nowrap transition-[background-color,border-color,box-shadow,color,opacity] duration-200 motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-45",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";

export function IconButton({ label, className, children, ...props }: Omit<ButtonProps, "size" | "children"> & { label: string; children: React.ReactNode }) {
  return (
    <Button size="icon" variant="ghost" aria-label={label} title={label} className={className} {...props}>
      {children}
    </Button>
  );
}
