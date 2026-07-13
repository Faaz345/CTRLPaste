import { customAlphabet } from "nanoid";

// Excludes visually ambiguous characters (0/O, 1/I/L).
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const generate = customAlphabet(ALPHABET, 8);

/** Generates a hub code like "K3F9-7QRT". */
export function generateHubCode(): string {
  const raw = generate();
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function normalizeHubCode(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, "").replace(/^([A-Z0-9]{4})([A-Z0-9]{4})$/, "$1-$2");
}
