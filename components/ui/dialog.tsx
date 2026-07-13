"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui/button";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;

export function DialogContent({ children, title, description, className, onClose }: { children: React.ReactNode; title: string; description?: string; className?: string; onClose?: () => void }) {
  return (
    <DialogPrimitive.Portal>
      <AnimatePresence>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#111827]/25 backdrop-blur-[2px] data-[state=closed]:animate-none" />
      </AnimatePresence>
      <DialogPrimitive.Content className={`fixed top-1/2 left-1/2 z-50 w-[calc(100%-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-panel border border-cp-border bg-cp-surface p-6 shadow-md outline-none ${className ?? ""}`}>
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}>
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="type-h3 text-cp-app-ink">{title}</DialogPrimitive.Title>
              {description && <DialogPrimitive.Description className="type-body mt-1 text-cp-slate">{description}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close asChild onClick={onClose}>
              <IconButton label="Close dialog"><X className="size-4" /></IconButton>
            </DialogPrimitive.Close>
          </div>
          {children}
        </motion.div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
