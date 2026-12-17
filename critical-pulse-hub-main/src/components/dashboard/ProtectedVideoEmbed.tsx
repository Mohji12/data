import { useEffect, useLayoutEffect, useRef, useCallback, useState } from 'react';
import { Maximize2, Minimize2, Play, Pause, Settings, Volume1, Volume2, VolumeX, ZoomIn, ZoomOut, Captions, CaptionsOff } from 'lucide-react';
import { resolvePublicUploadUrl } from '@/lib/apiBase';
import { apiClient } from '@/lib/apiClient';
import { useAuthStore } from '@/store/authStore';
import {
  buildVimeoPlayerEmbedUrl,
  buildYouTubeEmbedUrl,
  isDirectVideoFileUrl,
  parseVimeoPrivacyHash,
  parseVimeoVideoId,
  parseYouTubeVideoId,
  toEmbeddableVideoUrl,
} from '@/lib/videoUrl';

type Provider = 'vimeo' | 'youtube';

function detectProvider(rawUrl?: string | null): { provider: Provider; id: string } | null {
  const vimeoId = parseVimeoVideoId(rawUrl);
  if (vimeoId) return { provider: 'vimeo', id: vimeoId };
  const ytId = parseYouTubeVideoId(rawUrl);
  if (ytId) return { provider: 'youtube', id: ytId };
  return null;
}

type ProtectedVideoEmbedProps = {
  videoUrl?: string | null;
  title: string;
  /** When set, accumulate played seconds via POST /videos/{id}/progress. */
  videoId?: number | null;
  /** Resume playback from a saved position (continue watching). */
  initialPositionSeconds?: number | null;
};

function isIphone(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPod/.test(navigator.userAgent || '');
}

