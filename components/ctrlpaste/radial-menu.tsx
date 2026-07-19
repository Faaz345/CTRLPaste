"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Clipboard,
  FolderUp,
  HeartHandshake,
  House,
  Keyboard,
  LogOut,
  MapPin,
  QrCode,
  ScanLine,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type RadialAction =
  | "Create Hub Here"
  | "Join Existing Hub"
  | "Send Files"
  | "Paste Clipboard"
  | "Cancel"
  | "Join with Code"
  | "Scan QR"
  | "Explore the World"
  | "What is this?"
  | "Go to My Hub"
  | "Send Clipboard"
  | "Join Another Hub"
  | "Move My Hub Here"
  | "Open Hub"
  | "Show QR"
  | "Copy Hub Code"
  | "Pair New Device"
  | "End Session";

export type RadialContext = "empty-space" | "no-hub" | "has-hub-elsewhere" | "near-own-hub";

type Petal = { label: RadialAction; icon: typeof House; tone: string; emoji: string };

const PETAL_SETS: Record<RadialContext, Petal[]> = {
  "empty-space": [
    { label: "Create Hub Here", icon: House, tone: "#7C5CFF", emoji: "🏠" },
    { label: "Join Existing Hub", icon: HeartHandshake, tone: "#35E0FF", emoji: "🔗" },
    { label: "Send Files", icon: FolderUp, tone: "#7DFF9E", emoji: "📁" },
    { label: "Paste Clipboard", icon: Clipboard, tone: "#FF61D6", emoji: "📋" },
    { label: "Cancel", icon: X, tone: "#FFD166", emoji: "❌" },
  ],
  "no-hub": [
    { label: "Create Hub Here", icon: House, tone: "#7C5CFF", emoji: "🏠" },
    { label: "Join with Code", icon: Keyboard, tone: "#FFD166", emoji: "⌨️" },
    { label: "Scan QR", icon: ScanLine, tone: "#35E0FF", emoji: "📷" },
    { label: "Explore the World", icon: MapPin, tone: "#7DFF9E", emoji: "🗺️" },
    { label: "What is this?", icon: Sparkles, tone: "#FF61D6", emoji: "✨" },
  ],
  "has-hub-elsewhere": [
    { label: "Go to My Hub", icon: House, tone: "#7C5CFF", emoji: "🏠" },
    { label: "Send Clipboard", icon: Clipboard, tone: "#FF61D6", emoji: "📋" },
    { label: "Send Files", icon: FolderUp, tone: "#7DFF9E", emoji: "📁" },
    { label: "Join Another Hub", icon: HeartHandshake, tone: "#35E0FF", emoji: "🔗" },
    { label: "Move My Hub Here", icon: Sparkles, tone: "#FFD166", emoji: "✨" },
  ],
  "near-own-hub": [
    { label: "Open Hub", icon: House, tone: "#7C5CFF", emoji: "🏠" },
    { label: "Show QR", icon: QrCode, tone: "#35E0FF", emoji: "📱" },
    { label: "Copy Hub Code", icon: Keyboard, tone: "#FFD166", emoji: "⌨️" },
    { label: "Pair New Device", icon: UserPlus, tone: "#7DFF9E", emoji: "➕" },
    { label: "End Session", icon: LogOut, tone: "#FF61D6", emoji: "👋" },
  ],
};

export function RadialMenu({
  position,
  context,
  onAction,
  onClose,
}: {
  position: { x: number; y: number };
  context: RadialContext;
  onAction: (action: RadialAction) => void;
  onClose: () => void;
}) {
  const petals = useMemo(() => PETAL_SETS[context], [context]);
  const [selected, setSelected] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  const move = (delta: number) => setSelected(current => (current + delta + petals.length) % petals.length);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onAction(petals[selected].label);
    }
  };

  return (
    <div role="presentation" className="pointer-events-none fixed inset-0 z-50" onPointerDown={onClose}>
      <motion.div
        ref={rootRef}
        role="menu"
        aria-label="Canvas actions"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        onPointerDown={event => event.stopPropagation()}
        initial={{ scale: 0.55, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.6, opacity: 0 }}
        transition={{ type: "spring", stiffness: 520, damping: 30 }}
        className="pointer-events-auto absolute grid size-[258px] place-items-center rounded-full border border-white/80 bg-white/35 shadow-[0_18px_55px_rgba(88,62,185,.25)] backdrop-blur-xl outline-none"
        style={{ left: position.x - 129, top: position.y - 129 }}
      >
        <span className="grid size-[72px] place-items-center rounded-full border border-white/80 bg-white/85 text-center text-[10px] leading-3 font-semibold text-[#514779] shadow-sm">
          {petals[selected].label}
        </span>
        {petals.map((petal, index) => {
          const Icon = petal.icon;
          const angle = (index / petals.length) * Math.PI * 2 - Math.PI / 2;
          const x = Math.cos(angle) * 98;
          const y = Math.sin(angle) * 98;
          const isSelected = index === selected;
          return (
            <motion.button
              key={petal.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onMouseEnter={() => setSelected(index)}
              onClick={() => onAction(petal.label)}
              initial={{ x: 0, y: 0, scale: 0.2, opacity: 0 }}
              animate={{ x, y, scale: isSelected ? 1.1 : 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 480, damping: 24, delay: index * 0.035 }}
              whileTap={{ scale: 0.9 }}
              className={cn(
                "focus-ring absolute grid size-[54px] place-items-center rounded-[18px] border border-white/90 bg-white/82 text-xl shadow-[0_6px_15px_rgba(76,54,145,.15)]",
                isSelected && "ring-2 ring-white/90",
              )}
              style={{ boxShadow: isSelected ? `0 0 0 4px ${petal.tone}33, 0 6px 15px rgba(76,54,145,.15)` : undefined }}
              aria-label={petal.label}
              title={petal.label}
            >
              <span aria-hidden="true">{petal.emoji}</span>
              <Icon className="sr-only size-5" style={{ color: petal.tone }} />
            </motion.button>
          );
        })}
      </motion.div>
    </div>
  );
}

/** Decides which petal set to show based on hub state and click proximity. */
export function resolveRadialContext(hasHub: boolean, isNearOwnHub: boolean): RadialContext {
  if (hasHub && isNearOwnHub) return "near-own-hub";
  return "empty-space";
}
