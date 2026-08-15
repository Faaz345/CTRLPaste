# Dark-mode hex mapping (add `dark:` variants; NEVER remove the light class)

Rule: for every Tailwind utility using one of these light hexes, append a matching
`dark:` variant with the mapped hex. Preserve the existing light class exactly.
Applies to `text-`, `bg-`, `border-`, `ring-`, `from-`, `to-`, `via-`,
`shadow-[...]`, `fill-`, `stroke-`. Keep opacity suffixes (`/70`) on both.

| Light hex        | Role                     | Dark hex        |
|------------------|--------------------------|-----------------|
| #5B3DE0          | primary purple accent    | #a794ff         |
| #6844F0          | purple hover             | #b3a3ff         |
| #7C5CFF          | violet accent            | #b9a5ff         |
| #6844F0          | purple deep              | #b3a3ff         |
| #30255D          | dark heading             | #e8e3ff         |
| #1A1E28          | ink / body heading       | #f2f4f8         |
| #111827          | near-black text          | #f2f4f8         |
| #0F1115          | ink                      | #f2f4f8         |
| #645980          | slate secondary text     | #b3abcf         |
| #625884          | slate secondary text     | #b3abcf         |
| #514779          | slate deep               | #a49dc4         |
| #9992BE          | muted text               | #8b83ab         |
| #A7A0C6          | muted text               | #8b83ab         |
| #8B80AE          | muted text               | #8b83ab         |
| #8A2E5F          | pink-muted text          | #d98cbe         |
| #EDE9FF          | light purple surface     | #241f3a         |
| #DCD2FF          | light purple surface     | #2a2447         |
| #DCD6FF          | light purple border      | #37325a         |
| #E5E7EB          | light border             | #2a2f3a         |
| #D1D5DB          | light border             | #3a4050         |
| #F3C6E4          | pink border              | #4a2f45         |
| #E4849F          | pink accent border       | #7a4a5e         |
| #F0EBFF/#fffafa  | very light bg            | #1c1830         |

Brand/status colors — KEEP the SAME in dark (already vivid), do NOT add a dark variant:
  #FF61D6 #35E0FF #7DFF9E #FFD166 #C2379B #B4457E

Status chips: if a `text-[#15803d]`/`bg-[#dcfce7]` (green), `#B91C1C`/`#FEE2E2` (red),
`#B45309`/`#FEF3C7` (amber) pair has NO dark variant yet, add:
  green:  dark:bg-[#14532d]/55 dark:text-[#86efac]
  red:    dark:bg-[#7f1d1d]/55 dark:text-[#fecaca]
  amber:  dark:bg-[#78350f]/55 dark:text-[#fcd34d]

Backgrounds:
  bg-white            → add dark:bg-[#1a1e28]
  bg-white/70 (etc.)  → add dark:bg-[#1a1e28]/70 (match the opacity)
  #211848 overlay     → leave as-is (already a dark scrim)
