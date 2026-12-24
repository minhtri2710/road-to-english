import type { ReactNode } from "react";

import * as stylex from "@stylexjs/stylex";

const styles = stylex.create({
  label: {
    display: "inline-flex",
    alignItems: "center",
    verticalAlign: "top",
    gap: "var(--spacing-1-5)",
  },
  // Phones drop the icons, so a sentence's practice controls stay on one row.
  icon: {
    display: { default: "inline-flex", "@media (max-width: 480px)": "none" },
    flexShrink: 0,
  },
  speak: { color: "var(--rte-color-speak)" },
});

const ICONS = {
  back: <path d="M12 4l-6 6 6 6" />,
  listen: <path d="M3 8v4h3l4 3.5v-11L6 8zM13 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10" />,
  loop: <path d="M4 9V8a3 3 0 0 1 3-3h9M13.5 2.5L16 5l-2.5 2.5M16 11v1a3 3 0 0 1-3 3H4M6.5 17.5L4 15l2.5-2.5" />,
  record: <path d="M7 5.5a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0zM4 10a6 6 0 0 0 12 0M10 16v2" />,
  stop: <path d="M5.5 5.5h9v9h-9z" fill="currentColor" />,
  compare: <path d="M4 7v6M8 4v12M12 7v6M16 5v10" />,
  save: <path d="M5.5 3h9v14l-4.5-3.2L5.5 17z" />,
  saved: <path d="M5.5 3h9v14l-4.5-3.2L5.5 17z" fill="currentColor" />,
} satisfies Record<string, ReactNode>;

// A button's visible label with a decorative icon before it.
export function IconLabel({ icon, tone, children }: { icon: keyof typeof ICONS; tone?: "speak"; children: ReactNode }) {
  return (
    <span className={stylex.props(styles.label).className}>
      <svg
        width="18"
        height="18"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={stylex.props(styles.icon, tone === "speak" && styles.speak).className}
      >
        {ICONS[icon]}
      </svg>
      {children}
    </span>
  );
}
