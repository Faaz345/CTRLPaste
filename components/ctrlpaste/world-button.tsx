import { cn } from "@/lib/utils";

const styles = {
  primary:
    "border border-[#6844F0] bg-[linear-gradient(135deg,#9A7BFF,#7047F4)] text-white shadow-[0_8px_0_#5134B7,0_13px_22px_rgba(91,57,208,.28)] hover:-translate-y-0.5 hover:shadow-[0_10px_0_#5134B7,0_16px_25px_rgba(91,57,208,.3)] active:translate-y-1 active:shadow-[0_3px_0_#5134B7]",
  soft: "border border-white/80 dark:border-white/10 bg-white/68 dark:bg-[#1a1e28]/68 text-[#30255D] dark:text-[#e8e3ff] shadow-[0_7px_16px_rgba(74,56,130,.12)] hover:bg-white dark:hover:bg-[#1a1e28]",
  ghost: "text-[#514779] dark:text-[#a49dc4] hover:bg-white/52 dark:hover:bg-[#1a1e28]/52",
};

export function WorldButton({
  children,
  className,
  onClick,
  variant = "primary",
  ariaLabel,
  title,
  disabled,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  variant?: keyof typeof styles;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      data-world-interactive
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      className={cn(
        "focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-[16px] px-4 text-sm font-semibold transition-[transform,box-shadow,background-color] duration-200 disabled:pointer-events-none disabled:opacity-50",
        styles[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}
