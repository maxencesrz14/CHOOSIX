import { useState, useEffect } from 'react';

/**
 * Returns seconds remaining until `timerEnd` (ISO string or null).
 * Returns null if no timer is active.
 */
export function useCountdown(timerEnd) {
  const [seconds, setSeconds] = useState(null);

  useEffect(() => {
    if (!timerEnd) { setSeconds(null); return; }

    const calc = () => {
      const diff = Math.max(0, Math.round((new Date(timerEnd) - Date.now()) / 1000));
      setSeconds(diff);
      return diff;
    };

    calc();
    const id = setInterval(() => {
      if (calc() <= 0) clearInterval(id);
    }, 500);

    return () => clearInterval(id);
  }, [timerEnd]);

  return seconds;
}