/** iPad, including iPadOS 13+ which reports a desktop Mac user agent. */
function isIpad(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad/.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

/** iPhone/iPad (incl. iPadOS desktop UA). iPhone cannot fullscreen a div/iframe. */
function isIosLike(): boolean {
  return isIphone() || isIpad();
}

function getFullscreenElement(): Element | null {
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
  };
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/**
 * Request fullscreen **synchronously** so Safari keeps the user-activation.
 * Safari (macOS) supports webkitRequestFullscreen on any element.
 * Safari (iOS) only supports webkitEnterFullscreen on <video> — callers must
 * skip this helper on iOS for iframes and use the CSS expanded view instead.
 * Returns true if a native request was started (may still reject asynchronously).
 */
function requestElementFullscreen(el: HTMLElement): boolean {
  // iPhone Safari only fullscreens a <video> element. iPad can fullscreen a div.
  if (isIphone()) return false;
  const anyEl = el as HTMLElement & {
    webkitRequestFullscreen?: () => void;
    msRequestFullscreen?: () => void;
  };
  try {
    if (anyEl.webkitRequestFullscreen) {
      // Safari — must be called first, synchronously, in the click handler.
      anyEl.webkitRequestFullscreen();
      return true;
    }
    if (anyEl.requestFullscreen) {
      void anyEl.requestFullscreen().catch(() => {
        /* async reject handled by toggleFullscreen fallback timer */
      });
      return true;
    }
    if (anyEl.msRequestFullscreen) {
      anyEl.msRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function exitDocumentFullscreen(): Promise<void> {
  const doc = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void;
    msExitFullscreen?: () => Promise<void> | void;
  };
  try {
    if (doc.exitFullscreen) {
      await doc.exitFullscreen();
      return;
    }
    if (doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
      return;
    }
    if (doc.msExitFullscreen) {
      await doc.msExitFullscreen();
    }
  } catch {
    /* ignore */
  }
}

/** Format seconds as M:SS or H:MM:SS. */
function formatTime(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const VIDEO_ZOOM_MIN = 1;
const VIDEO_ZOOM_MAX = 3;
const VIDEO_ZOOM_STEP = 0.2;

function touchPinchDistance(touches: React.TouchList | TouchList): number {
  if (touches.length < 2) return 0;
  const a = touches[0];
  const b = touches[1];
  const dx = a.clientX - b.clientX;
  const dy = a.clientY - b.clientY;
  return Math.hypot(dx, dy);
}

/** Block right-click context menus on the video page at all times. */
function useBlockRightClick() {
  useEffect(() => {
    const block = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      return false;
    };
    const blockSecondary = (e: MouseEvent) => {
      if (e.button === 2) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const opts = { capture: true };
    document.addEventListener('contextmenu', block, opts);
    document.addEventListener('mousedown', blockSecondary, opts);
    document.addEventListener('mouseup', blockSecondary, opts);
    document.addEventListener('auxclick', blockSecondary, opts);

    return () => {
      document.removeEventListener('contextmenu', block, opts);
      document.removeEventListener('mousedown', blockSecondary, opts);
      document.removeEventListener('mouseup', blockSecondary, opts);
      document.removeEventListener('auxclick', blockSecondary, opts);
    };
  }, []);
}

/**
 * Protected video player with custom controls overlay.
 *
 * A full-area overlay covers the iframe at ALL times (pointer-events never
 * toggled off). Playback, seeking, and fullscreen are handled via postMessage
 * to the Vimeo Player API / YouTube IFrame API.
 *
 * Custom controls rendered on the overlay:
 *  - Play/pause button
 *  - Seek bar (click + drag)
 *  - Time display (current / duration)
 *  - Quality settings
 *  - Playback speed settings
 *  - Fullscreen button
 *  - Keyboard: ← → = ±10s, Space = play/pause, F = fullscreen, +/- = zoom (fullscreen)
 */
export default function ProtectedVideoEmbed({
  videoUrl,
  title,
  videoId,
  initialPositionSeconds,
}: ProtectedVideoEmbedProps) {
  useBlockRightClick();

  const hostRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const volumeBarRef = useRef<HTMLDivElement>(null);
  const volumeControlRef = useRef<HTMLDivElement>(null);
  const isVolumeDraggingRef = useRef(false);
  const volumeLockUntilRef = useRef(0);
  const lastMuteToggleRef = useRef(0);
  const lastVolumeWheelRef = useRef(0);
  const volumeRef = useRef(1);
  const isMutedRef = useRef(false);
  const currentSpeedRef = useRef(1);
  const playerReadyRef = useRef(false);
  const lastVolumeRef = useRef(1);
  const isSeekingRef = useRef(false);
  /** After a committed seek, ignore stale getCurrentTime/timeupdate until the player catches up. */
  const pendingSeekTargetRef = useRef<number | null>(null);
  const pendingSeekUntilRef = useRef(0);
  /** Real renditions sorted high→low (excludes 'auto'), filled from getQualities. */
  const availableQualitiesRef = useRef<string[]>([]);
  /** Last time the player reported buffering (for quality step-up decisions). */
  const lastBufferAtRef = useRef(0);
  /** Last time we stepped quality back up (rate-limit upgrades). */
  const lastStepUpAtRef = useRef(0);
  /** Highest real rendition this video has — pinned at start; ladder recovers after stalls. */
  const pinnedQualityRef = useRef<string | null>(null);
  /** True once the max available rendition has been applied for this video. */
  const startQualityAppliedRef = useRef(false);
  const qualityRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchAnchorMsRef = useRef<number | null>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const isPlayingRef = useRef(false);
  const lastToggleAtRef = useRef(0);
  const pauseRetryRef = useRef(0);
  const lastPlaybackAckRef = useRef(Date.now());
  const playRetryTimerRef = useRef<number>(0);
  const userIntentRef = useRef<{ action: 'play' | 'pause'; at: number } | null>(null);
  const viewportExpandedRef = useRef(false);
  const overlayTouchRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const pinchZoomRef = useRef<{ dist: number; zoom: number } | null>(null);
  const panDragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const isExpandedRef = useRef(false);
  const videoZoomRef = useRef(1);
  const lastChromeToggleRef = useRef(0);
  const lastFullscreenToggleRef = useRef(0);
  const controlsPointerDownRef = useRef(false);
  const flushWatchProgressRef = useRef<(force?: boolean) => void>(() => {});
  const initialSeekAppliedRef = useRef(false);
  const applyInitialSeekOnceRef = useRef<() => void>(() => {});
  const iosLike = typeof navigator !== 'undefined' && isIosLike();
  const viewer = useAuthStore((s) => s.user);
  const copyrightNotice = [
    '© Dr Harish Critical Care Classes',
    'This video is protected by copyright',
    'Recording or sharing is not allowed',
    viewer?.name,
    viewer?.email,
  ]
    .filter(Boolean)
    .join('   ·   ');

  const VOLUME_STEP = 0.1;

  useEffect(() => {
    const id = window.setInterval(() => {
      setWmPos({
        x: 10 + Math.random() * 65,
        y: 15 + Math.random() * 60,
      });
    }, 9000);
    return () => window.clearInterval(id);
  }, []);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  
  const [qualities, setQualities] = useState<{ id: string; label: string }[]>([]);
  const [currentQuality, setCurrentQuality] = useState<string>('auto');
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [resumeHint, setResumeHint] = useState<string | null>(null);
  const currentQualityRef = useRef('auto');
  /** Once the user picks a quality from the menu, stop auto-selecting the max. */
  const userPickedQualityRef = useRef(false);
  const bufferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const [currentSpeed, setCurrentSpeed] = useState<number>(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [viewportExpanded, setViewportExpanded] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [controlsActivity, setControlsActivity] = useState(0);
  const [videoZoom, setVideoZoom] = useState(1);
  const [videoPan, setVideoPan] = useState({ x: 0, y: 0 });
  const [showNotice, setShowNotice] = useState(true);
  /** Roaming watermark position (percent) — updates so it can't be cropped out. */
  const [wmPos, setWmPos] = useState({ x: 25, y: 30 });
  /** Real subtitle/caption tracks reported by the provider (Vimeo getTextTracks). */
  const [subtitleTracks, setSubtitleTracks] = useState<
    { language?: string; kind?: string; label?: string; mode?: string }[]
  >([]);
  const [subtitlesOn, setSubtitlesOn] = useState(false);

  const isDirectVideo = isDirectVideoFileUrl(videoUrl);
  const detected = isDirectVideo ? null : detectProvider(videoUrl);
  const vimeoPlayerId = detected?.provider === 'vimeo' ? `vimeo-player-${detected.id}` : undefined;
  const vimeoPrivacyHash = detected?.provider === 'vimeo' ? parseVimeoPrivacyHash(videoUrl) : null;
  const directVideoSrc = isDirectVideo
    ? resolvePublicUploadUrl(videoUrl) || toEmbeddableVideoUrl(videoUrl)
    : null;
  const embedSrc = detected
    ? detected.provider === 'vimeo'
      ? buildVimeoPlayerEmbedUrl(detected.id, vimeoPlayerId, vimeoPrivacyHash)
      : buildYouTubeEmbedUrl(detected.id, window.location.origin)
    : isDirectVideo
      ? null
      : toEmbeddableVideoUrl(videoUrl);

  useEffect(() => {
    currentQualityRef.current = currentQuality;
  }, [currentQuality]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    viewportExpandedRef.current = viewportExpanded;
  }, [viewportExpanded]);

  useEffect(() => {
    videoZoomRef.current = videoZoom;
  }, [videoZoom]);

  const resetVideoZoom = useCallback(() => {
    setVideoZoom(1);
    setVideoPan({ x: 0, y: 0 });
    pinchZoomRef.current = null;
    panDragRef.current = null;
  }, []);

  const clampZoom = useCallback((value: number) => {
    return Math.min(VIDEO_ZOOM_MAX, Math.max(VIDEO_ZOOM_MIN, value));
  }, []);

  const adjustVideoZoom = useCallback(
    (delta: number) => {
      setVideoZoom((z) => {
        const next = clampZoom(Math.round((z + delta) * 100) / 100);
        if (next <= 1) setVideoPan({ x: 0, y: 0 });
        return next;
      });
    },
    [clampZoom],
  );

  // Hide the seek line and controls after 5s unless the user is using them.
  useEffect(() => {
    if (!controlsVisible) return;
    let timer = 0;
    const arm = () => {
      timer = window.setTimeout(() => {
        if (controlsPointerDownRef.current || isSeekingRef.current || isVolumeDraggingRef.current) {
          arm();
          return;
        }
        setControlsVisible(false);
      }, 5000);
    };
    arm();
    return () => window.clearTimeout(timer);
  }, [controlsVisible, controlsActivity]);

  useEffect(() => {
    isSeekingRef.current = isSeeking;
  }, [isSeeking]);

  // Persist played time while the video is actually playing (not on seek jumps).
  useEffect(() => {
    if (!videoId) return;

    const HEARTBEAT_MS = 15_000;

    const flush = (force = false) => {
      const anchor = watchAnchorMsRef.current;
      if (anchor == null) return;
      const elapsedMs = Date.now() - anchor;
      if (!force && elapsedMs < 1_000) return;
      const deltaSeconds = Math.min(30, Math.max(0, Math.round(elapsedMs / 1000)));
      watchAnchorMsRef.current = Date.now();
      if (deltaSeconds <= 0) return;
      const dur = durationRef.current > 0 ? durationRef.current : undefined;
      void apiClient(`/videos/${videoId}/progress`, {
        method: 'POST',
        body: JSON.stringify({
          delta_seconds: deltaSeconds,
          position_seconds: currentTimeRef.current,
          ...(dur != null ? { duration_seconds: dur } : {}),
        }),
      }).catch(() => {
        // Keep playback uninterrupted; next tick will retry remaining time.
      });
    };

    flushWatchProgressRef.current = flush;

    if (isPlaying) {
      if (watchAnchorMsRef.current == null) {
        watchAnchorMsRef.current = Date.now();
      }
      const intervalId = window.setInterval(() => flush(false), HEARTBEAT_MS);
      return () => {
        window.clearInterval(intervalId);
        flush(true);
      };
    }

    flush(true);
    watchAnchorMsRef.current = null;
    return undefined;
  }, [isPlaying, videoId]);

  useEffect(() => {
    return () => {
      flushWatchProgressRef.current(true);
    };
  }, []);

  useEffect(() => {
    setPlayerError(null);
    userPickedQualityRef.current = false;
    availableQualitiesRef.current = [];
    pinnedQualityRef.current = null;
    startQualityAppliedRef.current = false;
    setSubtitleTracks([]);
    setSubtitlesOn(false);
    lastBufferAtRef.current = 0;
    lastStepUpAtRef.current = 0;
    return () => {
      if (bufferTimerRef.current) {
        clearTimeout(bufferTimerRef.current);
        bufferTimerRef.current = null;
      }
      if (qualityRetryTimerRef.current) {
        clearTimeout(qualityRetryTimerRef.current);
        qualityRetryTimerRef.current = null;
      }
    };
  }, [videoUrl]);

  const postVimeo = useCallback((payload: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify(payload),
      'https://player.vimeo.com',
    );
  }, []);

  const postYouTube = useCallback((payload: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify(payload),
      'https://www.youtube.com',
    );
  }, []);

  const rebindVimeo = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe?.contentWindow) return;
    [
      'play',
      'pause',
      'timeupdate',
      'qualitychange',
      'playbackratechange',
      'volumechange',
      'fullscreenchange',
      'error',
      'bufferstart',
      'bufferend',
      'texttrackchange',
    ].forEach((evt) => {
      iframe.contentWindow?.postMessage(
        JSON.stringify({ method: 'addEventListener', value: evt }),
        'https://player.vimeo.com',
      );
    });
  }, []);

  const applySpeedToPlayer = useCallback(
    (speed: number) => {
      currentSpeedRef.current = speed;

      if (isDirectVideo) {
        const video = videoRef.current;
        if (video) video.playbackRate = speed;
        return;
      }

      if (!detected) return;

      if (detected.provider === 'vimeo') {
        postVimeo({ method: 'setPlaybackRate', value: speed });
      } else if (detected.provider === 'youtube') {
        postYouTube({ event: 'command', func: 'setPlaybackRate', args: [speed] });
      }
    },
    [detected, isDirectVideo, postVimeo, postYouTube],
  );

  const exitExpandedView = useCallback(async () => {
    resetVideoZoom();
    setViewportExpanded(false);
    setIsFullscreen(false);
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    if (getFullscreenElement()) {
      await exitDocumentFullscreen();
    }
  }, [resetVideoZoom]);

  /* ─── Fullscreen (native API on our container + mobile CSS fallback) ─── */
  /* Do NOT post requestFullscreen to Vimeo — postMessage loses user activation
     and the iframe throws: "API can only be initiated by a user gesture". */

  const enterCssExpandedView = useCallback(() => {
    setViewportExpanded(true);
    setIsFullscreen(true);
    // overflow:hidden on body makes iPad treat position:fixed as clipped to the page.
    document.documentElement.style.overflow = 'visible';
    document.body.style.overflow = 'visible';
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    const video = videoRef.current;

    if (viewportExpanded || getFullscreenElement()) {
      void exitExpandedView();
      return;
    }

    // iOS Safari: only <video> supports webkitEnterFullscreen, not divs/iframes.
    if (isDirectVideo && video) {
      const anyVideo = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
      if (typeof anyVideo.webkitEnterFullscreen === 'function') {
        try {
          anyVideo.webkitEnterFullscreen();
          setIsFullscreen(true);
          return;
        } catch {
          /* fall through to CSS expand */
        }
      }
    }

    // iPhone and iPad cannot reliably fullscreen an iframe. A native request
    // often leaves the picture and the lower half of the screen untappable.
    if (isIosLike()) {
      enterCssExpandedView();
      return;
    }

    // Must call synchronously — Safari drops user-activation across await/.then().
    if (container && requestElementFullscreen(container)) {
      // iPad often "succeeds" without actually covering the screen.
      window.setTimeout(() => {
        const fsEl = getFullscreenElement();
        const box = (fsEl ?? container).getBoundingClientRect();
        const fillsScreen = box.height >= window.innerHeight * 0.85 && box.width >= window.innerWidth * 0.85;
        if (!fsEl || fsEl !== container || !fillsScreen) {
          if (fsEl) void exitDocumentFullscreen();
          enterCssExpandedView();
        }
      }, 280);
      return;
    }

    // Fallback: CSS-based expanded view (iOS Safari for iframes, or any FS failure).
    enterCssExpandedView();
  }, [enterCssExpandedView, exitExpandedView, isDirectVideo, viewportExpanded]);

  /* ─── Play / Pause ─── */

  const commandPlayback = useCallback(
    (shouldPlay: boolean) => {
      userIntentRef.current = { action: shouldPlay ? 'play' : 'pause', at: Date.now() };
      if (!shouldPlay) {
        pauseRetryRef.current = 0;
        if (playRetryTimerRef.current) {
          window.clearTimeout(playRetryTimerRef.current);
          playRetryTimerRef.current = 0;
        }
      }
      isPlayingRef.current = shouldPlay;
      setIsPlaying(shouldPlay);
      if (shouldPlay) {
        setResumeHint(null);
      }

      if (isDirectVideo) {
        const video = videoRef.current;
        if (!video) return;
        if (shouldPlay) {
          video.currentTime = currentTimeRef.current || video.currentTime;
          void video.play().catch((err: unknown) => {
            const msg = String((err as { name?: string; message?: string })?.name || '')
              .concat(' ', String((err as { message?: string })?.message || ''))
              .toLowerCase();
            if (msg.includes('notallowed') || msg.includes('not allowed') || msg.includes('permission')) {
              return;
            }
            setPlayerError('Tap play again to start this video.');
          });
        } else {
          video.pause();
        }
        return;
      }

      const iframe = iframeRef.current;
      if (!iframe?.contentWindow || !detected) return;

      if (detected.provider === 'vimeo') {
        if (shouldPlay) {
          rebindVimeo();
          const resumeAt = currentTimeRef.current;
          if (resumeAt > 1) {
            postVimeo({ method: 'setCurrentTime', value: resumeAt });
          }
          const fireVimeoPlay = () => {
            postVimeo({ method: 'play' });
            const ackBefore = lastPlaybackAckRef.current;
            // One short retry still inside the user-gesture window. Later
            // retries outside that window trigger NotAllowedError overlays
            // (audio can continue while the picture is covered).
            playRetryTimerRef.current = window.setTimeout(() => {
              if (!isPlayingRef.current) return;
              if (lastPlaybackAckRef.current !== ackBefore) return;
              rebindVimeo();
              postVimeo({ method: 'getPaused' });
              postVimeo({ method: 'play' });
            }, 280);
          };
          // Play immediately; getQualities pins the highest available rendition.
          fireVimeoPlay();
        } else {
          postVimeo({ method: 'pause' });
          window.setTimeout(() => postVimeo({ method: 'getPaused' }), 200);
        }
      } else if (detected.provider === 'youtube') {
        postYouTube({
          event: 'command',
          func: shouldPlay ? 'playVideo' : 'pauseVideo',
          args: [],
        });
      }
    },
    [detected, isDirectVideo, postVimeo, postYouTube, rebindVimeo],
  );

  const togglePlayPause = useCallback(() => {
    const now = Date.now();
    // iPad fires touchend and a delayed click for one tap — ignore the second.
    if (now - lastToggleAtRef.current < 450) return;
    lastToggleAtRef.current = now;
    commandPlayback(!isPlayingRef.current);
  }, [commandPlayback]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && isPlayingRef.current) {
        commandPlayback(false);
        return;
      }
      if (!document.hidden && detected?.provider === 'vimeo') {
        rebindVimeo();
        postVimeo({ method: 'getPaused' });
        postVimeo({ method: 'getCurrentTime' });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [commandPlayback, detected, postVimeo, rebindVimeo]);

  /* ─── Volume / Mute ─── */

  const applyVolume = useCallback(
    (level: number) => {
      const clamped = Math.max(0, Math.min(1, level));
      volumeLockUntilRef.current = Date.now() + 900;
      volumeRef.current = clamped;
      isMutedRef.current = clamped === 0;
      setVolume(clamped);
      setIsMuted(clamped === 0);
      if (clamped > 0) lastVolumeRef.current = clamped;

      if (isDirectVideo) {
        const video = videoRef.current;
        if (video) {
          video.volume = clamped;
          video.muted = clamped === 0;
        }
        return;
      }

      const iframe = iframeRef.current;
      if (!iframe?.contentWindow || !detected) return;

      if (detected.provider === 'vimeo') {
        postVimeo({ method: 'setVolume', value: clamped });
      } else if (detected.provider === 'youtube') {
        if (clamped === 0) {
          postYouTube({ event: 'command', func: 'mute', args: [] });
        } else {
          postYouTube({ event: 'command', func: 'unMute', args: [] });
          postYouTube({ event: 'command', func: 'setVolume', args: [Math.round(clamped * 100)] });
        }
      }
    },
    [detected, isDirectVideo, postVimeo, postYouTube],
  );

  const adjustVolume = useCallback(
    (delta: number) => {
      const base = isMutedRef.current || volumeRef.current === 0 ? 0 : volumeRef.current;
      applyVolume(base + delta);
    },
    [applyVolume],
  );

  const calcVolumeFromMouse = useCallback(
    (clientX: number) => {
      const bar = volumeBarRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      applyVolume(pct);
    },
    [applyVolume],
  );

  const handleVolumePointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      isVolumeDraggingRef.current = true;
      volumeLockUntilRef.current = Date.now() + 900;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      calcVolumeFromMouse(e.clientX);

      const onMove = (ev: PointerEvent) => calcVolumeFromMouse(ev.clientX);
      const onUp = () => {
        isVolumeDraggingRef.current = false;
        volumeLockUntilRef.current = Date.now() + 400;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    },
    [calcVolumeFromMouse],
  );

  useEffect(() => {
    const el = volumeControlRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY === 0) return;
      const now = Date.now();
      if (now - lastVolumeWheelRef.current < 90) return;
      lastVolumeWheelRef.current = now;
      adjustVolume(e.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [adjustVolume]);

  const toggleMute = useCallback(() => {
    const now = Date.now();
    if (now - lastMuteToggleRef.current < 450) return;
    lastMuteToggleRef.current = now;
    if (isMutedRef.current || volumeRef.current === 0) {
      applyVolume(lastVolumeRef.current > 0 ? lastVolumeRef.current : 1);
    } else {
      applyVolume(0);
    }
  }, [applyVolume]);

  /* ─── Seek ─── */

  const clampSeekSeconds = useCallback(
    (seconds: number) => {
      const dur = durationRef.current > 0 ? durationRef.current : duration;
      return Math.max(0, Math.min(seconds, dur > 0 ? dur : Infinity));
    },
    [duration],
  );

  const shouldAcceptExternalTime = useCallback((next: number) => {
    if (isSeekingRef.current) return false;
    const target = pendingSeekTargetRef.current;
    if (target == null || Date.now() > pendingSeekUntilRef.current) {
      pendingSeekTargetRef.current = null;
      return true;
    }
    if (Math.abs(next - target) <= 1.5) {
      pendingSeekTargetRef.current = null;
      return true;
    }
    const ui = currentTimeRef.current;
    if (Math.abs(ui - target) <= 2 && Math.abs(next - target) > 2) {
      return false;
    }
    return true;
  }, []);

  const updateSeekUi = useCallback((seconds: number) => {
    const clamped = clampSeekSeconds(seconds);
    setCurrentTime(clamped);
    currentTimeRef.current = clamped;
    return clamped;
  }, [clampSeekSeconds]);

  const commitSeekToPlayer = useCallback(
    (seconds: number) => {
      const clamped = updateSeekUi(seconds);

      if (isDirectVideo) {
        const video = videoRef.current;
        if (video) {
          try {
            video.currentTime = clamped;
          } catch {
            /* iOS can throw if metadata not ready */
          }
        }
        return clamped;
      }

      const iframe = iframeRef.current;
      if (!iframe?.contentWindow || !detected) return clamped;

      pendingSeekTargetRef.current = clamped;
      pendingSeekUntilRef.current = Date.now() + 2500;

      if (detected.provider === 'vimeo') {
        postVimeo({ method: 'setCurrentTime', value: clamped });
      } else if (detected.provider === 'youtube') {
        postYouTube({ event: 'command', func: 'seekTo', args: [clamped, true] });
      }
      return clamped;
    },
    [detected, isDirectVideo, postVimeo, postYouTube, updateSeekUi],
  );

  const seekTo = useCallback(
    (seconds: number) => {
      commitSeekToPlayer(seconds);
    },
    [commitSeekToPlayer],
  );

  useEffect(() => {
    applyInitialSeekOnceRef.current = () => {
      if (initialSeekAppliedRef.current) return;
      const target = initialPositionSeconds;
      if (target == null || !Number.isFinite(target) || target <= 1) return;
      initialSeekAppliedRef.current = true;
      commitSeekToPlayer(target);
      setResumeHint(`Resuming from ${formatTime(target)}`);
    };
  }, [commitSeekToPlayer, initialPositionSeconds]);

  /* ─── Quality ─── */

  const setQuality = useCallback(
    (qualityId: string) => {
      const iframe = iframeRef.current;
      if (!iframe?.contentWindow || !detected) return;

      if (detected.provider === 'vimeo') {
        iframe.contentWindow.postMessage(
          JSON.stringify({ method: 'setQuality', value: qualityId }),
          'https://player.vimeo.com',
        );
      } else if (detected.provider === 'youtube') {
        iframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: [qualityId] }),
          'https://www.youtube.com',
        );
      }

      userPickedQualityRef.current = true;
      setCurrentQuality(qualityId);
      setShowQualityMenu(false);
    },
    [detected],
  );

  /* ─── Speed ─── */

  const setSpeed = useCallback(
    (speed: number) => {
      applySpeedToPlayer(speed);
      setCurrentSpeed(speed);
      setShowSpeedMenu(false);
    },
    [applySpeedToPlayer],
  );

  /* ─── Seek bar drag (pointer capture — reliable on iPhone) ─── */

  const endSeekGesture = useCallback(() => {
    isSeekingRef.current = false;
    setIsSeeking(false);
  }, []);

  const seekFromPageX = useCallback(
    (pageX: number) => {
      const bar = seekBarRef.current;
      const dur =
        durationRef.current > 0
          ? durationRef.current
          : isDirectVideo
            ? videoRef.current?.duration || 0
            : 0;
      if (!bar || !(dur > 0) || !Number.isFinite(dur) || !Number.isFinite(pageX)) return;
      const rect = bar.getBoundingClientRect();
      if (rect.width < 8) return;
      // pageX and rect.left + scrollX stay in the same space. iPhone pointer
      // clientX after capture is not, and that was slamming the line to the end.
      const left = rect.left + window.scrollX;
      const pct = Math.max(0, Math.min(1, (pageX - left) / rect.width));
      if (isSeekingRef.current) {
        updateSeekUi(pct * dur);
        return;
      }
      commitSeekToPlayer(pct * dur);
    },
    [commitSeekToPlayer, isDirectVideo, updateSeekUi],
  );

  const finishSeek = useCallback(() => {
    const target = currentTimeRef.current;
    endSeekGesture();
    commitSeekToPlayer(target);
  }, [commitSeekToPlayer, endSeekGesture]);

  const handleSeekPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // iPhone touch drags are handled by touch events. Pointer capture on
      // Safari reports coordinates that map to the end of the bar.
      if (e.pointerType === 'touch') return;
      e.stopPropagation();
      e.preventDefault();

      const target = e.currentTarget;
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        /* older Safari */
      }

      controlsPointerDownRef.current = true;
      isSeekingRef.current = true;
      setIsSeeking(true);
      setControlsVisible(true);
      seekFromPageX(e.pageX);

      const safetyId = window.setTimeout(() => {
        controlsPointerDownRef.current = false;
        finishSeek();
      }, 4000);

      const onMove = (ev: PointerEvent) => {
        if (ev.cancelable) ev.preventDefault();
        seekFromPageX(ev.pageX);
      };

      const onUp = (ev: PointerEvent) => {
        window.clearTimeout(safetyId);
        controlsPointerDownRef.current = false;
        try {
          if (target.hasPointerCapture?.(ev.pointerId)) {
            target.releasePointerCapture(ev.pointerId);
          }
        } catch {
          /* ignore */
        }
        finishSeek();
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
      };

      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    },
    [finishSeek, seekFromPageX],
  );

  const handleSeekTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const touch = e.touches[0];
      if (!touch) return;

      controlsPointerDownRef.current = true;
      isSeekingRef.current = true;
      setIsSeeking(true);
      setControlsVisible(true);
      seekFromPageX(touch.pageX);

      const safetyId = window.setTimeout(() => {
        controlsPointerDownRef.current = false;
        finishSeek();
      }, 4000);

      const onMove = (ev: TouchEvent) => {
        const next = ev.touches[0];
        if (!next) return;
        if (ev.cancelable) ev.preventDefault();
        seekFromPageX(next.pageX);
      };
      const onEnd = () => {
        window.clearTimeout(safetyId);
        controlsPointerDownRef.current = false;
        finishSeek();
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onEnd);
        document.removeEventListener('touchcancel', onEnd);
      };

      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onEnd);
      document.addEventListener('touchcancel', onEnd);
    },
    [finishSeek, seekFromPageX],
  );

  /* ─── PostMessage listener: play/pause state + time updates ─── */

  useEffect(() => {
    const iframe = iframeRef.current;

    const handleMessage = (e: MessageEvent) => {
      /* ---------- Vimeo ---------- */
      if (e.origin === 'https://player.vimeo.com') {
        let data: Record<string, unknown>;
        try {
          data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        } catch {
          return;
        }

        if (data.event === 'error') {
          const ed = data.data as { message?: string; name?: string } | undefined;
          const name = (ed?.name || '').toLowerCase();
          const message = (ed?.message || '').trim();
          const lower = `${name} ${message}`.toLowerCase();
          // Transient: play/volume/fullscreen without user activation, or browser
          // NotAllowedError — audio can keep running; do not blank the picture.
          if (
            lower.includes('user-initiated') ||
            lower.includes('user gesture') ||
            lower.includes('not called from a user') ||
            lower.includes('notallowed') ||
            lower.includes('not allowed by the user agent') ||
            lower.includes('user denied permission') ||
            lower.includes('play() request was interrupted') ||
            lower.includes('the play method is not allowed') ||
            (lower.includes('permission') && !lower.includes('privacy'))
          ) {
            return;
          }
          if (name.includes('privacy') || lower.includes('privacy')) {
            setPlayerError(
              'This video is blocked by Vimeo privacy settings. An admin must allow this website domain under Vimeo → Video → Embed → Domains, and the video link in Admin must include the privacy hash (?h=…) for unlisted videos.',
            );
          } else if (lower.includes('not found') || name.includes('notfound')) {
            setPlayerError('This Vimeo video was not found or has been removed. Ask admin to update the video link.');
          } else if (isPlayingRef.current || Date.now() - lastPlaybackAckRef.current < 4000) {
            // Playback already progressing — keep the picture, ignore stale errors.
            return;
          } else {
            setPlayerError(message || 'This video could not be played.');
          }
        }

        if (data.event === 'bufferstart') {
          lastBufferAtRef.current = Date.now();
          if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
          // Wait longer before dropping quality — short stalls are normal on mobile.
          bufferTimerRef.current = setTimeout(() => {
            // Step down to the next-lower real rendition ('auto' is not offered).
            const list = availableQualitiesRef.current;
            const idx = list.indexOf(currentQualityRef.current);
            // idx === -1 ('auto'/unknown) → drop straight to the lowest so a
            // stalling stream recovers fast; the ladder steps back up later.
            // idx === last → already lowest, nothing lower to try.
            const lower =
              idx === -1
                ? list[list.length - 1]
                : idx < list.length - 1
                  ? list[idx + 1]
                  : undefined;
            if (lower && lower !== currentQualityRef.current) {
              iframe?.contentWindow?.postMessage(
                JSON.stringify({ method: 'setQuality', value: lower }),
                'https://player.vimeo.com',
              );
              setCurrentQuality(lower);
            }
          }, 3500);
        }

        if (data.event === 'bufferend' || data.event === 'play') {
          if (bufferTimerRef.current) {
            clearTimeout(bufferTimerRef.current);
            bufferTimerRef.current = null;
          }
          if (data.event === 'play') {
            setPlayerError(null);
          }
        }

        // When Vimeo is ready, subscribe to events
        if (data.event === 'ready' && iframe?.contentWindow) {
          playerReadyRef.current = true;
          setPlayerError(null);
          applyInitialSeekOnceRef.current();
          ['play', 'pause', 'timeupdate', 'qualitychange', 'playbackratechange', 'volumechange', 'fullscreenchange', 'error', 'bufferstart', 'bufferend', 'texttrackchange'].forEach((evt) => {
            iframe.contentWindow?.postMessage(
              JSON.stringify({ method: 'addEventListener', value: evt }),
              'https://player.vimeo.com',
            );
          });
          // Request duration and qualities (max rendition is pinned on getQualities)
          iframe.contentWindow?.postMessage(
            JSON.stringify({ method: 'getDuration' }),
            'https://player.vimeo.com',
          );
          iframe.contentWindow?.postMessage(
            JSON.stringify({ method: 'getCurrentTime' }),
            'https://player.vimeo.com',
          );
          iframe.contentWindow?.postMessage(
            JSON.stringify({ method: 'getQualities' }),
            'https://player.vimeo.com',
          );
          iframe.contentWindow?.postMessage(
            JSON.stringify({ method: 'getTextTracks' }),
            'https://player.vimeo.com',
          );
          if (currentSpeedRef.current !== 1) {
            iframe.contentWindow.postMessage(
              JSON.stringify({ method: 'setPlaybackRate', value: currentSpeedRef.current }),
              'https://player.vimeo.com',
            );
          }
        }

        if (data.event === 'timeupdate') {
          lastPlaybackAckRef.current = Date.now();
          setPlayerError((prev) => (prev ? null : prev));
          // Adaptive step-up: after ~5s of clean playback, try the next-higher
          // rendition until the max (only when the user didn't pick manually).
          const now = Date.now();
          if (
            !userPickedQualityRef.current &&
            now - lastBufferAtRef.current > 5_000 &&
            now - lastStepUpAtRef.current > 8_000
          ) {
            const list = availableQualitiesRef.current;
            const idx = list.indexOf(currentQualityRef.current);
            if (idx > 0) {
              lastStepUpAtRef.current = now;
              iframe?.contentWindow?.postMessage(
                JSON.stringify({ method: 'setQuality', value: list[idx - 1] }),
                'https://player.vimeo.com',
              );
            }
          }
          const td = data.data as Record<string, number> | undefined;
          if (td) {
            if (typeof td.seconds === 'number' && shouldAcceptExternalTime(td.seconds)) {
              setCurrentTime(td.seconds);
              currentTimeRef.current = td.seconds;
            }
            if (typeof td.duration === 'number' && td.duration > 0) {
              setDuration((prev) => Math.max(prev, td.duration));
            }
          }
        }

        if (data.method === 'getCurrentTime') {
          const t = data.value as number;
          if (typeof t === 'number' && shouldAcceptExternalTime(t)) {
            setCurrentTime(t);
            currentTimeRef.current = t;
          }
        }

        if (data.method === 'getDuration') {
          const d = data.value as number;
          if (typeof d === 'number' && d > 0) {
            setDuration((prev) => Math.max(prev, d));
          }
        }

        if (data.method === 'getQualities' && Array.isArray(data.value)) {
          const vimeoQualities = data.value as { id: string; label: string; active?: boolean }[];
          // 'auto' is hidden from the menu — the ladder only steps through real renditions.
          const realQualities = vimeoQualities.filter((q) => q.id && q.id !== 'auto');
          setQualities(realQualities);
          // Highest rendition this video actually has — the ceiling the
          // quality ladder steps up toward (a fixed '1080p' errors when absent).
          const best = realQualities
            .slice()
            .sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0))[0];
          availableQualitiesRef.current = realQualities
            .map((q) => q.id)
            .sort((a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0));
          if (best && !userPickedQualityRef.current) {
            pinnedQualityRef.current = best.id;
            // Always open at the highest rendition this video actually has.
            if (!startQualityAppliedRef.current) {
              startQualityAppliedRef.current = true;
              iframe?.contentWindow?.postMessage(
                JSON.stringify({ method: 'setQuality', value: best.id }),
                'https://player.vimeo.com',
              );
              setCurrentQuality(best.id);
            }
          } else {
            const active = vimeoQualities.find((q) => q.active);
            if (active) setCurrentQuality(active.id);
          }
          // If Vimeo only reported 'auto' (rendition list not ready yet),
          // ask again shortly — otherwise the start quality never lands.
          if (realQualities.length === 0 && !userPickedQualityRef.current) {
            if (qualityRetryTimerRef.current) clearTimeout(qualityRetryTimerRef.current);
            qualityRetryTimerRef.current = setTimeout(() => {
              iframe?.contentWindow?.postMessage(
                JSON.stringify({ method: 'getQualities' }),
                'https://player.vimeo.com',
              );
            }, 1500);
          }
        }

        if (data.method === 'getTextTracks' && Array.isArray(data.value)) {
          setSubtitleTracks(
            data.value as { language?: string; kind?: string; label?: string; mode?: string }[],
          );
        }

        if (data.event === 'texttrackchange') {
          const td = data.data as { mode?: string } | undefined;
          if (td?.mode) setSubtitlesOn(td.mode === 'showing');
        }

        if (data.event === 'qualitychange') {
          const qd = data.data as { quality?: string } | undefined;
          if (qd?.quality) setCurrentQuality(qd.quality);
        }

        if (data.event === 'playbackratechange') {
          const rd = data.data as { playbackRate?: number } | undefined;
          if (rd?.playbackRate) setCurrentSpeed(rd.playbackRate);
        }

        if (data.event === 'volumechange') {
          if (Date.now() < volumeLockUntilRef.current || isVolumeDraggingRef.current) return;
          const vd = data.data as { volume?: number; muted?: boolean } | undefined;
          if (!vd || typeof vd.volume !== 'number') return;
          const muted = typeof vd.muted === 'boolean' ? vd.muted : vd.volume === 0;
          isMutedRef.current = muted;
          setIsMuted(muted);
          if (!muted) {
            volumeRef.current = vd.volume;
            setVolume(vd.volume);
            if (vd.volume > 0) lastVolumeRef.current = vd.volume;
          }
        }

        if (data.method === 'getPaused') {
          const paused = data.value === true;
          const intent = userIntentRef.current;
          if (
            intent?.action === 'pause' &&
            !paused &&
            Date.now() - intent.at < 2000 &&
            pauseRetryRef.current < 2
          ) {
            pauseRetryRef.current += 1;
            iframe?.contentWindow?.postMessage(
              JSON.stringify({ method: 'pause' }),
              'https://player.vimeo.com',
            );
            return;
          }
          if (intent && Date.now() - intent.at < 800 && (intent.action === 'pause') !== paused) {
            return;
          }
          isPlayingRef.current = !paused;
          setIsPlaying(!paused);
        }

        if (data.event === 'play' || data.event === 'pause') {
          if (data.event === 'play') lastPlaybackAckRef.current = Date.now();
          const wantPlay = data.event === 'play';
          const intent = userIntentRef.current;
          // A second tap used to flip play right after pause. Ignore that echo.
          if (intent && Date.now() - intent.at < 800 && (intent.action === 'play') !== wantPlay) {
            return;
          }
          isPlayingRef.current = wantPlay;
          setIsPlaying(wantPlay);
        }
      }

      /* ---------- YouTube ---------- */
      if (e.origin === 'https://www.youtube.com') {
        let data: Record<string, unknown>;
        try {
          data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        } catch {
          return;
        }

        if (data.event === 'onReady') {
          playerReadyRef.current = true;
          applyInitialSeekOnceRef.current();
          iframe?.contentWindow?.postMessage(
            JSON.stringify({ event: 'listening', id: iframe?.id || '' }),
            'https://www.youtube.com',
          );
          if (currentSpeedRef.current !== 1) {
            iframe?.contentWindow?.postMessage(
              JSON.stringify({
                event: 'command',
                func: 'setPlaybackRate',
                args: [currentSpeedRef.current],
              }),
              'https://www.youtube.com',
            );
          }
        }

        // YouTube periodically sends infoDelivery with playerState, currentTime, duration
        if (data.event === 'infoDelivery') {
          const info = data.info as Record<string, any> | undefined;
          if (info) {
            if (typeof info.currentTime === 'number' && shouldAcceptExternalTime(info.currentTime)) {
              setCurrentTime(info.currentTime);
              currentTimeRef.current = info.currentTime;
            }
            if (typeof info.duration === 'number' && info.duration > 0) {
              setDuration((prev) => Math.max(prev, info.duration));
            }
            if (typeof info.playerState === 'number') {
              const wantPlay = info.playerState === 1;
              const intent = userIntentRef.current;
              if (
                intent?.action === 'pause' &&
                wantPlay &&
                Date.now() - intent.at < 2000 &&
                pauseRetryRef.current < 2
              ) {
                pauseRetryRef.current += 1;
                iframe?.contentWindow?.postMessage(
                  JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
                  'https://www.youtube.com',
                );
              } else if (!(intent && Date.now() - intent.at < 800 && (intent.action === 'play') !== wantPlay)) {
                isPlayingRef.current = wantPlay;
                setIsPlaying(wantPlay);
              }
            }
            if (info.availableQualityLevels && Array.isArray(info.availableQualityLevels)) {
              setQualities(
                info.availableQualityLevels.map((q: string) => ({ id: q, label: q === 'highres' ? 'High Res' : q === 'hd1080' ? '1080p' : q === 'hd720' ? '720p' : q === 'large' ? '480p' : q === 'medium' ? '360p' : q === 'small' ? '240p' : q === 'tiny' ? '144p' : q === 'auto' ? 'Auto' : q })).filter((q: { id: string }) => q.id !== 'auto')
              );
            }
            if (info.playbackQuality) {
              setCurrentQuality(info.playbackQuality);
            }
            if (info.playbackRate) {
              setCurrentSpeed(info.playbackRate);
            }
            if (Date.now() >= volumeLockUntilRef.current && !isVolumeDraggingRef.current) {
              if (typeof info.muted === 'boolean') {
                isMutedRef.current = info.muted;
                setIsMuted(info.muted);
              }
              if (typeof info.volume === 'number' && info.muted !== true) {
                const vol = info.volume / 100;
                volumeRef.current = vol;
                setVolume(vol);
                if (vol > 0) lastVolumeRef.current = vol;
              }
            }
          }
        }

        if (data.event === 'onStateChange') {
          const wantPlay = data.info === 1;
          const intent = userIntentRef.current;
          if (!(intent && Date.now() - intent.at < 800 && (intent.action === 'play') !== wantPlay)) {
            isPlayingRef.current = wantPlay;
            setIsPlaying(wantPlay);
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [currentSpeed, shouldAcceptExternalTime]);

  /* Poll playback position — timeupdate postMessage can stop after long playback without api=1 */
  useEffect(() => {
    if (isDirectVideo || !detected) return;

    const poll = () => {
      if (!playerReadyRef.current || isSeekingRef.current) return;
      if (pendingSeekTargetRef.current != null && Date.now() < pendingSeekUntilRef.current) return;
      if (detected.provider === 'vimeo') {
        postVimeo({ method: 'getCurrentTime' });
        postVimeo({ method: 'getDuration' });
        postVimeo({ method: 'getPaused' });
      } else if (detected.provider === 'youtube') {
        postYouTube({ event: 'command', func: 'getCurrentTime', args: [] });
        postYouTube({ event: 'command', func: 'getDuration', args: [] });
      }
    };

    poll();
    // Prefer Vimeo timeupdate; poll lightly so the iframe is not flooded.
    const id = window.setInterval(poll, isPlaying ? 1000 : 2000);
    return () => window.clearInterval(id);
  }, [detected, isDirectVideo, isPlaying, embedSrc, postVimeo, postYouTube]);

  /* ─── YouTube: start listening for player events on iframe load ─── */

  useEffect(() => {
    playerReadyRef.current = false;
    pendingSeekTargetRef.current = null;
    pendingSeekUntilRef.current = 0;
    initialSeekAppliedRef.current = false;
    const resumeAt =
      initialPositionSeconds != null &&
      Number.isFinite(initialPositionSeconds) &&
      initialPositionSeconds > 1
        ? initialPositionSeconds
        : 0;
    setCurrentTime(resumeAt);
    currentTimeRef.current = resumeAt;
    setDuration(0);
    setIsPlaying(false);
    setResumeHint(resumeAt > 1 ? `Resuming from ${formatTime(resumeAt)}` : null);
  }, [embedSrc, directVideoSrc, initialPositionSeconds]);

  useEffect(() => {
    currentSpeedRef.current = currentSpeed;
  }, [currentSpeed]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || detected?.provider !== 'youtube') return;

    const onLoad = () => {
      iframe.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: iframe.id || '' }),
        'https://www.youtube.com',
      );
    };

    iframe.addEventListener('load', onLoad);
    return () => iframe.removeEventListener('load', onLoad);
  }, [embedSrc, detected]);

  /* ─── HTML5 video: sync state from native element ─── */

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isDirectVideo) return;

    const onLoadedMetadata = () => {
      setDuration(video.duration || 0);
      video.playbackRate = currentSpeedRef.current;
      applyInitialSeekOnceRef.current();
    };
    const onTimeUpdate = () => {
      if (!isSeeking) setCurrentTime(video.currentTime);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onVolumeChange = () => {
      if (Date.now() < volumeLockUntilRef.current || isVolumeDraggingRef.current) return;
      const muted = video.muted || video.volume === 0;
      isMutedRef.current = muted;
      setIsMuted(muted);
      if (!video.muted) {
        volumeRef.current = video.volume;
        setVolume(video.volume);
        if (video.volume > 0) lastVolumeRef.current = video.volume;
      }
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('volumechange', onVolumeChange);

    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('volumechange', onVolumeChange);
    };
  }, [directVideoSrc, isDirectVideo, isSeeking]);

  /* ─── Fullscreen interception + keyboard shortcuts ─── */

  useEffect(() => {
    const handleFullscreenChange = () => {
      const fsEl = getFullscreenElement();
      const iframe = iframeRef.current;
      const container = containerRef.current;
      const active = !!fsEl || viewportExpanded;
      setIsFullscreen(active);

      // If the provider iframe somehow enters FS, exit and use CSS expanded view.
      if (fsEl && iframe && (fsEl === iframe || iframe.contains(fsEl))) {
        void exitDocumentFullscreen().then(() => {
          setViewportExpanded(true);
          setIsFullscreen(true);
          document.body.style.overflow = 'hidden';
        });
        return;
      }
      if (!fsEl && !viewportExpanded) {
        setIsFullscreen(false);
        document.body.style.overflow = '';
      } else {
        setIsFullscreen(!!fsEl || viewportExpanded);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.body.style.overflow = '';
    };
  }, [viewportExpanded]);

  useEffect(() => {
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  /* iOS: position:fixed inside overflow:hidden ancestors breaks touch/layout — temporarily unlock. */
  useLayoutEffect(() => {
    if (!viewportExpanded) return;
    const unlocked: { el: HTMLElement; overflow: string }[] = [];
    let node: HTMLElement | null = hostRef.current?.parentElement ?? null;
    while (node && node !== document.documentElement) {
      const cs = window.getComputedStyle(node);
      if (
        cs.overflow === 'hidden' ||
        cs.overflowY === 'hidden' ||
        cs.overflowX === 'hidden' ||
        cs.overflow === 'clip' ||
        cs.overflowY === 'clip'
      ) {
        unlocked.push({ el: node, overflow: node.style.overflow });
        node.style.overflow = 'visible';
      }
      node = node.parentElement;
    }
    return () => {
      unlocked.forEach(({ el, overflow }) => {
        el.style.overflow = overflow;
      });
    };
  }, [viewportExpanded]);

  /* Keep the player over its slot, and cover the iPad screen when maximized. */
  useLayoutEffect(() => {
    const host = hostRef.current;
    const el = containerRef.current;
    if (!host || !el) return;

    const place = () => {
      const fs = getFullscreenElement();
      if (fs === el) {
        el.style.position = 'absolute';
        el.style.inset = '0';
        el.style.top = '0';
        el.style.left = '0';
        el.style.width = '100%';
        el.style.height = '100%';
        el.style.zIndex = '500';
        return;
      }
      if (viewportExpandedRef.current) {
        const vv = window.visualViewport;
        el.style.position = 'fixed';
        el.style.top = `${vv?.offsetTop ?? 0}px`;
        el.style.left = `${vv?.offsetLeft ?? 0}px`;
        el.style.width = `${vv?.width ?? window.innerWidth}px`;
        el.style.height = `${vv?.height ?? window.innerHeight}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.zIndex = '500';
        el.style.margin = '0';
        return;
      }
      // Stay inside the video slot. A fixed layer on iPhone/iPad is offset from
      // the picture, so taps below the middle never reach the player.
      el.style.position = 'absolute';
      el.style.top = '0';
      el.style.left = '0';
      el.style.right = '0';
      el.style.bottom = '0';
      el.style.width = '100%';
      el.style.height = '100%';
      el.style.zIndex = '1';
      el.style.margin = '0';
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(host);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);

    const blockScroll = (event: Event) => {
      if (!viewportExpandedRef.current) return;
      const target = event.target as Node | null;
      if (target && el.contains(target)) return;
      event.preventDefault();
    };
    document.addEventListener('touchmove', blockScroll, { passive: false });
    document.addEventListener('wheel', blockScroll, { passive: false });

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      document.removeEventListener('touchmove', blockScroll);
      document.removeEventListener('wheel', blockScroll);
    };
  }, [viewportExpanded, isFullscreen]);

  /* Sync native <video> webkit fullscreen on iOS. */
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isDirectVideo) return;

    const onBegin = () => setIsFullscreen(true);
    const onEnd = () => {
      resetVideoZoom();
      setIsFullscreen(false);
      setViewportExpanded(false);
      document.body.style.overflow = '';
    };
    video.addEventListener('webkitbeginfullscreen', onBegin);
    video.addEventListener('webkitendfullscreen', onEnd);
    return () => {
      video.removeEventListener('webkitbeginfullscreen', onBegin);
      video.removeEventListener('webkitendfullscreen', onEnd);
    };
  }, [isDirectVideo, directVideoSrc, resetVideoZoom]);

  useEffect(() => {
    isExpandedRef.current = isFullscreen || viewportExpanded;
    if (!isFullscreen && !viewportExpanded) {
      resetVideoZoom();
    }
  }, [isFullscreen, viewportExpanded, resetVideoZoom]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (!isExpandedRef.current) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? VIDEO_ZOOM_STEP : -VIDEO_ZOOM_STEP;
      adjustVideoZoom(delta);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [adjustVideoZoom]);

  /* ─── Keyboard: ← → seek, Space play/pause, F fullscreen ─── */

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (isExpandedRef.current && (e.key === '+' || e.key === '=' || e.key === '-')) {
        e.preventDefault();
        if (e.key === '-') adjustVideoZoom(-VIDEO_ZOOM_STEP);
        else adjustVideoZoom(VIDEO_ZOOM_STEP);
        return;
      }

      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault();
          seekTo(currentTime + 10);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          seekTo(Math.max(0, currentTime - 10));
          break;
        case ' ':
        case 'k':
        case 'K':
          e.preventDefault();
          togglePlayPause();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          toggleMute();
          break;
        case 'ArrowUp':
          e.preventDefault();
          adjustVolume(VOLUME_STEP);
          break;
        case 'ArrowDown':
          e.preventDefault();
          adjustVolume(-VOLUME_STEP);
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [currentTime, seekTo, togglePlayPause, toggleFullscreen, toggleMute, adjustVolume, adjustVideoZoom]);

  /* ─── No video fallback ─── */

  if (!embedSrc && !directVideoSrc) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[280px] text-chalk font-mono text-sm">
        No video link configured.
      </div>
    );
  }

  /* ─── Click: play/pause immediately (must stay in user-gesture stack for Vimeo).
       Double-click: fullscreen via native dblclick (no delayed play). ─── */

  const dismissOverlayMenus = () => {
    if (showQualityMenu) {
      setShowQualityMenu(false);
      return true;
    }
    if (showSpeedMenu) {
      setShowSpeedMenu(false);
      return true;
    }
    return false;
  };

  const toggleControlsChrome = () => {
    const now = Date.now();
    // One tap fires touchend and a delayed click. Ignore the second.
    if (now - lastChromeToggleRef.current < 450) return;
    lastChromeToggleRef.current = now;
    setControlsVisible((visible) => !visible);
  };

  const isExpanded = isFullscreen || viewportExpanded;
  isExpandedRef.current = isExpanded;

  const handleOverlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dismissOverlayMenus()) return;
    toggleControlsChrome();
  };

  const handleOverlayTouchStart = (e: React.TouchEvent) => {
    const expanded = isExpandedRef.current;
    if (expanded && e.touches.length >= 2) {
      const dist = touchPinchDistance(e.touches);
      if (dist > 0) {
        pinchZoomRef.current = { dist, zoom: videoZoomRef.current };
        panDragRef.current = null;
        overlayTouchRef.current = null;
      }
      return;
    }
    if (expanded && videoZoomRef.current > 1 && e.touches.length === 1) {
      const t = e.touches[0];
      panDragRef.current = {
        x: t.clientX,
        y: t.clientY,
        panX: videoPan.x,
        panY: videoPan.y,
      };
      overlayTouchRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (!t) return;
    overlayTouchRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };

  const handleOverlayTouchMove = (e: React.TouchEvent) => {
    if (!isExpandedRef.current) return;
    if (e.touches.length >= 2 && pinchZoomRef.current) {
      e.preventDefault();
      const dist = touchPinchDistance(e.touches);
      if (dist <= 0) return;
      const ratio = dist / pinchZoomRef.current.dist;
      const next = Math.min(
        VIDEO_ZOOM_MAX,
        Math.max(VIDEO_ZOOM_MIN, Math.round(pinchZoomRef.current.zoom * ratio * 100) / 100),
      );
      setVideoZoom(next);
      if (next <= 1) setVideoPan({ x: 0, y: 0 });
      return;
    }
    if (panDragRef.current && e.touches.length === 1 && videoZoomRef.current > 1) {
      e.preventDefault();
      const t = e.touches[0];
      setVideoPan({
        x: panDragRef.current.panX + (t.clientX - panDragRef.current.x),
        y: panDragRef.current.panY + (t.clientY - panDragRef.current.y),
      });
    }
  };

  const handleOverlayTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (pinchZoomRef.current && e.touches.length < 2) {
      pinchZoomRef.current = null;
    }
    if (panDragRef.current && e.touches.length === 0) {
      panDragRef.current = null;
    }
    const start = overlayTouchRef.current;
    overlayTouchRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = Math.abs(t.clientX - start.x);
    const dy = Math.abs(t.clientY - start.y);
    // Finger moved → treat as scroll/gesture, not a tap.
    if (dx > 14 || dy > 14) return;
    if (Date.now() - start.t > 450) return;
    if (dismissOverlayMenus()) return;
    toggleControlsChrome();
  };

  const handleOverlayDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    // Double-tap zooms on iPhone/iPad and was restarting playback. Use the maximize button.
    if (iosLike) return;
    toggleFullscreen();
    if (isDirectVideo) {
      void videoRef.current?.play();
      return;
    }
    if (detected?.provider === 'vimeo') {
      postVimeo({ method: 'play' });
    } else if (detected?.provider === 'youtube') {
      postYouTube({ event: 'command', func: 'playVideo', args: [] });
    }
  };

  const progress = duration ? (currentTime / duration) * 100 : 0;

  const player = (
    <div
      ref={containerRef}
      className={`
        video-player-shell relative h-full w-full bg-black overflow-hidden select-none group
        touch-manipulation [-webkit-touch-callout:none] [-webkit-user-select:none]
        ${isExpanded
          ? 'fixed z-[500] max-w-none max-h-none rounded-none aspect-auto min-h-0 touch-none overscroll-none'
          : 'min-h-[220px] sm:min-h-[280px] rounded'}
      `}
      style={
        isExpanded
          ? {
              paddingTop: 'env(safe-area-inset-top)',
              paddingBottom: 'env(safe-area-inset-bottom)',
              paddingLeft: 'env(safe-area-inset-left)',
              paddingRight: 'env(safe-area-inset-right)',
              overscrollBehavior: 'none',
            }
          : { WebkitUserSelect: 'none', userSelect: 'none' }
      }
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="absolute inset-0 overflow-hidden bg-black">
        <div
          className="absolute inset-0 h-full w-full will-change-transform"
          style={{
            transform: `translate3d(${videoPan.x}px, ${videoPan.y}px, 0) scale(${videoZoom})`,
            transformOrigin: 'center center',
          }}
        >
          {isDirectVideo ? (
            <video
              ref={videoRef}
              src={directVideoSrc ?? undefined}
              title={title}
              className="absolute inset-0 h-full w-full border-0 object-contain bg-black pointer-events-none"
              playsInline
              preload="auto"
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onPlaying={() => setPlayerError(null)}
              onError={() => {
                setPlayerError(
                  'This video file could not be loaded. The file may be missing or the link may be incorrect.',
                );
              }}
            />
          ) : embedSrc ? (
            <iframe
              ref={iframeRef}
              id={vimeoPlayerId}
              src={embedSrc}
              title={title}
              className="absolute inset-0 h-full w-full border-0 pointer-events-none"
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-black p-6 text-center">
              <div className="max-w-md">
                <p className="text-white font-display font-bold mb-2">Video unavailable</p>
                <p className="text-white/80 text-sm font-sans">
                  No playable video URL was provided for this lesson.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Forensic watermark — screenshots can't be blocked, but every capture
          carries the viewer's identity so leaks are traceable. */}
      {(viewer?.email || viewer?.name) && (
        <div
          className="absolute z-30 pointer-events-none select-none transition-all duration-1000 ease-in-out"
          style={{ left: `${wmPos.x}%`, top: `${wmPos.y}%` }}
          aria-hidden="true"
        >
          <span className="font-mono text-[11px] sm:text-xs text-white/30 whitespace-nowrap -rotate-12 inline-block">
            {viewer?.name} · {viewer?.email}
          </span>
        </div>
      )}

      {playerError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 p-6 text-center pointer-events-none">
          <div className="max-w-md">
            <p className="text-white font-display font-bold mb-2">Video unavailable</p>
            <p className="text-white/80 text-sm font-sans">{playerError}</p>
          </div>
        </div>
      )}

      {resumeHint && !playerError && (
        <div className="absolute top-3 left-1/2 z-30 -translate-x-1/2 pointer-events-none">
          <span className="rounded-sm bg-black/75 px-3 py-1.5 font-mono text-[11px] text-white/90">
            {resumeHint}
          </span>
        </div>
      )}

      {/* Full-area overlay — blocks iframe gestures; tap vs scroll aware on iPhone.
          A faint background is required or iPhone skips hit-testing a clear layer. */}
      <div
        className="absolute inset-0 z-10 h-full w-full cursor-pointer touch-manipulation bg-black/[0.012] [transform:translate3d(0,0,0)]"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onClick={handleOverlayClick}
        onDoubleClick={iosLike ? undefined : handleOverlayDoubleClick}
        onTouchStart={handleOverlayTouchStart}
        onTouchMove={handleOverlayTouchMove}
        onTouchEnd={handleOverlayTouchEnd}
        onDragStart={(e) => e.preventDefault()}
      />

      {/* iPhone ignores `bottom` on this bar and leaves it in the middle.
          A full-size column with justify-end keeps the bar on the bottom edge. */}
      <div className="pointer-events-none absolute top-0 right-0 bottom-0 left-0 z-20 flex h-full w-full flex-col justify-end">
      {/* ─── Custom controls bar ─── */}
      <div
        data-open={controlsVisible ? 'true' : 'false'}
        className={`
          player-chrome relative mt-auto w-full max-w-full shrink-0 pointer-events-none
          bg-gradient-to-t from-black/80 via-black/40 to-transparent
          pt-2 px-2
          transition-opacity duration-300 ease-in-out
          ${controlsVisible ? 'opacity-100' : 'opacity-0'}
        `}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          controlsPointerDownRef.current = true;
          setControlsActivity((n) => n + 1);
        }}
        onPointerUp={() => {
          controlsPointerDownRef.current = false;
        }}
        onPointerCancel={() => {
          controlsPointerDownRef.current = false;
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        {/* Seek bar — tall hit target so scrub works after pause on iPhone */}
        <div
          ref={seekBarRef}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime || 0)}
          className="
            pointer-events-auto relative w-full max-w-full h-11 flex items-center cursor-pointer mb-1
            touch-none select-none
          "
          onPointerDown={handleSeekPointerDown}
          onTouchStart={handleSeekTouchStart}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div className="relative w-full h-1.5 bg-white/25 rounded-full">
            <div
              className="h-full bg-cyan-400 rounded-full"
              style={{ width: `${progress}%` }}
            />
            <div
              className="
                absolute top-1/2 -translate-y-1/2 -translate-x-1/2
                w-4 h-4 bg-white rounded-full shadow-md
                opacity-100
              "
              style={{ left: `${progress}%` }}
            />
          </div>
        </div>

        {/* Bottom row wraps on a narrow iPhone so volume and fullscreen both stay on screen. */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-x-1 gap-y-0.5 w-full">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {/* Play/Pause */}
            <button
              type="button"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                togglePlayPause();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="
                flex items-center justify-center w-10 h-10 sm:w-7 sm:h-7
                text-white/90 hover:text-white
                transition-colors cursor-pointer
              "
              title={isPlaying ? 'Pause' : 'Play'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>

            {/* Skip backward 10s */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seekTo(Math.max(0, currentTimeRef.current - 10));
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="
                flex items-center justify-center w-10 h-10 sm:w-7 sm:h-7
                text-white/70 hover:text-white text-[11px] font-bold
                transition-colors cursor-pointer
              "
              title="Back 10s (←)"
              aria-label="Seek backward 10 seconds"
            >
              -10
            </button>

            {/* Skip forward 10s */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seekTo(currentTimeRef.current + 10);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="
                flex items-center justify-center w-10 h-10 sm:w-7 sm:h-7
                text-white/70 hover:text-white text-[11px] font-bold
                transition-colors cursor-pointer
              "
              title="Forward 10s (→)"
              aria-label="Seek forward 10 seconds"
            >
              +10
            </button>

            {/* Volume: mute button + always-visible slider (no hover popup) */}
            <div
              ref={volumeControlRef}
              className="flex items-center gap-1 ml-0.5"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  toggleMute();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="
                  flex items-center justify-center w-10 h-10 sm:w-7 sm:h-7
                  text-white/80 hover:text-white
                  transition-colors cursor-pointer shrink-0
                "
                title={isMuted ? 'Unmute (M)' : 'Mute (M) · scroll or ↑↓ for volume'}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX size={16} />
                ) : volume < 0.5 ? (
                  <Volume1 size={16} />
                ) : (
                  <Volume2 size={16} />
                )}
              </button>
              <div
                ref={volumeBarRef}
                className="relative w-16 sm:w-24 h-8 flex items-center cursor-pointer touch-none shrink-0"
                onPointerDown={handleVolumePointerDown}
                role="slider"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((isMuted ? 0 : volume) * 100)}
                aria-label="Volume"
                title={`Volume ${Math.round((isMuted ? 0 : volume) * 100)}%`}
              >
                <div className="relative w-full h-1.5 bg-white/25 rounded-full pointer-events-none">
                  <div
                    className="h-full bg-cyan-400 rounded-full"
                    style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 bg-white rounded-full shadow"
                    style={{ left: `${(isMuted ? 0 : volume) * 100}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Time display */}
            <span className="shrink-0 text-[11px] font-mono text-white/80 ml-1">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0 ml-auto">
            {/* Speed Menu */}
            <div className="relative flex items-center">
              {showSpeedMenu && (
                <div
                  className="absolute bottom-full right-0 mb-2 w-20 bg-black/95 border border-white/10 rounded-md py-1 z-30"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                >
                  {speeds.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`block w-full text-left px-3 py-1.5 text-xs hover:bg-white/20 transition-colors ${
                        currentSpeed === s ? 'text-cyan-400 font-bold' : 'text-white/80'
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSpeed(s);
                      }}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowQualityMenu(false);
                  setShowSpeedMenu((prev) => !prev);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="
                  flex items-center justify-center h-7 px-2 mr-1
                  text-white/80 hover:text-white text-xs font-bold font-mono
                  transition-colors cursor-pointer
                "
                title="Playback Speed"
                aria-label="Playback Speed"
              >
                {currentSpeed}x
              </button>
            </div>

            {/* Quality Menu */}
            {qualities.length > 0 && (
              <div className="relative flex items-center">
                {showQualityMenu && (
                  <div
                    className="absolute bottom-full right-0 mb-2 w-28 bg-black/95 border border-white/10 rounded-md py-1 z-30"
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  >
                    {qualities.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        className={`block w-full text-left px-3 py-1.5 text-xs hover:bg-white/20 transition-colors ${
                          currentQuality === q.id ? 'text-cyan-400 font-bold' : 'text-white/80'
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setQuality(q.id);
                        }}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowSpeedMenu(false);
                    setShowQualityMenu((prev) => !prev);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  className="
                    flex items-center justify-center w-7 h-7
                    text-white/80 hover:text-white
                    transition-colors cursor-pointer
                  "
                  title="Quality Settings"
                  aria-label="Quality Settings"
                >
                  <Settings size={16} />
                </button>
              </div>
            )}

            {/* Copyright ticker toggle */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowQualityMenu(false);
                setShowSpeedMenu(false);
                if (detected?.provider === 'vimeo' && subtitleTracks.length > 0) {
                  // Real subtitles: toggle the first available text track.
                  if (subtitlesOn) {
                    postVimeo({ method: 'disableTextTrack' });
                    setSubtitlesOn(false);
                  } else {
                    const t = subtitleTracks[0];
                    postVimeo({
                      method: 'enableTextTrack',
                      value: { language: t.language, kind: t.kind || 'captions' },
                    });
                    setSubtitlesOn(true);
                  }
                } else if (detected?.provider === 'youtube') {
                  // YouTube: load/unload the captions module.
                  postYouTube({
                    event: 'command',
                    func: subtitlesOn ? 'unloadModule' : 'loadModule',
                    args: ['captions'],
                  });
                  if (!subtitlesOn) {
                    postYouTube({
                      event: 'command',
                      func: 'setOption',
                      args: ['captions', 'track', {}],
                    });
                  }
                  setSubtitlesOn(!subtitlesOn);
                } else {
                  // No real subtitles on this video — toggle the notice ticker.
                  setShowNotice((prev) => !prev);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="
                flex items-center justify-center w-7 h-7
                text-white/80 hover:text-white
                transition-colors cursor-pointer
              "
              title={
                subtitleTracks.length > 0 || detected?.provider === 'youtube'
                  ? subtitlesOn
                    ? 'Subtitles off'
                    : 'Subtitles on'
                  : showNotice
                    ? 'Hide caption'
                    : 'Show caption'
              }
              aria-label={
                subtitleTracks.length > 0 || detected?.provider === 'youtube'
                  ? subtitlesOn
                    ? 'Subtitles off'
                    : 'Subtitles on'
                  : showNotice
                    ? 'Hide caption'
                    : 'Show caption'
              }
              aria-pressed={
                subtitleTracks.length > 0 || detected?.provider === 'youtube'
                  ? subtitlesOn
                  : showNotice
              }
            >
              {(
                subtitleTracks.length > 0 || detected?.provider === 'youtube'
                  ? subtitlesOn
                  : showNotice
              ) ? (
                <Captions size={16} />
              ) : (
                <CaptionsOff size={16} />
              )}
            </button>

            {isExpanded && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={videoZoom <= VIDEO_ZOOM_MIN}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    adjustVideoZoom(-VIDEO_ZOOM_STEP);
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  className="flex items-center justify-center w-9 h-11 shrink-0 text-white/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Zoom out (-)"
                  aria-label="Zoom out"
                >
                  <ZoomOut size={16} />
                </button>
                <span className="min-w-[2.5rem] text-center font-mono text-[11px] text-white/70 tabular-nums">
                  {Math.round(videoZoom * 100)}%
                </span>
                <button
                  type="button"
                  disabled={videoZoom >= VIDEO_ZOOM_MAX}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    adjustVideoZoom(VIDEO_ZOOM_STEP);
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  className="flex items-center justify-center w-9 h-11 shrink-0 text-white/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Zoom in (+)"
                  aria-label="Zoom in"
                >
                  <ZoomIn size={16} />
                </button>
              </div>
            )}

            {/* Fullscreen */}
            <button
              type="button"
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                const now = Date.now();
                if (now - lastFullscreenToggleRef.current < 450) return;
                lastFullscreenToggleRef.current = now;
                toggleFullscreen();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="
                flex items-center justify-center w-11 h-11 shrink-0
                text-white hover:text-white
                transition-colors cursor-pointer
              "
              title={isExpanded ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
              aria-label={isExpanded ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
        </div>
      </div>

      {/* Copyright stays on the bottom edge and does not hide with the controls. */}
      {showNotice && (
      <div className="pointer-events-none shrink-0 w-full overflow-hidden pb-1" aria-hidden>
        <div className="animate-copyright-line flex">
          {[0, 1].map((copy) => (
            <span
              key={copy}
              className="shrink-0 px-10 text-[13px] font-semibold leading-none tracking-wide text-red-600 [text-shadow:0_0_2px_#000,0_1px_2px_#000]"
            >
              {copyrightNotice}
            </span>
          ))}
        </div>
      </div>
      )}
      </div>
    </div>
  );

  return (
    <div
      ref={hostRef}
      className="relative w-full h-full min-h-[220px] sm:min-h-[280px] aspect-video"
    >
      {player}
    </div>
  );
}
