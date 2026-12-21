// 📖 Docs: obsidian/frontend/can-scene.md → "UI"

/**
 * Line icons for the chrome, stroke = currentColor. (The feature rail's
 * four icons in glass circles were retired in iteration 13: the tour list
 * is type.)
 */

const base = "size-full fill-none stroke-current";

export const Chevron = ({ dir }: { dir: "left" | "right" | "down" }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={`${base} ${dir === "left" ? "rotate-180" : dir === "down" ? "rotate-90" : ""}`}
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m9 5 7 7-7 7" />
  </svg>
);

export const BackArrow = () => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={base}
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);
