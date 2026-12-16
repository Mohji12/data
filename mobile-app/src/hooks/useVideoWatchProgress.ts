import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { postVideoProgress } from '@/src/api/videos';

const HEARTBEAT_MS = 20_000;
const DELTA_PER_TICK = 20;

/** Accumulate watch time while the player screen is open and app is active. */
export function useVideoWatchProgress(videoId: number | null | undefined) {
  const positionRef = useRef(0);
  const lastTickRef = useRef(Date.now());

  useEffect(() => {
    if (!videoId || !Number.isFinite(videoId)) return;

    const sendProgress = (deltaSeconds: number) => {
      if (deltaSeconds <= 0) return;
      positionRef.current += deltaSeconds;
      void postVideoProgress(videoId, {
        delta_seconds: deltaSeconds,
        position_seconds: positionRef.current,
      }).catch(() => {});
    };

    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') {
        lastTickRef.current = Date.now();
        return;
      }
      sendProgress(DELTA_PER_TICK);
      lastTickRef.current = Date.now();
    }, HEARTBEAT_MS);

    return () => {
      clearInterval(interval);
      if (AppState.currentState === 'active') {
        const elapsed = Math.floor((Date.now() - lastTickRef.current) / 1000);
        if (elapsed >= 5) {
          sendProgress(Math.min(elapsed, 60));
        }
      }
    };
  }, [videoId]);
}