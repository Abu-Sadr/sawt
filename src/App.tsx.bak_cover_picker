import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { load, save, getFile, putFile, delFile, getCover, putCover, delCover, delFiles, type Track } from './storage';

type Repeat = 'off' | 'all' | 'one';
type Playlist = { id: string; name: string; trackIds: string[] };
type TrackMeta = { artist?: string; album?: string };
type SectionTab = 'audio' | 'video' | 'artists' | 'albums';
type AudioTrackInfo = { label: string; language: string; enabled: boolean };
type VideoWithAudioTracks = HTMLVideoElement & { audioTracks?: ArrayLike<AudioTrackInfo> };
type NativeMediaControl = {
  trackId?: string;
  action: 'play' | 'pause' | 'ended' | 'nexttrack' | 'previoustrack' | 'seekto' | 'repeat' | 'shuffle';
  position?: number;
  repeat?: Repeat;
  shuffle?: boolean;
};
type NativePlaybackStatus = {
  title: string;
  state: string;
  isPlaying: boolean;
  position: number;
  duration: number;
  error: string;
  repeat?: Repeat;
  shuffle?: boolean;
};
type NativeMediaPlaybackPlugin = {
  prepare(options: { title: string; position: number; playing: boolean }): Promise<void>;
  load(options: { uri: string; title: string; position: number; autoPlay: boolean; volume?: number }): Promise<void>;
  playUri(options: { uri: string; title: string; position: number; volume: number }): Promise<void>;
  unload(options: { title: string; position: number; playing: boolean }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(options: { position: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  setModes(options: { repeat: Repeat; shuffle: boolean }): Promise<void>;
  setQueue(options: { items: { id: string; uri: string; title: string }[] }): Promise<void>;
  stop(): Promise<void>;
  getStatus(): Promise<NativePlaybackStatus & { uri: string }>;
  getLocalFileUri(options: { transferId: string; fileName: string }): Promise<{ uri: string }>;
  beginLocalFile(options: { transferId: string; fileName: string }): Promise<void>;
  writeLocalFileChunk(options: { transferId: string; data: string }): Promise<void>;
  finishLocalFile(options: { transferId: string }): Promise<{ uri: string }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  addListener(eventName: 'mediaControl', listener: (event: NativeMediaControl) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'playbackStatus', listener: (event: NativePlaybackStatus) => void): Promise<PluginListenerHandle>;
};
const nativeMediaPlayback = registerPlugin<NativeMediaPlaybackPlugin>('MediaPlayback');

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function tracksFor(video: HTMLVideoElement | null) {
  const tracks = (video as VideoWithAudioTracks | null)?.audioTracks;
  return tracks && typeof tracks.length === 'number' ? tracks : undefined;
}

const SAWT_DEFAULT_COVER_BG = 'linear-gradient(135deg, #d7f0dc 0%, #b5ddc0 100%)';

function SawtRecordCover() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      className="block h-full w-full"
      preserveAspectRatio="xMidYMid slice"
    >
      <circle cx="92" cy="92" r="76" fill="#123c2d" />
      <circle cx="92" cy="92" r="74.5" fill="none" stroke="#1e5943" strokeWidth="1.5" opacity="0.7" />
      <circle cx="92" cy="92" r="66" fill="none" stroke="#0a241b" strokeWidth="1.2" opacity="0.7" />
      <circle cx="92" cy="92" r="59" fill="none" stroke="#1f5843" strokeWidth="1" opacity="0.55" />
      <circle cx="92" cy="92" r="52" fill="none" stroke="#0a241b" strokeWidth="1.2" opacity="0.65" />
      <circle cx="92" cy="92" r="45" fill="none" stroke="#1f5843" strokeWidth="1" opacity="0.5" />
      <circle cx="92" cy="92" r="38" fill="none" stroke="#0a241b" strokeWidth="1.1" opacity="0.6" />
      <path d="M 39.8 78 A 54 54 0 0 1 78 39.8" fill="none" stroke="#d7f0dc" strokeWidth="3.5" strokeLinecap="round" opacity="0.14" />
      <path d="M 52.1 73.4 A 44 44 0 0 1 73.4 52.1" fill="none" stroke="#d7f0dc" strokeWidth="2" strokeLinecap="round" opacity="0.1" />
      <circle cx="92" cy="92" r="25" fill="#0d2f23" stroke="#9fd0ad" strokeWidth="1.4" strokeOpacity="0.6" />
      <circle cx="92" cy="92" r="5" fill="#c0e2c8" />
    </svg>
  );
}

function TrackThumb({
  id,
  revision,
  className = 'h-12 w-12 rounded-xl',
}: {
  id: string;
  revision: number;
  className?: string;
  iconClassName?: string;
}) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let cancelled = false;
    let url = '';
    setSrc('');
    getCover(id)
      .then(blob => {
        if (!cancelled && blob) {
          url = URL.createObjectURL(blob);
          setSrc(url);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, revision]);

  if (src) {
    return <img src={src} alt="" className={`${className} shrink-0 object-cover`} />;
  }

  return (
    <span
      aria-hidden="true"
      className={`${className} block shrink-0 overflow-hidden`}
      style={{ background: SAWT_DEFAULT_COVER_BG }}
    >
      <SawtRecordCover />
    </span>
  );
}

export default function App() {
  const [queue, setQueue] = useState<Track[]>(() => load('queue', []));
  const [library, setLibrary] = useState<Track[]>(() => load('library', load('queue', [])));
  const [playlists, setPlaylists] = useState<Playlist[]>(() => load('playlists', []));
  const [activePlaylist, setActivePlaylist] = useState(() => load('activePlaylist', ''));
  const [cur, setCur] = useState<string>(() => load('cur', ''));
  const [repeat, setRepeat] = useState<Repeat>(() => load('repeat', 'off'));
  const [shuffle, setShuffle] = useState(() => load('shuffle', false));
  const [volume, setVolume] = useState(() => load('volume', 1));
  const [direct, setDirect] = useState(false);
  const [soundOnly] = useState(false);
  const [, setVideoReadyId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState([0, 0]);
  const [status, setStatus] = useState('');
  const [, setDiagnostics] = useState({ pause: 'нет', shutter: 'команд пока нет' });
  const [subs, setSubs] = useState('');
  const [sleep, setSleep] = useState(0);
  const [coverUrl, setCoverUrl] = useState('');
  const [coverType, setCoverType] = useState('image/png');
  const [coverRevision, setCoverRevision] = useState(0);
  const [coverPickerTrackId, setCoverPickerTrackId] = useState<string | null>(null);
  const [coverPickerHasCustom, setCoverPickerHasCustom] = useState(false);
  const coverDlg = useRef<HTMLDialogElement>(null);
  const [, setAudioTrackOptions] = useState<{ index: number; label: string }[]>([]);
  const [, setSelectedAudioTrack] = useState('-1');
  const a = useRef<HTMLAudioElement>(null), d = useRef<HTMLAudioElement>(null), v = useRef<HTMLVideoElement>(null);
  const act = useRef<HTMLMediaElement | null>(null), urls = useRef(new Map<string, string>()), token = useRef(0);
  const positionReady = useRef(false), playIntent = useRef(false);
  const pauseOrigin = useRef<string | null>(null), backgroundPauseRetry = useRef(false);
  const backgroundDirectSwitch = useRef(false);
  const pendingNotificationControl = useRef<'play' | 'pause' | null>(null);
  const nativeHandoff = useRef(false), nativeHandoffElement = useRef<HTMLMediaElement | null>(null);
  const nativeHandoffTrack = useRef(''), nativeTransferToken = useRef(0);
  const nativeLoadPending = useRef(false);
  const nativeCacheWait = useRef<{ id: string; selection: number; el: HTMLMediaElement } | null>(null);
  const nativeDesiredPlaying = useRef(false);
  const nativeModesReady = useRef(false);
  const systemPauseAt = useRef(0);
  const seekGuard = useRef<{ target: number; until: number } | null>(null);
  const nativeFileUris = useRef(new Map<string, string>()), nativeFileTransfers = useRef(new Map<string, Promise<string>>());
  const notificationPermissionRequested = useRef(false);
  const linkDlg = useRef<HTMLDialogElement>(null), playlistDlg = useRef<HTMLDialogElement>(null);
  const [order, setOrder] = useState<string[]>(() => load('order', []));
  const S = useRef({ order, queue, cur, repeat, shuffle, direct, soundOnly, volume, playlists, activePlaylist, library });
  S.current = { order, queue, cur, repeat, shuffle, direct, soundOnly, volume, playlists, activePlaylist, library };

  const isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const mediaName = (el: HTMLMediaElement | null) => !el ? 'нет активного элемента'
    : el === v.current ? 'video' : el === d.current ? 'audioDirect' : 'audioEl';
  const recordPause = (reason: string, el: HTMLMediaElement | null = act.current) => {
    const timeLabel = new Date().toLocaleTimeString();
    setDiagnostics(current => ({
      ...current,
      pause: `${reason}${el ? ` (${mediaName(el)})` : ''} · ${timeLabel}`,
    }));
  };
  const recordShutter = (action: 'play' | 'pause', el: HTMLMediaElement | null, result: string) => {
    const timeLabel = new Date().toLocaleTimeString();
    setDiagnostics(current => ({
      ...current,
      shutter: `${action.toUpperCase()} → ${mediaName(el)}: ${result} · ${timeLabel}`,
    }));
  };
  const requestNotificationPermission = () => {
    if (!isAndroidApp || notificationPermissionRequested.current) return;
    notificationPermissionRequested.current = true;
    nativeMediaPlayback.requestNotificationPermission().then(({ granted }) => {
      if (!granted) setStatus('Разрешите Sawt показывать уведомления, чтобы плеер был виден в шторке.');
    }).catch(() => {
      notificationPermissionRequested.current = false;
      setStatus('Не удалось запросить разрешение на уведомления.');
    });
  };

  function commitSeek(position: number) {
    if (!Number.isFinite(position)) return;
    const target = Math.max(0, position);
    seekGuard.current = { target, until: Date.now() + 1200 };
    setTime(prev => [target, prev[1]]);
    save('time', target);
    if (isAndroidApp && nativeHandoff.current) {
      void nativeMediaPlayback
        .seekTo({ position: target })
        .catch(() => {
          seekGuard.current = null;
          setStatus('Не удалось перемотать нативный трек.');
        });
    } else if (act.current) {
      act.current.currentTime = target;
    }
  }

  const cacheJobs = useRef(new Map<string, Promise<string>>());
  function cacheNativeFile(trackId: string, fileName: string): Promise<string> {
    let job = cacheJobs.current.get(trackId);
    if (!job) {
      job = copyNativeFile(trackId, fileName).finally(() => cacheJobs.current.delete(trackId));
      cacheJobs.current.set(trackId, job);
    }
    return job;
  }

  async function copyNativeFile(trackId: string, fileName: string): Promise<string> {
    const cached = nativeFileUris.current.get(trackId);
    if (cached) return cached;
    const pending = nativeFileTransfers.current.get(trackId);
    if (pending) return pending;

    const transfer = (async () => {
      const existing = await nativeMediaPlayback.getLocalFileUri({ transferId: trackId, fileName })
        .catch(() => ({ uri: '' }));
      if (existing.uri) {
        nativeFileUris.current.set(trackId, existing.uri);
        return existing.uri;
      }
      const file = await getFile(trackId);
      if (!file) throw new Error('Локальный файл не найден в IndexedDB.');
      const transferId = trackId;
      await nativeMediaPlayback.beginLocalFile({ transferId, fileName });
      const chunkSize = 1024 * 1024;
      for (let offset = 0; offset < file.size; offset += chunkSize) {
        const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer());
        await nativeMediaPlayback.writeLocalFileChunk({ transferId, data: bytesToBase64(bytes) });
      }
      const result = await nativeMediaPlayback.finishLocalFile({ transferId });
      nativeFileUris.current.set(trackId, result.uri);
      return result.uri;
    })();
    nativeFileTransfers.current.set(trackId, transfer);
    try {
      return await transfer;
    } finally {
      nativeFileTransfers.current.delete(trackId);
    }
  }

  const prepareNativeSession = (isPlaying: boolean, el: HTMLMediaElement | null = act.current) => {
    if (!isAndroidApp) return;
    requestNotificationPermission();
    const t = S.current.queue.find(x => x.id === S.current.cur);
    void nativeMediaPlayback.prepare({
      title: t?.name ?? 'Sawt',
      position: el && Number.isFinite(el.currentTime) ? el.currentTime : 0,
      playing: isPlaying,
    }).catch(() => setStatus('Не удалось запустить системную медиасессию.'));
  };

  const startNativePlayback = async (
    el: HTMLMediaElement,
    position = el.currentTime,
    shouldPlay = true,
  ) => {
    const trackId = S.current.cur;
    const t = S.current.queue.find(x => x.id === trackId);
    if (!t) return;
    if (nativeHandoff.current && nativeHandoffTrack.current === trackId) {
      if (nativeLoadPending.current) return;
      if (shouldPlay) await nativeMediaPlayback.play();
      else await nativeMediaPlayback.pause();
      return;
    }
    if (!t.url && !nativeFileUris.current.has(trackId)) {
      playIntent.current = shouldPlay;
      if (shouldPlay && el.paused) void el.play().catch(() => { /* WebView may be suspended */ });
      const selection = token.current;
      const waiting = nativeCacheWait.current;
      if (waiting?.id === trackId && waiting.selection === selection && waiting.el === el) return;
      const wait = { id: trackId, selection, el };
      nativeCacheWait.current = wait;
      try {
        await cacheNativeFile(trackId, t.name);
        if (nativeCacheWait.current !== wait || token.current !== selection ||
            S.current.cur !== trackId || act.current !== el ||
            !document.hidden || !playIntent.current) return;
        void startNativePlayback(el, el.currentTime, true);
      } catch (error) {
        if (nativeCacheWait.current === wait && token.current === selection) {
          setStatus(`Не удалось подготовить фоновую копию: ${error instanceof Error ? error.message : String(error)}`);
        }
      } finally {
        if (nativeCacheWait.current === wait) nativeCacheWait.current = null;
      }
      return;
    }
    const my = ++nativeTransferToken.current;
    nativeHandoff.current = true;
    setVideoReadyId('');
    nativeLoadPending.current = true;
    nativeDesiredPlaying.current = shouldPlay;
    nativeHandoffElement.current = el;
    nativeHandoffTrack.current = trackId;
    requestNotificationPermission();
    playIntent.current = shouldPlay;
    if (shouldPlay && !el.paused) {
      pauseOrigin.current = 'native handoff';
      el.pause();
    }
    try {
      const uri = t.url ?? nativeFileUris.current.get(t.id)!;
      if (my !== nativeTransferToken.current || S.current.cur !== trackId) return;
      const startAfterLoad = nativeDesiredPlaying.current;
      await nativeMediaPlayback.load({
        uri,
        title: t.name,
        position,
        autoPlay: startAfterLoad,
      });
      if (my !== nativeTransferToken.current || S.current.cur !== trackId) return;
      playIntent.current = startAfterLoad;
      setPlaying(startAfterLoad);
      if (navigator.mediaSession) navigator.mediaSession.playbackState = startAfterLoad ? 'playing' : 'paused';
      recordPause('передача в нативный MediaPlayer', el);
      nativeLoadPending.current = false;
    } catch (error) {
      if (my === nativeTransferToken.current) {
        nativeHandoff.current = false;
        nativeLoadPending.current = false;
        nativeHandoffElement.current = null;
        setPlaying(false);
        playIntent.current = false;
        const message = error instanceof Error ? error.message : String(error);
        recordPause(`ошибка нативной передачи: ${message}`, el);
        setStatus(`Не удалось передать файл нативному MediaPlayer: ${message}`);
        prepareNativeSession(false, el);
      }
    }
  };

  function watchVideoFrame(video: HTMLMediaElement, trackId: string, generation: number) {
    const ready = () => {
      if (generation === token.current && act.current === video &&
          S.current.cur === trackId && !nativeHandoff.current &&
          video.currentSrc === video.src && video.readyState >= 2) {
        setVideoReadyId(trackId);
      }
    };
    video.onloadeddata = ready;
    video.oncanplay = ready;
  }

  const restoreWebPlayback = (el: HTMLMediaElement, shouldPlay: boolean, position = el.currentTime) => {
    const track = S.current.queue.find(t => t.id === S.current.cur);
    if (track?.video && !document.hidden && v.current) {
      switchMedia(v.current, shouldPlay, position);
    } else {
      if (Number.isFinite(position)) el.currentTime = position;
      if (shouldPlay) start();
    }
  };

  const scopeOf = (all: Track[], ids: string[]) => {
    const picked = ids.flatMap(id => all.filter(t => t.id === id));
    return picked.length ? picked : all;
  };
  const playFrom = (ids: string[], id: string) => {
    const nextOrder = ids.length ? [...ids] : [id];
    S.current.order = nextOrder;
    setOrder(nextOrder);
    save('order', nextOrder);
    void open(id, true);
  };

  useEffect(() => {
    if (!isAndroidApp) return;
    let stale = false;
    void (async () => {
      const items: { id: string; uri: string; title: string }[] = [];
      for (const t of scopeOf(queue, order)) {
        let uri = t.url ?? nativeFileUris.current.get(t.id) ?? '';
        if (!uri) {
          const existing = await nativeMediaPlayback
            .getLocalFileUri({ transferId: t.id, fileName: t.name })
            .catch(() => ({ uri: '' }));
          if (stale) return;
          if (existing.uri) {
            nativeFileUris.current.set(t.id, existing.uri);
            uri = existing.uri;
          }
        }
        if (uri) items.push({ id: t.id, uri, title: t.name });
      }
      if (!stale) await nativeMediaPlayback.setQueue({ items }).catch(() => {});
    })();
    return () => { stale = true; };
  }, [queue, order]);

  const returnFromNative = async () => {
    if (!nativeHandoff.current || isAndroidApp) return;
    if (nativeLoadPending.current) {
      const transfer = ++nativeTransferToken.current;
      const selection = token.current;
      nativeLoadPending.current = false;
      nativeHandoff.current = false;
      const el = nativeHandoffElement.current;
      const trackId = nativeHandoffTrack.current;
      nativeHandoffElement.current = null;
      nativeHandoffTrack.current = '';
      try {
        await nativeMediaPlayback.unload({
          title: S.current.queue.find(t => t.id === trackId)?.name ?? 'Sawt',
          position: el?.currentTime ?? 0,
          playing: playIntent.current,
        });
      } catch {
        setStatus('Не удалось остановить нативный плеер.');
        return;
      }
      if (transfer !== nativeTransferToken.current || selection !== token.current || trackId !== S.current.cur) return;
      if (el && el === act.current) restoreWebPlayback(el, playIntent.current);
      return;
    }
    const transfer = ++nativeTransferToken.current;
    nativeLoadPending.current = false;
    const el = nativeHandoffElement.current;
    const trackId = nativeHandoffTrack.current;
    try {
      const status = await nativeMediaPlayback.getStatus();
      if (transfer !== nativeTransferToken.current || trackId !== S.current.cur) return;
      const shouldPlay = status.isPlaying;
      await nativeMediaPlayback.unload({
        title: status.title,
        position: status.position,
        playing: shouldPlay,
      });
      if (transfer !== nativeTransferToken.current || trackId !== S.current.cur) return;
      nativeHandoff.current = false;
      nativeLoadPending.current = false;
      nativeHandoffElement.current = null;
      nativeHandoffTrack.current = '';
      if (!el || el !== act.current || trackId !== S.current.cur) return;
      const position = Number.isFinite(status.position) ? status.position : el.currentTime;
      setTime([position, status.duration || el.duration || 0]);
      playIntent.current = shouldPlay;
      setPlaying(shouldPlay);
      restoreWebPlayback(el, shouldPlay, position);
    } catch {
      setStatus('Не удалось синхронизировать позицию нативного плеера.');
    }
  };

  const stopNativePlayback = () => {
    if (!isAndroidApp) return;
    nativeTransferToken.current++;
    nativeHandoff.current = false;
    nativeLoadPending.current = false;
    nativeHandoffElement.current = null;
    nativeHandoffTrack.current = '';
    void nativeMediaPlayback.stop().catch(() => setStatus('Не удалось остановить нативный плеер.'));
  };

  const start = () => {
    const el = act.current;
    if (!el) return;
    if (isAndroidApp && nativeHandoff.current && nativeHandoffTrack.current === S.current.cur) {
      if (nativeLoadPending.current) {
        nativeDesiredPlaying.current = true;
        playIntent.current = true;
        setPlaying(true);
        return;
      }
      void nativeMediaPlayback.play().then(() => setPlaying(true)).catch(() => setStatus('Нативный MediaPlayer не смог продолжить воспроизведение.'));
      return;
    }
    if (isAndroidApp && document.hidden) {
      void startNativePlayback(el, el.currentTime, true);
      return;
    }
    const t = S.current.queue.find(x => x.id === S.current.cur);
    if (t && 'mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.name,
        artist: 'Sawt',
        artwork: [{ src: coverUrl || '/icon-512.png', sizes: '512x512', type: coverUrl ? coverType : 'image/png' }],
      });
      navigator.mediaSession.playbackState = 'playing';
    }
    prepareNativeSession(true, el);
    el.play().catch(error => {
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
      prepareNativeSession(false, el);
      recordPause(`error play(): ${error instanceof Error ? error.message : String(error)}`, el);
      if (pendingNotificationControl.current === 'play') {
        recordShutter('play', el, 'play() отклонён');
        pendingNotificationControl.current = null;
      }
      if (act.current === el) setStatus(document.hidden
        ? 'Браузер заблокировал фоновое воспроизведение. Включите «Только звук» заранее или нажмите ▶.'
        : 'Браузер заблокировал воспроизведение. Нажмите ▶, чтобы начать.');
    });
  };

  function switchMedia(target: HTMLMediaElement, play: boolean, position?: number) {
    const current = act.current;
    if (!current || (current === target && position === undefined)) return;
    const t = S.current.queue.find(x => x.id === S.current.cur);
    const source = t && (t.url ?? urls.current.get(t.id));
    if (!source || !t) return;
    const at = position ?? current.currentTime;
    const my = ++token.current;
    positionReady.current = false;
    playIntent.current = play;
    setVideoReadyId('');
    act.current = null;
    [a.current, d.current, v.current].forEach(media => {
      if (!media) return;
      media.onloadedmetadata = null;
      media.onloadeddata = null;
      media.oncanplay = null;
      media.pause();
    });
    setPlaying(false);
    act.current = target;
    if (target === v.current) watchVideoFrame(target, t.id, my);
    target.volume = S.current.volume;
    if (target === a.current && t.url) target.crossOrigin = 'anonymous'; else target.removeAttribute('crossorigin');
    target.onloadedmetadata = () => {
      if (my !== token.current) return;
      target.currentTime = target.duration > 0 ? Math.min(at, target.duration) : at;
      positionReady.current = true;
      setTime([target.currentTime, target.duration || 0]);
      if (target === v.current) updateAudioTracks();
    };
    target.src = source;
    target.load();
    if (play) {
      target.play().catch(error => {
        recordPause(`error play(): ${error instanceof Error ? error.message : String(error)}`, target);
        if (pendingNotificationControl.current === 'play') {
          recordShutter('play', target, 'play() отклонён');
          pendingNotificationControl.current = null;
        }
        if (act.current === target) setStatus(document.hidden
          ? 'Браузер заблокировал фоновое воспроизведение. Включите «Только звук» заранее или нажмите ▶.'
          : 'Браузер заблокировал воспроизведение. Нажмите ▶, чтобы начать.');
      });
    }
  }

  const pauseByUser = (reason: string) => {
    const el = act.current;
    if (isAndroidApp && nativeHandoff.current) {
      playIntent.current = false;
      setPlaying(false);
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
      recordPause(reason, el);
      if (nativeLoadPending.current) {
        nativeDesiredPlaying.current = false;
        if (pendingNotificationControl.current === 'pause') {
          recordShutter('pause', el, 'команда сохранена до загрузки MediaPlayer');
          pendingNotificationControl.current = null;
        }
        return;
      }
      void nativeMediaPlayback.pause().catch(() => setStatus('Нативный MediaPlayer не смог поставить воспроизведение на паузу.'));
      if (pendingNotificationControl.current === 'pause') {
        recordShutter('pause', el, 'нативный MediaPlayer поставлен на паузу');
        pendingNotificationControl.current = null;
      }
      return;
    }
    if (!el) return;
    playIntent.current = false;
    if (el.paused) {
      recordPause(`${reason}: уже на паузе`, el);
      return;
    }
    playIntent.current = false;
    setPlaying(false);
    pauseOrigin.current = reason;
    recordPause(reason, el);
    el.pause();
  };

  const playFromControl = (origin: 'шторка' | 'MediaSession') => {
    const active = act.current;
    pendingNotificationControl.current = 'play';
    recordShutter('play', active, `команда ${origin} получена`);
    if (isAndroidApp && nativeHandoff.current) {
      playIntent.current = true;
      setPlaying(true);
      if (nativeLoadPending.current) {
        nativeDesiredPlaying.current = true;
        pendingNotificationControl.current = null;
        recordShutter('play', active, 'команда сохранена до загрузки MediaPlayer');
        return;
      }
      void nativeMediaPlayback.play().then(() => {
        if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        recordShutter('play', active, 'команда передана нативному MediaPlayer');
        pendingNotificationControl.current = null;
      }).catch(() => {
        setPlaying(false);
        pendingNotificationControl.current = null;
        setStatus('Нативный MediaPlayer не смог продолжить воспроизведение.');
      });
    } else if (isAndroidApp && active && document.hidden) {
      void startNativePlayback(active, active.currentTime, true);
    } else if (active && document.hidden && active === v.current) {
      switchMedia(d.current!, true);
    } else if (active) {
      start();
    } else {
      const id = S.current.cur || S.current.queue[0]?.id;
      if (id) void open(id, true);
      else {
        pendingNotificationControl.current = null;
        recordShutter('play', null, 'нет выбранного трека');
      }
    }
  };

  function updateAudioTracks() {
    const tracks = tracksFor(v.current);
    if (!tracks) {
      setAudioTrackOptions([]);
      setSelectedAudioTrack('-1');
      return;
    }
    const options = Array.from({ length: tracks.length }, (_, index) => {
      const track = tracks[index];
      return { index, label: track.label || track.language || `Дорожка ${index + 1}` };
    });
    const enabled = options.find(({ index }) => tracks[index].enabled);
    setAudioTrackOptions(options);
    setSelectedAudioTrack(String(enabled?.index ?? (options.length ? 0 : -1)));
  }

  async function open(id: string, play: boolean, at = 0) {
    const t = S.current.queue.find(x => x.id === id);
    if (!t) return;
    const my = ++token.current;
    if (nativeHandoff.current) {
      nativeTransferToken.current++;
      try {
        const nativeState = await nativeMediaPlayback.getStatus();
        if (my !== token.current) return;
        await nativeMediaPlayback.unload({
          title: nativeState.title,
          position: nativeState.position,
          playing: false,
        });
      } catch {
        setStatus('Не удалось остановить предыдущий нативный трек.');
      }
      if (my !== token.current) return;
      nativeHandoff.current = false;
      nativeLoadPending.current = false;
      nativeHandoffElement.current = null;
      nativeHandoffTrack.current = '';
    }
    positionReady.current = false;
    S.current.cur = id; setCur(id);
    setVideoReadyId('');
    if (isAndroidApp && !t.url) {
      void cacheNativeFile(t.id, t.name).catch(error => {
        setStatus(`Нативная копия файла не подготовлена: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    act.current = null;
    playIntent.current = play;
    if (isAndroidApp) {
      [a.current, d.current, v.current].forEach(media => { if (media) { media.onloadedmetadata = null; media.pause(); } });
      setStatus(t.url ? '' : 'Готовлю звук…');
      try {
        const uri = t.url ?? await cacheNativeFile(t.id, t.name);
        if (my !== token.current) return;
        requestNotificationPermission();
        nativeHandoff.current = true;
        nativeHandoffTrack.current = id;
        nativeHandoffElement.current = null;
        nativeLoadPending.current = false;
        setTime([at, 0]);
        await nativeMediaPlayback.load({ uri, title: t.name, position: at, autoPlay: play, volume: 1 });
        if (my !== token.current) return;
        setPlaying(play);
        setStatus('');
      } catch (error) {
        if (my === token.current) {
          nativeHandoff.current = false;
          setPlaying(false);
          setStatus(`Не удалось открыть трек: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return;
    }
    [a.current, d.current, v.current].forEach(media => {
      if (!media) return;
      media.onloadedmetadata = null;
      media.onloadeddata = null;
      media.oncanplay = null;
      media.pause();
    });
    if (v.current?.hasAttribute('src')) {
      v.current.removeAttribute('src');
      v.current.load();
    }
    setPlaying(false);
    let url = t.url ?? urls.current.get(id);
    if (!url) {
      const f = await getFile(id).catch(() => undefined);
      if (my !== token.current) return;
      if (!f) return setStatus('Файл не сохранён. Добавьте его заново.');
      url = URL.createObjectURL(f); urls.current.set(id, url);
    }
    const el: HTMLMediaElement = t.video && !document.hidden
      ? v.current!
      : document.hidden || S.current.direct
        ? d.current! : a.current!;
    act.current = el;
    if (el === v.current) watchVideoFrame(el, id, my);
    setStatus('');
    if (el === a.current && t.url) el.crossOrigin = 'anonymous'; else el.removeAttribute('crossorigin');
    if (el === v.current) {
      setAudioTrackOptions([]);
      setSelectedAudioTrack('-1');
    }
    el.src = url;
    el.volume = S.current.volume;
    el.onloadedmetadata = () => {
      if (my !== token.current) return;
      el.currentTime = at;
      positionReady.current = true;
      setTime([el.currentTime, el.duration || 0]);
      if (el === v.current) updateAudioTracks();
      if (play) start();
    };
    el.load();
  }

  function step(dir: 1 | -1, ended = false) {
    const { queue: all, order: ids, cur: c, repeat: r, shuffle: s } = S.current;
    const q = scopeOf(all, ids);
    if (!q.length) return;
    if (ended && r === 'one') {
      if (isAndroidApp && nativeHandoff.current) {
        void nativeMediaPlayback.seekTo({ position: 0 }).then(() => nativeMediaPlayback.play())
          .catch(() => setStatus('Не удалось повторить текущий нативный трек.'));
      } else if (act.current) {
        act.current.currentTime = 0;
        start();
      }
      return;
    }
    const i = q.findIndex(x => x.id === c);
    if (i < 0) {
      if (ended && r === 'off') return;
      void open(q[0].id, true);
      return;
    }
    if (q.length === 1) {
      if (ended && r === 'off') return;
      if (isAndroidApp && nativeHandoff.current) {
        void nativeMediaPlayback.seekTo({ position: 0 }).then(() => nativeMediaPlayback.play())
          .catch(() => setStatus('Не удалось повторить текущий нативный трек.'));
      } else if (act.current) {
        act.current.currentTime = 0;
        start();
      }
      return;
    }
    let n = i + dir;
    if (s) n = (i + 1 + Math.floor(Math.random() * (q.length - 1))) % q.length;
    else if (ended && r === 'off' && n >= q.length) return;
    void open(q[(n + q.length) % q.length].id, true);
  }

  async function add(files: FileList | null) {
    const additions: Track[] = [];
    for (const f of Array.from(files ?? [])) {
      const t: Track = { id: crypto.randomUUID(), name: f.name, video: f.type.startsWith('video') || /\.(mp4|webm|mkv)$/i.test(f.name) };
      urls.current.set(t.id, URL.createObjectURL(f));
      try {
        await putFile(t.id, f);
      } catch {
        setStatus(`«${f.name}» не поместится в память: пропадёт после перезахода.`);
      }
      additions.push(t);
    }
    if (!additions.length) return;
    const ids = additions.map(t => t.id);
    setLibrary(items => [...items, ...additions]);
    setQueue(items => [...items, ...additions]);
    if (S.current.activePlaylist) {
      setPlaylists(items => items.map(p => p.id === S.current.activePlaylist
        ? { ...p, trackIds: [...p.trackIds, ...ids] }
        : p));
    }
  }

  const revoke = (id: string) => {
    const url = urls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.current.delete(id);
  };

  function remove(id: string) {
    if (id === S.current.cur) {
      stopNativePlayback();
      token.current++;
      positionReady.current = false;
      const el = act.current;
      if (el) {
        el.onloadedmetadata = null;
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      setCur('');
      setPlaying(false);
    }
    revoke(id);
    delFile(id).catch(() => setStatus('Не удалось удалить файл из хранилища.'));
    delCover(id).catch(() => setStatus('Не удалось удалить обложку из хранилища.'));
    setQueue(items => items.filter(x => x.id !== id));
    setLibrary(items => items.filter(x => x.id !== id));
    setFavs(items => items.filter(x => x !== id));
    setRecent(items => items.filter(x => x !== id));
    setOrder(items => {
      const next = items.filter(x => x !== id);
      S.current.order = next;
      save('order', next);
      return next;
    });
    setTrackMeta(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPlaylists(items => items.map(p => ({ ...p, trackIds: p.trackIds.filter(trackId => trackId !== id) })));
    setMenuTrackId(prev => (prev === id ? null : prev));
  }

  function selectPlaylist(id: string) {
    S.current.order = [];
    setOrder([]);
    save('order', []);
    setActivePlaylist(id);
    if (!id) {
      updateQueue(S.current.library);
      return;
    }
    const playlist = S.current.playlists.find(p => p.id === id);
    updateQueue(playlist ? playlist.trackIds.map(trackId => S.current.library.find(t => t.id === trackId)).filter((t): t is Track => !!t) : []);
  }

  function updateQueue(nextQueue: Track[]) {
    if (S.current.cur && !nextQueue.some(t => t.id === S.current.cur)) {
      stopNativePlayback();
      token.current++;
      positionReady.current = false;
      const el = act.current;
      if (el) {
        el.onloadedmetadata = null;
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      setCur('');
      setPlaying(false);
    }
    setQueue(nextQueue);
  }

  function createPlaylist(name: string) {
    const cleanName = name.trim();
    if (!cleanName) return;
    const playlist = { id: crypto.randomUUID(), name: cleanName, trackIds: [] };
    setPlaylists(items => [...items, playlist]);
    setActivePlaylist(playlist.id);
    updateQueue([]);
  }

  function deletePlaylist(id: string) {
    setPlaylists(items => items.filter(p => p.id !== id));
    if (S.current.activePlaylist === id) {
      setActivePlaylist('');
      setQueue(S.current.library);
    }
  }

  function togglePlaylistTrack(playlistId: string, trackId: string, included: boolean) {
    setPlaylists(items => items.map(p => {
      if (p.id !== playlistId) return p;
      const trackIds = included
        ? (p.trackIds.includes(trackId) ? p.trackIds : [...p.trackIds, trackId])
        : p.trackIds.filter(id => id !== trackId);
      return { ...p, trackIds };
    }));
    if (playlistId === S.current.activePlaylist) {
      const current = S.current.playlists.find(p => p.id === playlistId);
      const trackIds = (current?.trackIds ?? []).filter(id => id !== trackId);
      if (included) trackIds.push(trackId);
      updateQueue(trackIds.map(id => S.current.library.find(t => t.id === id)).filter((t): t is Track => !!t));
    }
  }

  async function resetTrackCover(id: string) {
    try {
      await delCover(id);
      setCoverRevision(value => value + 1);
      setStatus('');
      return true;
    } catch (error) {
      setStatus(`Не удалось сбросить обложку: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  async function setTrackCover(id: string, file?: File) {
    if (!file) return false;
    const extMatch = file.name.toLowerCase().match(/\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/);
    const mimeByExt: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      bmp: 'image/bmp',
      avif: 'image/avif',
      heic: 'image/heic',
      heif: 'image/heif',
    };
    const rawType = file.type?.trim() || '';
    if (!rawType.startsWith('image/') && !extMatch) {
      setStatus('Выберите файл изображения для обложки.');
      return false;
    }
    const mime = rawType.startsWith('image/')
      ? rawType
      : (extMatch ? mimeByExt[extMatch[1]] : 'image/png');
    try {
      const bytes = await file.arrayBuffer();
      if (!bytes.byteLength) {
        setStatus('Файл обложки пустой.');
        return false;
      }
      await putCover(id, new Blob([bytes], { type: mime }));
      setCoverRevision(value => value + 1);
      setStatus('');
      return true;
    } catch (error) {
      setStatus(`Не удалось сохранить обложку: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  useEffect(() => {
    const els = [a.current!, d.current!, v.current!];
    const on = (e: Event) => {
      const el = e.target as HTMLMediaElement;
      if (el !== act.current) return;
      if (e.type === 'ended') {
        recordPause('ended', el);
        step(1, true);
      } else if (e.type === 'error') {
        recordPause('error media element', el);
        if (el === a.current && el.crossOrigin) { setDirect(true); S.current.direct = true; open(S.current.cur, true); }
        else setStatus('Этот файл или поток не воспроизводится на устройстве.');
      } else if (e.type === 'timeupdate') {
        const guard = seekGuard.current;
        if (guard && Date.now() < guard.until) {
          if (Math.abs(el.currentTime - guard.target) > 1.5) return;
          seekGuard.current = null;
        }
        setTime([el.currentTime, el.duration || 0]);
        if (positionReady.current) save('time', el.currentTime);
        if (el.duration > 0 && isFinite(el.duration)) try { navigator.mediaSession?.setPositionState({ duration: el.duration, position: Math.min(el.currentTime, el.duration), playbackRate: el.playbackRate }); } catch { /* не поддерживается */ }
      } else if (e.type === 'play') {
        playIntent.current = true;
        setPlaying(true);
        if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        if (!nativeHandoff.current) prepareNativeSession(true, el);
        if (pendingNotificationControl.current === 'play') {
          recordShutter('play', el, 'play event получен');
          pendingNotificationControl.current = null;
        }
      } else {
        if (pauseOrigin.current) {
          const reason = pauseOrigin.current;
          recordPause(pauseOrigin.current, el);
          if (pendingNotificationControl.current === 'pause') {
            recordShutter('pause', el, 'pause event получен');
            pendingNotificationControl.current = null;
          }
          pauseOrigin.current = null;
          if (reason === 'native handoff') return;
        } else if (isAndroidApp && document.hidden && playIntent.current) {
          recordPause('pause от WebView в фоне: передача в нативный MediaPlayer', el);
          void startNativePlayback(el, el.currentTime, true);
          return;
        } else if (document.hidden && playIntent.current) {
          recordPause('visibilitychange: pause от WebView подавлена', el);
          setPlaying(true);
          if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
          if (!backgroundPauseRetry.current) {
            backgroundPauseRetry.current = true;
            el.play().catch(error => {
              recordPause(`error background resume: ${error instanceof Error ? error.message : String(error)}`, el);
            });
          }
          return;
        } else {
          if (playIntent.current && !el.ended) systemPauseAt.current = Date.now();
          recordPause('pause от WebView', el);
          if (pendingNotificationControl.current === 'pause') {
            recordShutter('pause', el, 'pause event получен');
            pendingNotificationControl.current = null;
          }
        }
        playIntent.current = !el.paused;
        setPlaying(!el.paused);
        if (navigator.mediaSession) navigator.mediaSession.playbackState = el.paused ? 'paused' : 'playing';
        if (!nativeHandoff.current) prepareNativeSession(!el.paused, el);
      }
    };
    const types = ['ended', 'error', 'timeupdate', 'play', 'pause'];
    els.forEach(el => types.forEach(t => el.addEventListener(t, on)));
    const wake = () => {
      const active = act.current;
      if (document.visibilityState === 'hidden') {
        backgroundPauseRetry.current = false;
        if (isAndroidApp) {
          const justPaused = Date.now() - systemPauseAt.current < 1500;
          if (active && !nativeHandoff.current && (!active.paused || playIntent.current || justPaused)) {
            recordPause(`visibilitychange: ${mediaName(active)} -> native MediaPlayer`, active);
            void startNativePlayback(active, active.currentTime, !active.paused || playIntent.current || justPaused);
          }
          return;
        }
        if (active && (active === v.current || active === a.current) && !active.paused) {
          backgroundDirectSwitch.current = true;
          recordPause(`visibilitychange: ${mediaName(active)} -> direct audio`, active);
          switchMedia(d.current!, true);
        }
        return;
      }
      backgroundPauseRetry.current = false;
      if (isAndroidApp && nativeHandoff.current) {
        void returnFromNative();
        return;
      }
      const t = S.current.queue.find(x => x.id === S.current.cur);
      if (backgroundDirectSwitch.current && active && active === d.current) {
        backgroundDirectSwitch.current = false;
        const target = t?.video
          ? v.current!
          : S.current.direct ? d.current! : a.current!;
        if (active !== target) switchMedia(target, playIntent.current || !active.paused);
      } else if (active && active !== v.current && t?.video) {
        switchMedia(v.current!, playIntent.current || !active.paused);
      }
      if (isAndroidApp && act.current?.paused && playIntent.current) start();
    };
    const bye = (e: PageTransitionEvent) => { if (!e.persisted) urls.current.forEach(url => URL.revokeObjectURL(url)); };
    document.addEventListener('visibilitychange', wake); window.addEventListener('pagehide', bye);
    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => playFromControl('MediaSession')],
      ['pause', () => pauseByUser('MediaSession')],
      ['nexttrack', () => step(1)],
      ['previoustrack', () => step(-1)],
      ['seekto', x => {
        if (x.seekTime != null && Number.isFinite(x.seekTime)) commitSeek(x.seekTime);
      }],
    ];
    actions.forEach(([k, f]) => { try { navigator.mediaSession?.setActionHandler(k, f); } catch { /* пропускаем */ } });
    if (S.current.cur) void open(S.current.cur, false, load('time', 0));
    return () => {
      els.forEach(el => types.forEach(t => el.removeEventListener(t, on)));
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pagehide', bye);
      actions.forEach(([action]) => { try { navigator.mediaSession?.setActionHandler(action, null); } catch { /* пропускаем */ } });
    };
  }, []);

  useEffect(() => {
    if (!isAndroidApp) return;
    let disposed = false;
    let listener: PluginListenerHandle | undefined;
    nativeMediaPlayback.addListener('mediaControl', ({ action, position, repeat: nativeRepeat, shuffle: nativeShuffle, trackId }) => {
      if (String(action) === 'trackchange' && trackId) {
        token.current++;
        S.current.cur = trackId;
        nativeHandoffTrack.current = trackId;
        setCur(trackId);
        setStatus('');
        return;
      }
      const active = act.current;
      if (action === 'repeat') {
        if (nativeRepeat === 'off' || nativeRepeat === 'all' || nativeRepeat === 'one') setRepeat(nativeRepeat);
        return;
      }
      if (action === 'shuffle') {
        if (typeof nativeShuffle === 'boolean') setShuffle(nativeShuffle);
        return;
      }
      if (action === 'ended') {
        recordPause('native MediaPlayer: ended', active);
        setPlaying(false);
        playIntent.current = false;
        step(1, true);
        return;
      }
      if (action === 'nexttrack') {
        step(1);
        return;
      }
      if (action === 'previoustrack') {
        step(-1);
        return;
      }
      if (action === 'seekto') {
        if (position != null && Number.isFinite(position)) commitSeek(position);
        return;
      }
      pendingNotificationControl.current = action;
      recordShutter(action, active, `команда получена; ${action === 'play' ? 'play()' : 'pause()'} на ${mediaName(active)}`);
      if (action === 'play') {
        playFromControl('шторка');
      } else if (active) {
        pauseByUser('шторка');
      } else {
        pendingNotificationControl.current = null;
        recordPause('шторка: нет активного элемента', null);
      }
    }).then(handle => {
      if (disposed) void handle.remove();
      else listener = handle;
    }).catch(() => setStatus('Не удалось подключить управление плеером из шторки.'));
    let statusListener: PluginListenerHandle | undefined;
    nativeMediaPlayback.addListener('playbackStatus', event => {
      if (!nativeHandoff.current) return;
      if (nativeLoadPending.current) {
        setTime([event.position, event.duration]);
        return;
      }
      setPlaying(event.isPlaying);
      playIntent.current = event.isPlaying;
      if (navigator.mediaSession) navigator.mediaSession.playbackState = event.isPlaying ? 'playing' : 'paused';
      const guard = seekGuard.current;
      if (guard && Date.now() < guard.until) {
        if (Math.abs(event.position - guard.target) <= 1.5) {
          seekGuard.current = null;
          setTime([event.position, event.duration]);
          save('time', event.position);
        }
      } else {
        setTime([event.position, event.duration]);
        save('time', event.position);
      }
      if (event.duration > 0) {
        try {
          navigator.mediaSession?.setPositionState({
            duration: event.duration,
            position: Math.min(event.position, event.duration),
            playbackRate: 1,
          });
        } catch { /* not supported */ }
      }
      if (event.isPlaying || event.duration > 0) {
        setStatus(prev => (prev.startsWith('Готовлю звук') ? '' : prev));
      }
      if (event.error) setStatus(`Нативный MediaPlayer: ${event.error}`);
    }).then(handle => {
      if (disposed) void handle.remove();
      else statusListener = handle;
    }).catch(() => setStatus('Не удалось получить состояние нативного MediaPlayer.'));
    return () => {
      disposed = true;
      void listener?.remove();
      void statusListener?.remove();
    };
  }, []);

  useEffect(() => {
    save('queue', queue); save('library', library); save('playlists', playlists); save('activePlaylist', activePlaylist);
    save('cur', cur); save('repeat', repeat); save('shuffle', shuffle); save('volume', volume); save('direct', direct);
  }, [queue, library, playlists, activePlaylist, cur, repeat, shuffle, volume, direct]);
  useEffect(() => {
    if (!isAndroidApp) return;
    let disposed = false;
    void nativeMediaPlayback.getStatus().then(({ repeat: savedRepeat, shuffle: savedShuffle }) => {
      if (disposed) return;
      if (savedRepeat === 'off' || savedRepeat === 'all' || savedRepeat === 'one') setRepeat(savedRepeat);
      if (typeof savedShuffle === 'boolean') setShuffle(savedShuffle);
    }).catch(() => {
      if (!disposed) setStatus('Не удалось загрузить настройки управления из шторки.');
    }).finally(() => {
      if (!disposed) nativeModesReady.current = true;
    });
    return () => { disposed = true; };
  }, []);
  useEffect(() => {
    if (!isAndroidApp || !nativeModesReady.current) return;
    void nativeMediaPlayback.setModes({ repeat, shuffle }).catch(() => {
      setStatus('Не удалось обновить настройки управления в шторке.');
    });
  }, [repeat, shuffle]);
  useEffect(() => {
    if (act.current) act.current.volume = volume;
    if (nativeHandoff.current) {
    }
  }, [volume]);
  useEffect(() => {
    let cancelled = false;
    let url = '';
    setCoverUrl('');
    setCoverType('image/png');
    if (cur) getCover(cur).then(blob => {
      if (!cancelled && blob) {
        url = URL.createObjectURL(blob);
        setCoverUrl(url);
        setCoverType(blob.type || 'image/png');
      }
    }).catch(() => { if (!cancelled) setStatus('Не удалось загрузить обложку.'); });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cur, coverRevision]);
  useEffect(() => {
    const dlg = coverDlg.current;
    if (!dlg) return;
    if (coverPickerTrackId) {
      let cancelled = false;
      setCoverPickerHasCustom(false);
      if (!dlg.open) dlg.showModal();
      getCover(coverPickerTrackId)
        .then(blob => {
          if (!cancelled) setCoverPickerHasCustom(Boolean(blob));
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
    if (dlg.open) dlg.close();
  }, [coverPickerTrackId, coverRevision]);
  useEffect(() => {
    const t = queue.find(x => x.id === cur);
    if (t && 'mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.name,
        artist: 'Sawt',
        artwork: [{ src: coverUrl || '/icon-512.png', sizes: '512x512', type: coverUrl ? coverType : 'image/png' }],
      });
    }
  }, [cur, queue, coverUrl, coverType]);
  useEffect(() => () => { if (subs) URL.revokeObjectURL(subs); }, [subs]);
  useEffect(() => {
    if (!sleep) return;
    const end = Date.now() + sleep * 60000;
    const id = setInterval(() => {
      const left = (end - Date.now()) / 1000, el = act.current;
      if (el && left < 5) el.volume = S.current.volume * Math.max(0, left / 5);
      if (left <= 0) {
        if (nativeHandoff.current) pauseByUser('таймер сна');
        if (el) {
          if (!el.paused) {
            pauseOrigin.current = 'таймер сна';
            el.pause();
          }
          el.volume = S.current.volume;
        }
        setSleep(0);
      }
    }, 200);
    return () => { clearInterval(id); if (act.current) act.current.volume = S.current.volume; };
  }, [sleep]);

  const track = queue.find(x => x.id === cur);
  const selectedPlaylist = playlists.find(p => p.id === activePlaylist);
  const clock = (s: number) => (!Number.isFinite(s) || s < 0)
    ? '0:00'
    : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  const [query, setQuery] = useState('');
  const [view, setView] = useState<'all' | 'fav' | 'recent'>('all');
  const [tab, setTab] = useState<SectionTab>('audio');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [favs, setFavs] = useState<string[]>(() => load('favs', []));
  const [recent, setRecent] = useState<string[]>(() => load('recent', []));
  const [trackMeta, setTrackMeta] = useState<Record<string, TrackMeta>>(() => load('trackMeta', {}));
  const [full, setFull] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);

  useEffect(() => { save('favs', favs); }, [favs]);
  useEffect(() => { save('trackMeta', trackMeta); }, [trackMeta]);
  useEffect(() => { if (cur) setRecent(r => { const n = [cur, ...r.filter(x => x !== cur)].slice(0, 30); save('recent', n); return n; }); }, [cur]);

  const getArtist = (t: Track) => trackMeta[t.id]?.artist?.trim() || 'Неизвестный исполнитель';
  const getAlbum = (t: Track) => trackMeta[t.id]?.album?.trim() || 'Неизвестный альбом';
  const updateTrackMeta = (id: string, field: 'artist' | 'album', value: string) => {
    setTrackMeta(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  };
  function renameTrack(id: string, name: string) {
    setLibrary(items => items.map(t => (t.id === id ? { ...t, name } : t)));
    setQueue(items => items.map(t => (t.id === id ? { ...t, name } : t)));
  }
  const toggleFav = (id: string) => setFavs(f => f.includes(id) ? f.filter(x => x !== id) : [...f, id]);

  const normalizedQuery = query.trim().toLowerCase();
  const matchesQuery = (t: Track) =>
    !normalizedQuery ||
    t.name.toLowerCase().includes(normalizedQuery) ||
    getArtist(t).toLowerCase().includes(normalizedQuery) ||
    getAlbum(t).toLowerCase().includes(normalizedQuery);

  const base = view === 'recent'
    ? recent.flatMap(id => queue.filter(t => t.id === id))
    : view === 'fav'
      ? queue.filter(t => favs.includes(t.id))
      : queue;

  const isGroupTab = tab === 'artists' || tab === 'albums';
  const groupKey = (t: Track) => (tab === 'artists' ? getArtist(t) : getAlbum(t));
  const groupMap = new Map<string, Track[]>();
  if (isGroupTab) {
    for (const t of base) {
      const key = groupKey(t);
      const arr = groupMap.get(key);
      if (arr) arr.push(t);
      else groupMap.set(key, [t]);
    }
  }
  const groupedItems = Array.from(groupMap.entries())
    .map(([name, tracks]) => ({ name, tracks }))
    .filter(g => !normalizedQuery || g.name.toLowerCase().includes(normalizedQuery) || g.tracks.some(matchesQuery))
    .sort((x, y) => x.name.localeCompare(y.name, 'ru', { numeric: true }));

  const list = isGroupTab
    ? selectedGroup
      ? (groupMap.get(selectedGroup) ?? []).filter(matchesQuery)
      : []
    : base.filter(t => t.video === (tab === 'video') && matchesQuery(t));

  const sectionIds = list.map(t => t.id);
  const toggle = () => playing ? pauseByUser('кнопка UI') : nativeHandoff.current ? playFromControl('MediaSession') : act.current ? start() : queue.length ? void open(cur || queue[0].id, true) : undefined;
  const colors = ['#9a7440', '#b0446c', '#6b7048', '#4f9a68', '#4a5aa8'];
  const menuTrack = menuTrackId ? (library.find(t => t.id === menuTrackId) ?? queue.find(t => t.id === menuTrackId) ?? null) : null;
  const activeTabLabel = tab === 'audio' ? 'Треки' : tab === 'video' ? 'Видео' : tab === 'artists' ? 'Исполнители' : 'Альбомы';
  const viewLabel = view === 'fav' ? 'Избранные' : view === 'recent' ? 'Недавние' : selectedPlaylist?.name ?? '';
  const scopeLabel = [viewLabel, isGroupTab && selectedGroup ? selectedGroup : activeTabLabel].filter(Boolean).join(' · ');

  // Keep reference to helpers not rendered directly to satisfy strict checks
  void setSubs;
  void delFiles;

  return (
    <main
      className="mx-auto min-h-screen max-w-xl space-y-3 bg-[#0f1f24] px-4 pt-4 text-[#e8f0ee]"
      style={{ paddingBottom: track ? 'calc(112px + env(safe-area-inset-bottom, 0px))' : 'calc(96px + env(safe-area-inset-bottom, 0px))' }}
    >
      <audio ref={a} />
      <audio ref={d} />
      <video ref={v} playsInline className="hidden" />

      <input
        type="search"
        aria-label="Поиск"
        placeholder="Поиск треков"
        value={query}
        onChange={e => setQuery(e.target.value)}
        className="w-full rounded-full bg-[#1d353c] px-5 py-3 text-sm text-[#e8f0ee] placeholder:text-white/45"
      />

      {/* Три карточки быстрого доступа */}
      <div className="grid grid-cols-3 gap-2 text-white">
        <button
          type="button"
          className={`flex !h-20 w-full min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden !rounded-2xl !bg-rose-800 !px-1.5 !py-2 text-center !text-white ${view === 'fav' ? 'ring-2 ring-[#e3b65c]' : ''}`}
          aria-pressed={view === 'fav'}
          onClick={() => { setView(view === 'fav' ? 'all' : 'fav'); setSelectedGroup(''); }}
        >
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="!h-6 !w-6 shrink-0" fill="currentColor">
            <path d="M12 21s-7-4.6-9.3-8.7C1 9.1 2.7 5 6.8 5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 4.1 0 5.8 4.1 4.1 7.3C19 16.4 12 21 12 21Z" />
          </svg>
          <span className="block w-full truncate text-center text-[12px] font-semibold leading-tight">Избранные</span>
        </button>

        <button
          type="button"
          className="flex !h-20 w-full min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden !rounded-2xl !bg-cyan-800 !px-1.5 !py-2 text-center !text-white"
          onClick={() => playlistDlg.current?.showModal()}
        >
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="!h-6 !w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 6h16M4 12h16M4 18h10" />
          </svg>
          <span className="block w-full truncate text-center text-[12px] font-semibold leading-tight">Плейлисты</span>
        </button>

        <button
          type="button"
          className={`flex !h-20 w-full min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden !rounded-2xl !bg-indigo-800 !px-1.5 !py-2 text-center !text-white ${view === 'recent' ? 'ring-2 ring-[#e3b65c]' : ''}`}
          aria-pressed={view === 'recent'}
          onClick={() => { setView(view === 'recent' ? 'all' : 'recent'); setSelectedGroup(''); }}
        >
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="!h-6 !w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          <span className="block w-full truncate text-center text-[12px] font-semibold leading-tight">Недавние</span>
        </button>
      </div>

      {/* Разделы: Треки, Видео, Исполнители, Альбомы */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {([
          ['audio', 'Треки'],
          ['video', 'Видео'],
          ['artists', 'Исполнители'],
          ['albums', 'Альбомы'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => { setTab(key); setSelectedGroup(''); }}
            className={`!h-9 shrink-0 whitespace-nowrap !rounded-full !px-3.5 !py-0 !text-[13px] font-semibold ${
              tab === key ? '!bg-[#e3b65c] !text-[#0f1f24]' : '!bg-[#1d353c] !text-white/80'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {(view !== 'all' || activePlaylist) && (
        <p className="text-sm text-white/60">
          {view === 'fav' ? 'Избранные' : view === 'recent' ? 'Недавние' : selectedPlaylist?.name}
        </p>
      )}

      {isGroupTab && selectedGroup && (
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedGroup('')}
            className="!h-8 shrink-0 !rounded-lg !bg-[#1d353c] !px-2.5 !py-0 !text-xs font-medium !text-white/85"
          >
            ← {activeTabLabel}
          </button>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{selectedGroup}</span>
        </div>
      )}

      {/* Список групп для Исполнителей / Альбомов */}
      {isGroupTab && !selectedGroup ? (
        groupedItems.length > 0 ? (
          <ul className="space-y-1.5">
            {groupedItems.map(g => (
              <li
                key={g.name}
                onClick={() => setSelectedGroup(g.name)}
                className="flex cursor-pointer items-center gap-3 rounded-2xl bg-[#1d353c]/70 px-3 py-2.5 active:bg-[#1d353c]"
              >
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/85"
                  style={{ background: colors[g.name.charCodeAt(0) % colors.length] }}
                >
                  {tab === 'artists' ? (
                    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="8" r="4" />
                      <path d="M5 20a7 7 0 0 1 14 0" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="9" />
                      <circle cx="12" cy="12" r="2.5" />
                    </svg>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#e8f0ee]">{g.name}</p>
                  <p className="text-xs text-white/50">Треков: {g.tracks.length}</p>
                </div>
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0 text-white/45" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-white/50">Здесь пока пусто.</p>
        )
      ) : (
        <>
          <button
            type="button"
            disabled={!list.length}
            onClick={() => {
              setShuffle(true);
              S.current.shuffle = true;
              playFrom(sectionIds, list[Math.floor(Math.random() * list.length)].id);
            }}
            className="inline-flex !h-10 max-w-full items-center gap-2 !rounded-full !bg-[#1d353c] !px-4 !py-0 !text-sm font-medium !text-[#e8f0ee] disabled:opacity-40"
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" className="!h-4 !w-4 shrink-0" fill="currentColor">
              <path d="M6 4l15 8-15 8V4z" />
            </svg>
            <span className="truncate">В случайном порядке</span>
          </button>

          {status && !full && <p role="status" className="text-sm text-amber-300">{status}</p>}

          <ul className="space-y-1">
            {list.map(t => (
              <li
                key={t.id}
                onClick={() => playFrom(sectionIds, t.id)}
                className={`flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 ${t.id === cur ? 'bg-[#1d353c]' : ''}`}
              >
                <TrackThumb id={t.id} revision={coverRevision} className="grid h-12 w-12 shrink-0 place-items-center rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm font-medium ${t.id === cur ? 'text-[#e3b65c]' : 'text-[#e8f0ee]'}`}>{t.name}</p>
                  <p className="flex items-center gap-1.5 truncate text-xs text-white/50">
                    <span className="truncate">{t.url ? 'Поток' : t.video ? 'Видео' : getArtist(t)}</span>
                    {favs.includes(t.id) && (
                      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" className="!h-3 !w-3 shrink-0 text-rose-400" fill="currentColor">
                        <path d="M12 21s-7-4.6-9.3-8.7C1 9.1 2.7 5 6.8 5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 4.1 0 5.8 4.1 4.1 7.3C19 16.4 12 21 12 21Z" />
                      </svg>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Прочее для ${t.name}`}
                  onClick={e => { e.stopPropagation(); setMenuTrackId(t.id); }}
                  className="flex !h-10 !w-10 shrink-0 items-center justify-center !rounded-full !bg-transparent !p-0 !text-white/65 active:!bg-white/10"
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="currentColor">
                    <circle cx="12" cy="5" r="1.9" />
                    <circle cx="12" cy="12" r="1.9" />
                    <circle cx="12" cy="19" r="1.9" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>

          {!list.length && <p className="text-white/50">Здесь пока пусто.</p>}
        </>
      )}

      {/* Всплывающее меню для круглой кнопки + */}
      {addMenuOpen && !full && !menuTrack && (
        <>
          <div className="fixed inset-0 z-[35]" onClick={() => setAddMenuOpen(false)} />
          <div
            className="fixed right-4 z-[45] flex flex-col items-end gap-2"
            style={{ bottom: track ? 'calc(80px + env(safe-area-inset-bottom, 0px))' : 'calc(88px + env(safe-area-inset-bottom, 0px))' }}
          >
            <label className="inline-flex !h-11 cursor-pointer items-center gap-2 rounded-full border border-white/10 bg-[#1d353c] px-4 text-sm font-medium text-[#e8f0ee] shadow-xl">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" className="!h-[18px] !w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              </svg>
              <span>Файлы</span>
              <input
                hidden
                multiple
                type="file"
                accept="audio/*,video/*,.flac,.m4a,.mkv"
                onChange={e => {
                  void add(e.target.files);
                  e.target.value = '';
                  setAddMenuOpen(false);
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => { setAddMenuOpen(false); linkDlg.current?.showModal(); }}
              className="inline-flex !h-11 items-center gap-2 !rounded-full border border-white/10 !bg-[#1d353c] !px-4 !py-0 !text-sm font-medium !text-[#e8f0ee] shadow-xl"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" className="!h-[18px] !w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 4.93" />
                <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L13 19.07" />
              </svg>
              <span>Ссылка</span>
            </button>
          </div>
        </>
      )}

      {/* Нижняя панель: мини-плеер слева + круглая кнопка + справа (не перекрывает ⋮ в списке) */}
      {track && !full && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-w-xl items-center gap-2 px-3 pt-2"
          style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}
        >
          <div
            role="button"
            tabIndex={0}
            onClick={() => setFull(true)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFull(true); } }}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full border border-white/10 bg-[#1d353c] p-1.5 pr-2 text-[#e8f0ee] shadow-2xl"
          >
            {coverUrl ? (
              <img src={coverUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
            ) : (
              <span
                aria-hidden="true"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold text-white/85 overflow-hidden"
                style={{ background: SAWT_DEFAULT_COVER_BG }}
              ><SawtRecordCover /></span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{track.name}</p>
              <p className="truncate text-[11px] text-white/55">
                {clock(time[0])} / {isFinite(time[1]) ? clock(time[1]) : 'эфир'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Играть или пауза"
              onClick={e => { e.stopPropagation(); toggle(); }}
              className="flex !h-9 !w-9 shrink-0 items-center justify-center !rounded-full !bg-[#e3b65c] !p-0 !text-[#0f1f24]"
            >
              {playing ? (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" className="!h-[18px] !w-[18px] shrink-0" fill="currentColor">
                  <rect x="6" y="4" width="4.5" height="16" rx="1" />
                  <rect x="13.5" y="4" width="4.5" height="16" rx="1" />
                </svg>
              ) : (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" className="!h-[18px] !w-[18px] shrink-0 translate-x-[1px]" fill="currentColor">
                  <path d="M6 4l15 8-15 8V4z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              aria-label="Дальше"
              onClick={e => { e.stopPropagation(); step(1); }}
              className="flex !h-9 !w-9 shrink-0 items-center justify-center !rounded-full !bg-transparent !p-0 !text-white/85"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" className="!h-[18px] !w-[18px] shrink-0" fill="currentColor">
                <path d="M5 4l10 8-10 8V4zM17 4h2.5v16H17V4z" />
              </svg>
            </button>
          </div>

          {!menuTrack && (
            <button
              type="button"
              aria-label={addMenuOpen ? 'Закрыть меню добавления' : 'Добавить'}
              aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen(o => !o)}
              className="flex !h-14 !w-14 shrink-0 items-center justify-center !rounded-full !bg-[#e3b65c] !p-0 !text-[#0f1f24] shadow-2xl"
            >
              <svg
                aria-hidden="true"
                width="28"
                height="28"
                viewBox="0 0 24 24"
                className={`!h-7 !w-7 shrink-0 transition-transform ${addMenuOpen ? 'rotate-45' : ''}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          )}
        </div>
      )}

      {/* Круглая кнопка + в правом нижнем углу, когда мини-плеер закрыт */}
      {!track && !full && !menuTrack && (
        <button
          type="button"
          aria-label={addMenuOpen ? 'Закрыть меню добавления' : 'Добавить'}
          aria-expanded={addMenuOpen}
          onClick={() => setAddMenuOpen(o => !o)}
          className="fixed right-4 z-40 flex !h-14 !w-14 items-center justify-center !rounded-full !bg-[#e3b65c] !p-0 !text-[#0f1f24] shadow-2xl"
          style={{ bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }}
        >
          <svg
            aria-hidden="true"
            width="28"
            height="28"
            viewBox="0 0 24 24"
            className={`!h-7 !w-7 shrink-0 transition-transform ${addMenuOpen ? 'rotate-45' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      )}

      {/* Полноэкранный плеер */}
      {full && track && (
        <div
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#0f1f24] px-5 pt-4 text-[#e8f0ee]"
          style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
            <div className="mb-4 flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Свернуть плеер"
                onClick={() => setFull(false)}
                className="flex !h-10 !w-10 shrink-0 items-center justify-center !rounded-full !bg-[#1d353c] !p-0 !text-white/85"
              >
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <span className="min-w-0 truncate text-xs font-medium text-white/55">{scopeLabel}</span>
              <button
                type="button"
                aria-label={favs.includes(track.id) ? 'Убрать из избранного' : 'В избранное'}
                onClick={() => toggleFav(track.id)}
                className={`flex !h-10 !w-10 shrink-0 items-center justify-center !rounded-full !bg-[#1d353c] !p-0 ${
                  favs.includes(track.id) ? '!text-rose-400' : '!text-white/75'
                }`}
              >
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill={favs.includes(track.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                  <path d="M12 21s-7-4.6-9.3-8.7C1 9.1 2.7 5 6.8 5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 4.1 0 5.8 4.1 4.1 7.3C19 16.4 12 21 12 21Z" />
                </svg>
              </button>
            </div>

            <div className="my-auto flex w-full min-w-0 flex-col items-center gap-4">
              {coverUrl ? (
                <img src={coverUrl} alt="" className="aspect-square w-full max-w-[240px] rounded-3xl object-cover shadow-2xl" />
              ) : (
                <div
                  aria-hidden="true"
                  className="grid aspect-square w-full max-w-[240px] place-items-center rounded-3xl text-5xl font-bold text-white/80 shadow-2xl overflow-hidden"
                  style={{ background: SAWT_DEFAULT_COVER_BG }}
                ><SawtRecordCover /></div>
              )}

              <div className="w-full min-w-0 text-center">
                <h2 className="line-clamp-2 text-lg font-semibold leading-snug">{track.name}</h2>
                <p className="mt-0.5 truncate text-xs text-white/55">{getArtist(track)}</p>
              </div>

              {status && <p role="status" className="w-full rounded-xl bg-amber-500/15 px-3 py-2 text-center text-xs text-amber-200">{status}</p>}

              <div className="w-full">
                <input
                  type="range"
                  aria-label="Позиция"
                  className="w-full"
                  min={0}
                  max={isFinite(time[1]) ? time[1] : 0}
                  step={0.5}
                  value={isFinite(time[1]) && time[1] > 0 ? Math.min(time[0], time[1]) : 0}
                  onChange={e => commitSeek(+e.target.value)}
                />
                <div className="mt-1 flex justify-between text-xs text-white/60">
                  <span>{clock(time[0])}</span>
                  <span>{isFinite(time[1]) ? clock(time[1]) : 'эфир'}</span>
                </div>
              </div>

              {/* Строго ограниченный контейнер кнопок (рандом и повтор не выходят за рамки) */}
              <div className="grid w-full max-w-full min-w-0 grid-cols-5 items-center gap-1.5 overflow-hidden">
                <button
                  type="button"
                  aria-label="Вперемешку"
                  aria-pressed={shuffle}
                  onClick={() => setShuffle(!shuffle)}
                  className={`mx-auto flex !h-11 !w-11 min-w-0 shrink-0 items-center justify-center !rounded-full !p-0 ${
                    shuffle ? '!bg-[#e3b65c]/20 !text-[#e3b65c]' : '!bg-transparent !text-white/75'
                  }`}
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 17h4l10-10h4" />
                    <path d="M3 7h4l10 10h4" />
                    <path d="m18 4 3 3-3 3" />
                    <path d="m18 14 3 3-3 3" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-label="Назад"
                  onClick={() => step(-1)}
                  className="mx-auto flex !h-12 !w-12 min-w-0 shrink-0 items-center justify-center !rounded-full !bg-[#1d353c] !p-0 !text-white"
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="currentColor">
                    <path d="M19 4 9 12l10 8V4zM4.5 4H7v16H4.5V4z" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-label="Играть или пауза"
                  onClick={toggle}
                  className="mx-auto flex !h-14 !w-14 min-w-0 shrink-0 items-center justify-center !rounded-full !bg-[#e3b65c] !p-0 !text-[#0f1f24] shadow-lg"
                >
                  {playing ? (
                    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="!h-6 !w-6 shrink-0" fill="currentColor">
                      <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                      <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="!h-6 !w-6 shrink-0 translate-x-[1.5px]" fill="currentColor">
                      <path d="M6 4l15 8-15 8V4z" />
                    </svg>
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Дальше"
                  onClick={() => step(1)}
                  className="mx-auto flex !h-12 !w-12 min-w-0 shrink-0 items-center justify-center !rounded-full !bg-[#1d353c] !p-0 !text-white"
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="currentColor">
                    <path d="M5 4l10 8-10 8V4zM17 4h2.5v16H17V4z" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-label={repeat === 'one' ? 'Повтор одного трека' : repeat === 'all' ? 'Повтор раздела' : 'Повтор выключен'}
                  aria-pressed={repeat !== 'off'}
                  onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
                  className={`mx-auto flex !h-11 !w-11 min-w-0 shrink-0 items-center justify-center !rounded-full !p-0 ${
                    repeat !== 'off' ? '!bg-[#e3b65c]/20 !text-[#e3b65c]' : '!bg-transparent !text-white/75'
                  }`}
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="!h-5 !w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m17 2 4 4-4 4" />
                    <path d="M3 11V9a3 3 0 0 1 3-3h15" />
                    <path d="m7 22-4-4 4-4" />
                    <path d="M21 13v2a3 3 0 0 1-3 3H3" />
                    {repeat === 'one' && (
                      <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="8" fontWeight="bold">1</text>
                    )}
                  </svg>
                </button>
              </div>

              <div className="flex w-full items-center justify-between gap-2 rounded-2xl bg-[#1d353c]/70 p-3">
                <span className="text-xs text-white/65">Таймер сна</span>
                <select
                  value={sleep}
                  onChange={e => setSleep(+e.target.value)}
                  className="h-9 rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee]"
                >
                  {[0, 10, 20, 30, 60].map(m => (
                    <option key={m} value={m}>{m ? `Сон: ${m} мин` : 'Выключен'}</option>
                  ))}
                </select>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Меню «Прочее» (⋮) */}
      {menuTrack && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
          onClick={() => setMenuTrackId(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-xl space-y-3 overflow-y-auto rounded-t-3xl bg-[#162a30] p-4 text-[#e8f0ee]"
            style={{ paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="min-w-0 border-b border-white/10 pb-2.5">
              <p className="truncate text-sm font-semibold">{menuTrack.name}</p>
              <p className="truncate text-xs text-white/50">{menuTrack.url ? 'Поток' : menuTrack.video ? 'Видео' : 'Аудио'}</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => toggleFav(menuTrack.id)}
                className="flex !h-11 items-center justify-center !rounded-xl !bg-[#1d353c] !px-2 !py-0 !text-sm font-medium !text-[#e8f0ee]"
              >
                {favs.includes(menuTrack.id) ? 'Убрать из избранного' : 'В избранное'}
              </button>
              <label className="flex !h-11 cursor-pointer items-center justify-center rounded-xl bg-[#1d353c] px-2 text-sm font-medium text-[#e8f0ee]">
                Обложка
                <input
                  hidden
                  type="file"
                  accept="image/*"
                  onChange={e => { const input = e.currentTarget; const file = input.files?.[0]; const targetId = menuTrack.id; if (!file) return; void setTrackCover(targetId, file).finally(() => { input.value = ''; setMenuTrackId(null); }); }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <label className="block text-xs text-white/60">
                Название
                <input
                  type="text"
                  maxLength={120}
                  value={menuTrack.name}
                  onChange={e => renameTrack(menuTrack.id, e.target.value)}
                  onBlur={e => {
                    const trimmed = e.target.value.trim();
                    if (trimmed !== menuTrack.name) renameTrack(menuTrack.id, trimmed || menuTrack.url || 'Без названия');
                  }}
                  placeholder="Название трека"
                  className="mt-1 h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee] placeholder:text-white/35"
                />
              </label>
              <label className="block text-xs text-white/60">
                Исполнитель
                <input
                  type="text"
                  maxLength={80}
                  value={trackMeta[menuTrack.id]?.artist ?? ''}
                  onChange={e => updateTrackMeta(menuTrack.id, 'artist', e.target.value)}
                  placeholder="Неизвестный исполнитель"
                  className="mt-1 h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee] placeholder:text-white/35"
                />
              </label>
              <label className="block text-xs text-white/60">
                Альбом
                <input
                  type="text"
                  maxLength={80}
                  value={trackMeta[menuTrack.id]?.album ?? ''}
                  onChange={e => updateTrackMeta(menuTrack.id, 'album', e.target.value)}
                  placeholder="Неизвестный альбом"
                  className="mt-1 h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee] placeholder:text-white/35"
                />
              </label>
            </div>

            {playlists.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-white/55">Плейлисты</p>
                <div className="max-h-32 space-y-1 overflow-y-auto">
                  {playlists.map(p => (
                    <label key={p.id} className="flex h-10 cursor-pointer items-center gap-2.5 rounded-xl bg-[#0f1f24]/60 px-3 text-sm">
                      <input
                        type="checkbox"
                        checked={p.trackIds.includes(menuTrack.id)}
                        onChange={e => togglePlaylistTrack(p.id, menuTrack.id, e.target.checked)}
                        className="h-4 w-4 shrink-0 accent-[#e3b65c]"
                      />
                      <span className="truncate">{p.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => remove(menuTrack.id)}
              className="flex !h-11 w-full items-center justify-center !rounded-xl !bg-rose-500/20 !py-0 !text-sm font-medium !text-rose-300"
            >
              Удалить трек
            </button>
            <button
              type="button"
              onClick={() => setMenuTrackId(null)}
              className="flex !h-11 w-full items-center justify-center !rounded-xl !bg-white/10 !py-0 !text-sm font-medium !text-[#e8f0ee]"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      {/* Диалог добавления ссылки */}
      <dialog ref={linkDlg} className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/10 bg-[#162a30] p-4 text-[#e8f0ee] backdrop:bg-black/60">
        <form
          method="dialog"
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            const url = String(data.get('url') ?? '').trim();
            const title = String(data.get('title') ?? '').trim();
            if (!url) return;
            const item: Track = { id: crypto.randomUUID(), name: title || url, url, video: /\.(mp4|webm|mkv)(\?|$)/i.test(url) };
            setLibrary(items => [...items, item]);
            setQueue(items => [...items, item]);
            if (S.current.activePlaylist) {
              setPlaylists(items => items.map(p => p.id === S.current.activePlaylist ? { ...p, trackIds: [...p.trackIds, item.id] } : p));
            }
            form.reset();
            linkDlg.current?.close();
          }}
        >
          <h2 className="text-base font-semibold">Добавить ссылку</h2>
          <label className="block text-xs text-white/65">
            Адрес потока
            <input
              name="url"
              type="url"
              required
              placeholder="https://..."
              className="mt-1 h-11 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee] placeholder:text-white/40"
            />
          </label>
          <label className="block text-xs text-white/65">
            Название (необязательно)
            <input
              name="title"
              type="text"
              maxLength={100}
              className="mt-1 h-11 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee]"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="!h-11 flex-1 !rounded-xl !bg-[#e3b65c] !py-0 !text-sm font-semibold !text-[#0f1f24]">Добавить</button>
            <button type="button" onClick={() => linkDlg.current?.close()} className="!h-11 flex-1 !rounded-xl !bg-white/10 !py-0 !text-sm font-medium !text-[#e8f0ee]">Отмена</button>
          </div>
        </form>
      </dialog>

      {/* Диалог плейлистов */}
      <dialog ref={playlistDlg} className="max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl border border-white/10 bg-[#162a30] p-4 text-[#e8f0ee] backdrop:bg-black/60">
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Плейлисты</h2>
          <form
            className="flex gap-2"
            onSubmit={e => {
              e.preventDefault();
              const form = e.currentTarget;
              const name = new FormData(form).get('playlistName');
              if (typeof name === 'string') createPlaylist(name);
              form.reset();
            }}
          >
            <label className="min-w-0 flex-1 text-xs text-white/65">
              Новый плейлист
              <input name="playlistName" type="text" maxLength={80} required className="mt-1 h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee]" />
            </label>
            <button type="submit" className="!h-10 shrink-0 self-end !rounded-xl !bg-[#e3b65c] !px-4 !py-0 !text-sm font-semibold !text-[#0f1f24]">Создать</button>
          </form>
          <label className="block text-xs text-white/65">
            Редактировать
            <select value={activePlaylist} onChange={e => selectPlaylist(e.target.value)} className="mt-1 h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee]">
              <option value="">Выберите плейлист</option>
              {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {selectedPlaylist && (
            <button
              type="button"
              onClick={() => deletePlaylist(selectedPlaylist.id)}
              className="!h-10 w-full !rounded-xl !bg-rose-500/20 !py-0 !text-sm font-medium !text-rose-300"
            >
              Удалить плейлист «{selectedPlaylist.name}»
            </button>
          )}
          {library.length > 0 ? (
            <ul className="max-h-64 space-y-2 overflow-auto">
              {library.map(t => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 border-b border-white/10 py-2">
                  {selectedPlaylist ? (
                    <label className="flex min-w-0 flex-1 items-center gap-2">
                      <input type="checkbox" checked={selectedPlaylist.trackIds.includes(t.id)} onChange={e => togglePlaylistTrack(selectedPlaylist.id, t.id, e.target.checked)} className="h-4 w-4 shrink-0 accent-[#e3b65c]" />
                      <span className="truncate text-sm">{t.name}</span>
                    </label>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-sm">{t.name}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setCoverPickerTrackId(t.id)}
                    className="cursor-pointer rounded-lg bg-[#1d353c] px-3 py-1.5 text-xs font-medium text-[#e8f0ee]"
                  >
                    Обложка
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-white/50">Добавьте файл, чтобы настроить плейлисты и обложки.</p>
          )}
          {!selectedPlaylist && library.length > 0 && <p className="text-xs text-white/55">Выберите плейлист, чтобы добавлять и удалять в нём треки.</p>}
          <button type="button" onClick={() => playlistDlg.current?.close()} className="!h-10 w-full !rounded-xl !bg-white/10 !py-0 !text-sm font-medium !text-[#e8f0ee]">Готово</button>
        </div>
      </dialog>
          <dialog
        ref={coverDlg}
        onCancel={() => setCoverPickerTrackId(null)}
        onClose={() => setCoverPickerTrackId(null)}
        onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        className="m-auto w-[calc(100%-32px)] max-w-sm rounded-3xl border border-white/10 bg-[#162a30] p-0 text-[#e8f0ee] shadow-2xl backdrop:bg-black/65"
      >
        {coverPickerTrackId && (
          <div className="space-y-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-semibold">Выбор обложки</h2>
                <p className="truncate text-xs text-white/55">
                  {(library.find(x => x.id === coverPickerTrackId) ?? queue.find(x => x.id === coverPickerTrackId))?.name ?? ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Закрыть выбор обложки"
                onClick={() => coverDlg.current?.close()}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm text-white/80"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  const targetId = coverPickerTrackId;
                  void resetTrackCover(targetId).finally(() => coverDlg.current?.close());
                }}
                className={`flex flex-col items-center gap-2 rounded-2xl bg-[#0f1f24] p-2.5 text-center transition ${
                  !coverPickerHasCustom ? 'ring-2 ring-[#e3b65c]' : 'ring-1 ring-white/10'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="block aspect-square w-full overflow-hidden rounded-xl"
                  style={{ background: SAWT_DEFAULT_COVER_BG }}
                >
                  <SawtRecordCover />
                </span>
                <span className="text-xs font-medium text-[#e8f0ee]">По умолчанию</span>
              </button>

              <label
                className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl bg-[#0f1f24] p-2.5 text-center transition ${
                  coverPickerHasCustom ? 'ring-2 ring-[#e3b65c]' : 'ring-1 ring-white/10'
                }`}
              >
                <span className="flex aspect-square w-full items-center justify-center rounded-xl bg-[#1d353c] text-white/80">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-9 w-9 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="9" cy="9" r="1.5" fill="currentColor" stroke="none" />
                    <path d="m21 15-4.5-4.5L7 20" />
                  </svg>
                </span>
                <span className="text-xs font-medium text-[#e8f0ee]">Из галереи</span>
                <input
                  hidden
                  type="file"
                  accept="image/*"
                  onChange={e => {
                    const input = e.currentTarget;
                    const file = input.files?.[0];
                    const targetId = coverPickerTrackId;
                    if (!file) return;
                    void setTrackCover(targetId, file).finally(() => {
                      input.value = '';
                      coverDlg.current?.close();
                    });
                  }}
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => coverDlg.current?.close()}
              className="!h-10 w-full !rounded-xl !bg-white/10 !py-0 !text-sm font-medium !text-[#e8f0ee]"
            >
              Отмена
            </button>
          </div>
        )}
      </dialog>
    </main>
  );
}