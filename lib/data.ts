export type UploadStatus = "Complete" | "Uploading" | "Processing";

export type UploadItem = {
  id: string;
  name: string;
  type: "image" | "video" | "text" | "file";
  size: string;
  device: string;
  time: string;
  status: UploadStatus;
  progress?: number;
  accent: string;
};

export const uploads: UploadItem[] = [
  { id: "1", name: "screenshot-2025-05-20.png", type: "image", size: "2.4 MB", device: "iPhone 15 Pro", time: "Just now", status: "Complete", accent: "from-sky-200 via-blue-300 to-slate-700" },
  { id: "2", name: "website-reference.mov", type: "video", size: "18.6 MB", device: "iPhone 15 Pro", time: "3 min ago", status: "Uploading", progress: 65, accent: "from-amber-100 via-rose-200 to-violet-300" },
  { id: "3", name: "terminal-output.txt", type: "text", size: "14 KB", device: "MacBook Pro", time: "18 min ago", status: "Complete", accent: "from-slate-100 via-slate-200 to-slate-400" },
  { id: "4", name: "design-notes.pdf", type: "file", size: "4.8 MB", device: "iPhone 15 Pro", time: "Yesterday", status: "Complete", accent: "from-indigo-100 via-blue-200 to-cyan-300" },
];

export const clipboardItems: { id: string; label: string; detail: string; kind: "code" | "link" | "text" }[] = [
  { id: "clip-1", label: "npm run build", detail: "Copied from MacBook Pro · 2 min ago", kind: "code" },
  { id: "clip-2", label: "https://linear.app/ctrlpaste", detail: "Copied from iPhone 15 Pro · 11 min ago", kind: "link" },
  { id: "clip-3", label: "Ship it when it feels obvious.", detail: "Copied from MacBook Pro · 1 hr ago", kind: "text" },
];

export const historyItems = [
  { time: "10:32 AM", title: "Screenshot received", description: "screenshot-2025-05-20.png from iPhone 15 Pro", icon: "image" },
  { time: "10:29 AM", title: "Clipboard synced", description: "Text copied from MacBook Pro", icon: "clipboard" },
  { time: "10:14 AM", title: "Device paired", description: "iPhone 15 Pro is now connected", icon: "device" },
  { time: "Yesterday", title: "Transfer completed", description: "design-notes.pdf downloaded to MacBook Pro", icon: "check" },
];
