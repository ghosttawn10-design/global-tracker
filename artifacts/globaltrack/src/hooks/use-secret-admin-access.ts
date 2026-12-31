import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";

const HOLD_DURATION_MS = 5000;
const VISUAL_DELAY_MS = 700;

export function useSecretAdminAccess() {
  const [, setLocation] = useLocation();
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const triggeredRef = useRef<boolean>(false);
  const [progress, setProgress] = useState(0);

  const cancelHold = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setProgress(0);
  }, []);

  const startHold = useCallback(() => {
    cancelHold();
    triggeredRef.current = false;
    startTimeRef.current = Date.now();

    const tick = () => {
      const elapsed = Date.now() - startTimeRef.current;
      if (elapsed >= VISUAL_DELAY_MS) {
        const ratio = Math.min(1, (elapsed - VISUAL_DELAY_MS) / (HOLD_DURATION_MS - VISUAL_DELAY_MS));
        setProgress(ratio);
      }
      if (elapsed < HOLD_DURATION_MS) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };
    rafRef.current = window.requestAnimationFrame(tick);

    timerRef.current = window.setTimeout(() => {
      triggeredRef.current = true;
      cancelHold();
      try {
        navigator.vibrate?.(40);
      } catch {
        // ignore unsupported vibrate
      }
      setLocation("/admin");
    }, HOLD_DURATION_MS);
  }, [cancelHold, setLocation]);

  useEffect(() => cancelHold, [cancelHold]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    if (triggeredRef.current) {
      e.preventDefault();
      e.stopPropagation();
      triggeredRef.current = false;
    }
  }, []);

  return {
    progress,
    bind: {
      onPointerDown: startHold,
      onPointerUp: cancelHold,
      onPointerLeave: cancelHold,
      onPointerCancel: cancelHold,
      onContextMenu: (e: React.MouseEvent) => {
        // Prevent iOS Safari / Android long-press menu from interrupting the 5s hold.
        if (timerRef.current !== null) e.preventDefault();
      },
      onClick: handleClick,
      style: {
        WebkitTouchCallout: "none" as const,
        WebkitUserSelect: "none" as const,
        userSelect: "none" as const,
      },
    },
  };
}
