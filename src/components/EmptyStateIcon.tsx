interface EmptyStateIconProps {
  variant:
    | "today"
    | "in_progress"
    | "incomplete"
    | "overdue"
    | "completed"
    | "search"
    | "notes"
    | "checklist"
    | "text"
    | "trash";
  className?: string;
}

/**
 * Layered spot-illustration icons for empty states across TodoView and NotesGridView.
 * Uses semantic theme CSS variables so every illustration adapts to light/dark mode and accent presets.
 */
export function EmptyStateIcon({ variant, className = "h-20 w-20" }: EmptyStateIconProps) {
  switch (variant) {
    case "today":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--accent-soft)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--accent-primary)"
            strokeOpacity="0.16"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          {/* Mini calendar / day card */}
          <rect
            x="22"
            y="25"
            width="36"
            height="36"
            rx="9"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />
          <path
            d="M22 34C22 29.0294 26.0294 25 31 25H49C53.9706 25 58 29.0294 58 34V35H22V34Z"
            fill="var(--accent-soft)"
          />
          <path d="M32 22V27M48 22V27" stroke="var(--accent-primary)" strokeWidth="2" strokeLinecap="round" />
          {/* Sun / clear day motif inside */}
          <circle cx="40" cy="48" r="6.5" fill="var(--accent-soft)" stroke="var(--accent-primary)" strokeWidth="1.75" />
          <path
            d="M40 38.5V40M40 56V57.5M30.5 48H32M48 48H49.5M33.3 41.3L34.4 42.4M45.6 53.6L46.7 54.7M46.7 41.3L45.6 42.4M34.4 53.6L33.3 54.7"
            stroke="var(--accent-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Floating sparkle badge */}
          <circle cx="60" cy="24" r="6" fill="var(--bg-surface)" stroke="var(--accent-primary)" strokeOpacity="0.35" strokeWidth="1.25" />
          <path
            d="M60 21V27M57 24H63"
            stroke="var(--accent-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case "in_progress":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--warning-bg)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--warning-text)"
            strokeOpacity="0.22"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          <circle
            cx="42"
            cy="42"
            r="17"
            fill="var(--bg-surface)"
            stroke="var(--warning-text)"
            strokeOpacity="0.45"
            strokeWidth="1.6"
          />
          <path
            d="M38.5 34.5L50 42L38.5 49.5V34.5Z"
            fill="var(--warning-bg)"
            stroke="var(--warning-text)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="62" cy="24" r="2.2" fill="var(--warning-text)" fillOpacity="0.7" />
          <circle cx="22" cy="56" r="1.8" fill="var(--warning-text)" fillOpacity="0.45" />
        </svg>
      );

    case "incomplete":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--info-bg)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--info-text)"
            strokeOpacity="0.18"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          {/* Back stacked card */}
          <rect
            x="27"
            y="21"
            width="34"
            height="40"
            rx="8"
            transform="rotate(5 44 41)"
            fill="var(--bg-surface)"
            stroke="var(--border-subtle)"
            strokeWidth="1.25"
          />
          {/* Front checklist card */}
          <rect
            x="22"
            y="23"
            width="36"
            height="40"
            rx="9"
            fill="var(--bg-surface)"
            stroke="var(--info-text)"
            strokeOpacity="0.35"
            strokeWidth="1.5"
          />
          {/* Checklist rows */}
          <rect x="28" y="32" width="7" height="7" rx="2.2" fill="var(--info-bg)" stroke="var(--info-text)" strokeWidth="1.4" />
          <path d="M30 35.5L31.4 37L33.6 34.4" stroke="var(--info-text)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M39 35.5H51" stroke="var(--text-muted)" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />

          <rect x="28" y="44" width="7" height="7" rx="2.2" fill="var(--info-bg)" stroke="var(--info-text)" strokeWidth="1.4" />
          <path d="M30 47.5L31.4 49L33.6 46.4" stroke="var(--info-text)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M39 47.5H48" stroke="var(--text-muted)" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />

          {/* Corner sparkle */}
          <path
            d="M62 20L63.1 22.9L66 24L63.1 25.1L62 28L60.9 25.1L58 24L60.9 22.9L62 20Z"
            fill="var(--info-text)"
            fillOpacity="0.85"
          />
        </svg>
      );

    case "overdue":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--success-bg)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--success-text)"
            strokeOpacity="0.18"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          {/* Calm shield-check badge */}
          <path
            d="M42 20L58 26.2V40.5C58 50.8 51.1 59.8 42 63C32.9 59.8 26 50.8 26 40.5V26.2L42 20Z"
            fill="var(--bg-surface)"
            stroke="var(--success-text)"
            strokeOpacity="0.45"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M42 24.5L53.5 29V40.2C53.5 48.2 48.5 55.2 42 58C35.5 55.2 30.5 48.2 30.5 40.2V29L42 24.5Z"
            fill="var(--success-bg)"
          />
          <path
            d="M36.5 41.5L40.3 45.3L48 37"
            stroke="var(--success-text)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Subtle decorative dots */}
          <circle cx="62" cy="25" r="2.2" fill="var(--success-text)" fillOpacity="0.6" />
          <circle cx="21" cy="54" r="1.8" fill="var(--success-text)" fillOpacity="0.45" />
        </svg>
      );

    case "completed":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--success-bg)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--success-text)"
            strokeOpacity="0.2"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          {/* Minimalist achievement trophy */}
          <path
            d="M30 27H24.5C23.1 27 22 28.1 22 29.5V33C22 36.8 25.1 39.8 29 39.8H30.5"
            stroke="var(--success-text)"
            strokeOpacity="0.7"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M54 27H59.5C60.9 27 62 28.1 62 29.5V33C62 36.8 58.9 39.8 55 39.8H53.5"
            stroke="var(--success-text)"
            strokeOpacity="0.7"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M30 24.5C30 23.4 30.9 22.5 32 22.5H52C53.1 22.5 54 23.4 54 24.5V37C54 43.6 48.6 49 42 49C35.4 49 30 43.6 30 37V24.5Z"
            fill="var(--bg-surface)"
            stroke="var(--success-text)"
            strokeWidth="1.75"
          />
          <path d="M42 49V56.5" stroke="var(--success-text)" strokeWidth="2" strokeLinecap="round" />
          <rect
            x="33"
            y="56.5"
            width="18"
            height="4.5"
            rx="2.25"
            fill="var(--bg-surface)"
            stroke="var(--success-text)"
            strokeWidth="1.6"
          />
          {/* Crisp check inside cup */}
          <path
            d="M37.5 35.5L40.6 38.6L46.8 32"
            stroke="var(--success-text)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Warm gold celebration sparkles */}
          <path
            d="M62 19L63 21.8L65.8 22.8L63 23.8L62 26.6L61 23.8L58.2 22.8L61 21.8L62 19Z"
            fill="var(--warning-text)"
            fillOpacity="0.85"
          />
          <circle cx="21" cy="23" r="2" fill="var(--warning-text)" fillOpacity="0.65" />
          <circle cx="63" cy="52" r="1.75" fill="var(--success-text)" fillOpacity="0.5" />
        </svg>
      );

    case "search":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--bg-input)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--border-strong)"
            strokeOpacity="0.55"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          {/* Mini document */}
          <rect
            x="23"
            y="24"
            width="30"
            height="36"
            rx="7"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />
          <path d="M29 33H45M29 40H40M29 47H37" stroke="var(--text-muted)" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
          {/* Magnifying glass */}
          <circle
            cx="49"
            cy="46"
            r="10.5"
            fill="var(--bg-surface)"
            stroke="var(--text-secondary)"
            strokeWidth="1.8"
          />
          <path
            d="M46 43L52 49M52 43L46 49"
            stroke="var(--text-muted)"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M56.8 53.8L62.5 59.5"
            stroke="var(--text-secondary)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      );

    case "trash":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--bg-input)" />
          <circle
            cx="42"
            cy="42"
            r="27"
            stroke="var(--border-strong)"
            strokeOpacity="0.5"
            strokeDasharray="3 4"
            strokeWidth="1.25"
          />
          <path
            d="M27 31H57"
            stroke="var(--text-secondary)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M36 31V27.5C36 26.4 36.9 25.5 38 25.5H46C47.1 25.5 48 26.4 48 27.5V31"
            stroke="var(--text-secondary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M30 31L31.8 55.2C32 57.3 33.7 59 35.8 59H48.2C50.3 59 52 57.3 52.2 55.2L54 31H30Z"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M38 39V51M46 39V51"
            stroke="var(--text-muted)"
            strokeOpacity="0.6"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case "checklist":
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--accent-soft)" />
          <rect
            x="24"
            y="22"
            width="36"
            height="40"
            rx="9"
            fill="var(--bg-surface)"
            stroke="var(--accent-primary)"
            strokeOpacity="0.4"
            strokeWidth="1.5"
          />
          <rect x="30" y="31" width="7" height="7" rx="2" fill="var(--accent-soft)" stroke="var(--accent-primary)" strokeWidth="1.4" />
          <path d="M32 34.5L33.4 36L35.5 33.4" stroke="var(--accent-primary)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M41 34.5H53" stroke="var(--text-secondary)" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
          <rect x="30" y="44" width="7" height="7" rx="2" stroke="var(--border-strong)" strokeWidth="1.4" />
          <path d="M41 47.5H50" stroke="var(--text-muted)" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "text":
    case "notes":
    default:
      return (
        <svg viewBox="0 0 84 84" fill="none" className={className} aria-hidden="true">
          <circle cx="42" cy="42" r="34" fill="var(--warning-bg)" />
          <rect
            x="27"
            y="21"
            width="33"
            height="38"
            rx="8"
            transform="rotate(6 43 40)"
            fill="var(--bg-surface)"
            stroke="var(--border-subtle)"
            strokeWidth="1.25"
          />
          <rect
            x="23"
            y="23"
            width="35"
            height="39"
            rx="9"
            fill="var(--bg-surface)"
            stroke="var(--warning-text)"
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />
          <path
            d="M23 32C23 27.0294 27.0294 23 32 23H49C53.9706 23 58 27.0294 58 32V33H23V32Z"
            fill="var(--warning-bg)"
          />
          <path
            d="M30 40H51M30 47H47M30 54H41"
            stroke="var(--text-muted)"
            strokeOpacity="0.65"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="60" cy="24" r="2.2" fill="var(--warning-text)" fillOpacity="0.7" />
        </svg>
      );
  }
}
