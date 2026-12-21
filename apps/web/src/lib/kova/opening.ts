// 📖 Docs: obsidian/frontend/preloaders.md → "On the home page"

import { SpringValue } from "@react-spring/web";

/** How far the loader has opened on the scene (0 … 1). It draws by it, and the stage grows by it. */
export const opening = new SpringValue(0);
