import { useCallback, useEffect, useRef, useState } from 'react';

export type MorphFeedbackState = 'idle' | 'loading' | 'success' | 'error';

/**
 * Estado transitorio ligero para microinteracciones de botones y cargas sin dependencias externas.
 */
export function useMorphFeedback() {
  const [feedback, setFeedback] = useState<MorphFeedbackState>('idle');
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const startLoading = useCallback(() => {
    clearTimer();
    setFeedback('loading');
  }, [clearTimer]);

  const triggerSuccess = useCallback(
    (durationMs = 900) => {
      clearTimer();
      setFeedback('success');
      timerRef.current = window.setTimeout(() => {
        setFeedback('idle');
        timerRef.current = null;
      }, durationMs);
    },
    [clearTimer],
  );

  const triggerError = useCallback(
    (durationMs = 450) => {
      clearTimer();
      setFeedback('error');
      timerRef.current = window.setTimeout(() => {
        setFeedback('idle');
        timerRef.current = null;
      }, durationMs);
    },
    [clearTimer],
  );

  const reset = useCallback(() => {
    clearTimer();
    setFeedback('idle');
  }, [clearTimer]);

  return { feedback, startLoading, triggerSuccess, triggerError, reset };
}
