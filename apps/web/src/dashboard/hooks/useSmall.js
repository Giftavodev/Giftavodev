import { useEffect, useState } from "react";
import { SMALL_QUERY, isSmall } from "../lib/motion.js";

// true on the stacked (phone / portrait) layout; follows window resizes
export function useSmall() {
  const [small, setSmall] = useState(isSmall);
  useEffect(() => {
    const mq = matchMedia(SMALL_QUERY);
    const onChange = () => setSmall(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return small;
}
