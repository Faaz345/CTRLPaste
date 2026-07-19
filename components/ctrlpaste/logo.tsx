import { cn } from "@/lib/utils";

export function CtrlPasteMark({ size = 48, className }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 72 72" width={size} height={size} className={cn("shrink-0 drop-shadow-sm", className)} fill="none">
      <defs>
        <linearGradient id="mascot-shell" x1="13" y1="16" x2="59" y2="60" gradientUnits="userSpaceOnUse"><stop stopColor="#B792FF" /><stop offset="0.52" stopColor="#7C5CFF" /><stop offset="1" stopColor="#4E32BA" /></linearGradient>
        <linearGradient id="mascot-ring" x1="9" y1="53" x2="62" y2="59" gradientUnits="userSpaceOnUse"><stop stopColor="#35E0FF" /><stop offset="0.52" stopColor="#FF61D6" /><stop offset="1" stopColor="#FFD166" /></linearGradient>
      </defs>
      <ellipse cx="35" cy="59" rx="27" ry="7" fill="url(#mascot-ring)" opacity="0.96" />
      <path d="M16 53C11 56 9 61 12 64C15 67 21 64 22 59" stroke="#17132F" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M54 48C59 45 63 47 62 52L59 58" stroke="#17132F" strokeWidth="3.2" strokeLinecap="round" />
      <rect x="14" y="16" width="44" height="37" rx="13" transform="rotate(-5 14 16)" fill="url(#mascot-shell)" stroke="#17132F" strokeWidth="3" />
      <rect x="19" y="21" width="34" height="25" rx="9" transform="rotate(-5 19 21)" fill="#151A42" stroke="#C9BCFF" strokeOpacity="0.72" strokeWidth="1.5" />
      <text x="36" y="32" textAnchor="middle" fill="white" fontFamily="Poppins, sans-serif" fontSize="10" fontWeight="700" transform="rotate(-5 36 32)">CTRL</text>
      <circle cx="28" cy="37" r="3.8" fill="white" /><circle cx="45" cy="35.5" r="3.8" fill="white" /><circle cx="28.7" cy="37.4" r="1.9" fill="#17132F" /><circle cx="45.7" cy="35.9" r="1.9" fill="#17132F" />
      <path d="M33 41.5C35 44.3 38.7 44 41 41" stroke="#FF79B8" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M26 52L23 63M46 50L50 61" stroke="#17132F" strokeWidth="3.4" strokeLinecap="round" /><path d="M19 64H27M46 62H54" stroke="#17132F" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M57 21L64 12" stroke="#17132F" strokeWidth="3" strokeLinecap="round" /><rect x="60" y="6" width="15" height="15" rx="4" transform="rotate(10 60 6)" fill="#F7F8FA" stroke="#17132F" strokeWidth="2.3" /><path d="M65 10L68 17L71 10" stroke="#7C5CFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="25" r="2" fill="#35E0FF" /><circle cx="61" cy="31" r="1.7" fill="#FFD166" />
    </svg>
  );
}

export function CtrlPasteLogo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div role="img" aria-label="CTRLPaste" className={cn("mascot-trigger flex items-center gap-2.5", className)}>
      <CtrlPasteMark size={compact ? 38 : 50} className="mascot-react" />
      {!compact && <div aria-hidden="true"><p className="text-[28px] leading-7 font-bold tracking-[-0.06em] text-[#0F1115]"><span>CTRL</span><span className="text-[#7C5CFF]">Paste</span></p><p className="mt-1 text-[12px] leading-4 font-medium text-[#6B7280]">Ctrl + V across devices.</p></div>}
    </div>
  );
}
