import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { load, save, getFile, putFile, delFile, getCover, putCover, delCover, delFiles, type Track } from './storage';

type Repeat = 'off' | 'all' | 'one';
type Playlist = { id: string; name: string; trackIds: string[] };
type AudioTrackInfo = { label: string; language: string; enabled: boolean };
type VideoWithAudioTracks = HTMLVideoElement & { audioTracks?: ArrayLike<AudioTrackInfo> };
type NativeMediaControl = {
  trackId?: string; action: 'play' | 'pause' | 'ended' | 'nexttrack' | 'previoustrack' | 'seekto' | 'repeat' | 'shuffle'; position?: number; repeat?: Repeat; shuffle?: boolean };
type NativePlaybackStatus = { title: string; state: string; isPlaying: boolean; position: number; duration: number; error: string; repeat?: Repeat; shuffle?: boolean };
type NativeMediaPlaybackPlugin = {
  prepare(options: { title: string; position: number; playing: boolean }): Promise<void>;
  load(options: { uri: string; title: string; position: number; autoPlay: boolean; volume: number }): Promise<void>;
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
  const [soundOnly, setSoundOnly] = useState(false);
  const [videoReadyId, setVideoReadyId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState([0, 0]);
  const [status, setStatus] = useState('');
  const [diagnostics, setDiagnostics] = useState({ pause: 'нет', shutter: 'команд пока нет' });
  const [subs, setSubs] = useState('');
  const [sleep, setSleep] = useState(0);
  const [coverUrl, setCoverUrl] = useState('');
  const [coverType, setCoverType] = useState('image/png');
  const [coverRevision, setCoverRevision] = useState(0);
  const [audioTrackOptions, setAudioTrackOptions] = useState<{ index: number; label: string }[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState('-1');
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
      // Completed native copies survive app restarts until Android clears the cache.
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
      // Keep the WebView playing while the full local file is copied.
      // Only hand off after the copy is ready and the app is in the background.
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
        volume: S.current.volume,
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
      // Rebind even when the previous handoff used the video element.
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
    S.current.order = ids;
    setOrder(ids);
    save('order', ids);
    void open(id, true);
  };

  // копируем очередь для системного плеера, чтобы кнопки работали в фоне
  useEffect(() => {
    if (!isAndroidApp) return;
    let stale = false;
    void (async () => {
      const items: { id: string; uri: string; title: string }[] = [];
      for (const t of scopeOf(queue, order)) {
        const uri = t.url ?? await cacheNativeFile(t.id, t.name).catch(() => '');
        if (stale) return;
        if (uri) items.push({ id: t.id, uri, title: t.name });
        await nativeMediaPlayback.setQueue({ items }).catch(() => {});
      }
      if (!queue.length) await nativeMediaPlayback.setQueue({ items }).catch(() => {});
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
      // A load may already have been sent to the service.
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
      nativeLoadPending.current = false;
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
    // currentSrc can still refer to the previous resource during a load.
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
        await nativeMediaPlayback.load({ uri, title: t.name, position: at, autoPlay: play, volume: S.current.volume });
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
    let n = i + dir;
    if (s && q.length > 1) n = (i + 1 + Math.floor(Math.random() * (q.length - 1))) % q.length;
    else if (ended && r === 'off' && n >= q.length) return;
    open(q[(n + q.length) % q.length].id, true);
  }

  async function add(files: FileList | null) {
    const additions: Track[] = [];
    for (const f of Array.from(files ?? [])) {
      const t: Track = { id: crypto.randomUUID(), name: f.name, video: f.type.startsWith('video') || /\.(mp4|webm|mkv)$/i.test(f.name) };
      urls.current.set(t.id, URL.createObjectURL(f));
      try {
        await putFile(t.id, f);
        if (isAndroidApp) void cacheNativeFile(t.id, t.name).catch(() => {});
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
    setPlaylists(items => items.map(p => ({ ...p, trackIds: p.trackIds.filter(trackId => trackId !== id) })));
  }

  async function clearQueue() {
    const ids = queue.map(t => t.id);
    if (cur && ids.includes(cur)) {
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
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current.clear();
    setQueue([]);
    if (ids.length) {
      delFiles(ids).catch(() => setStatus('Не удалось удалить файлы из хранилища.'));
      setLibrary(items => items.filter(t => !ids.includes(t.id)));
      setPlaylists(items => items.map(p => ({ ...p, trackIds: p.trackIds.filter(id => !ids.includes(id)) })));
    }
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
        ? [...p.trackIds, trackId]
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

  async function setTrackCover(id: string, file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatus('Выберите файл изображения для обложки.');
      return;
    }
    try {
      await putCover(id, file);
      if (id === S.current.cur) setCoverRevision(value => value + 1);
      setStatus('');
    } catch {
      setStatus('Не удалось сохранить обложку.');
    }
  }

  function selectAudioTrack(index: number) {
    const tracks = tracksFor(v.current);
    if (!tracks || index < 0 || index >= tracks.length) return;
    for (let i = 0; i < tracks.length; i++) tracks[i].enabled = i === index;
    setSelectedAudioTrack(String(index));
  }

  async function toggleFullscreen() {
    const video = v.current;
    if (!video) return;
    try {
      if (document.fullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
      } else if (video.requestFullscreen) {
        await video.requestFullscreen();
      } else {
        setStatus('Полный экран недоступен в этом браузере.');
      }
    } catch {
      setStatus('Не удалось переключить полноэкранный режим.');
    }
  }

  useEffect(() => {
    const els = [a.current!, d.current!, v.current!];
    const unsubscribeAudioContext = () => {};
    const on = (e: Event) => {
      const el = e.target as HTMLMediaElement;
      if (el !== act.current) return;
      if (e.type === 'ended') {
        recordPause('ended', el);
        step(1, true);
      }
      else if (e.type === 'error') {
        recordPause('error media element', el);
        if (el === a.current && el.crossOrigin) { setDirect(true); S.current.direct = true; open(S.current.cur, true); }
        else setStatus('Этот файл или поток не воспроизводится на устройстве.');
      } else if (e.type === 'timeupdate') {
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
    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [['play', () => playFromControl('MediaSession')], ['pause', () => pauseByUser('MediaSession')], ['nexttrack', () => step(1)], ['previoustrack', () => step(-1)], ['seekto', x => {
      if (x.seekTime == null) return;
      if (isAndroidApp && nativeHandoff.current) void nativeMediaPlayback.seekTo({ position: x.seekTime }).catch(() => setStatus('Не удалось перемотать нативный трек.'));
      else if (act.current) act.current.currentTime = x.seekTime;
    }]];
    actions.forEach(([k, f]) => { try { navigator.mediaSession?.setActionHandler(k, f); } catch { /* пропускаем */ } });
    if (S.current.cur) open(S.current.cur, false, load('time', 0));
    return () => {
      els.forEach(el => types.forEach(t => el.removeEventListener(t, on)));
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pagehide', bye);
      unsubscribeAudioContext();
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
        if (active && position != null) active.currentTime = position;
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
      setTime([event.position, event.duration]);
      save('time', event.position);
      if (event.duration > 0) {
        try {
          navigator.mediaSession?.setPositionState({
            duration: event.duration,
            position: Math.min(event.position, event.duration),
            playbackRate: 1,
          });
        } catch { /* not supported */ }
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
      void nativeMediaPlayback.setVolume({ volume }).catch(() => setStatus('Не удалось изменить громкость нативного плеера.'));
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

  const reload = () => { const el = act.current; if (el && S.current.cur) open(S.current.cur, !el.paused, el.currentTime); };
  const track = queue.find(x => x.id === cur);
  const selectedPlaylist = playlists.find(p => p.id === activePlaylist);
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  async function addSubs(f?: File) {
    if (!f) return;
    let text = await f.text();
    if (/\.srt$/i.test(f.name)) text = 'WEBVTT\n\n' + text.replace(/\r/g, '').replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2');
    setSubs(URL.createObjectURL(new Blob([text], { type: 'text/vtt' })));
  }

  const [query, setQuery] = useState('');
  const [view, setView] = useState<'all' | 'fav' | 'recent'>('all');
  const [tab, setTab] = useState<'audio' | 'video'>('audio');
  const [favs, setFavs] = useState<string[]>(() => load('favs', []));
  const [recent, setRecent] = useState<string[]>(() => load('recent', []));
  const [full, setFull] = useState(false);
  useEffect(() => { save('favs', favs); }, [favs]);
  useEffect(() => { if (cur) setRecent(r => { const n = [cur, ...r.filter(x => x !== cur)].slice(0, 30); save('recent', n); return n; }); }, [cur]);
  const base = view === 'recent' ? recent.flatMap(id => queue.filter(t => t.id === id)) : view === 'fav' ? queue.filter(t => favs.includes(t.id)) : queue;
  const list = base.filter(t => t.video === (tab === 'video') && t.name.toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = () => playing ? pauseByUser('кнопка UI') : nativeHandoff.current ? playFromControl('MediaSession') : act.current ? start() : queue.length ? void open(cur || queue[0].id, true) : undefined;
  const section = view === 'all' ? [] : base.map(t => t.id);
  const colors = ['#9a7440', '#b0446c', '#6b7048', '#4f9a68', '#4a5aa8'];

  return <main className="mx-auto max-w-xl space-y-3 p-4 pb-28">
    <audio ref={a} /><audio ref={d} />
    <video ref={v} playsInline className="hidden" />
    <input type="search" aria-label="Поиск" placeholder="Поиск треков" value={query} onChange={e => setQuery(e.target.value)} className="w-full rounded-full bg-neutral-100 px-5 py-3" />
    <div className="grid grid-cols-3 gap-3 text-white">
      <button className="!h-20 !bg-rose-800" aria-pressed={view === 'fav'} onClick={() => setView(view === 'fav' ? 'all' : 'fav')}>♥<br />Избранные</button>
      <button className="!h-20 !bg-cyan-800" onClick={() => playlistDlg.current?.showModal()}>☰<br />Плейлисты</button>
      <button className="!h-20 !bg-indigo-800" aria-pressed={view === 'recent'} onClick={() => setView(view === 'recent' ? 'all' : 'recent')}>◷<br />Недавние</button>
    </div>
    <div className="flex gap-2">
      <button className={tab === 'audio' ? 'on' : ''} onClick={() => setTab('audio')}>Треки</button>
      <button className={tab === 'video' ? 'on' : ''} onClick={() => setTab('video')}>Видео</button>
      <label className="btn ml-auto flex items-center">＋ Файлы<input hidden multiple type="file" accept="audio/*,video/*,.flac,.m4a,.mkv" onChange={e => { void add(e.target.files); e.target.value = ''; }} /></label>
      <button onClick={() => linkDlg.current?.showModal()}>Ссылка</button>
    </div>
    {(view !== 'all' || activePlaylist) && <p className="text-sm text-neutral-500">{view === 'fav' ? 'Избранные' : view === 'recent' ? 'Недавние' : selectedPlaylist?.name}</p>}
    <button disabled={!list.length} onClick={() => { setShuffle(true); S.current.shuffle = true; playFrom(section, list[Math.floor(Math.random() * list.length)].id); }}>▶ В случайном порядке</button>
    {status && !full && <p role="status" className="text-amber-700">{status}</p>}
    <ul>{list.map(t => <li key={t.id} onClick={() => playFrom(section, t.id)} className="flex cursor-pointer items-center gap-3 py-2">
      <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-lg text-xl font-bold text-white/80" style={{ background: colors[t.name.charCodeAt(0) % 5] }}>{t.name[0]?.toUpperCase()}</span>
      <span className={`min-w-0 flex-1 truncate ${t.id === cur ? 'font-bold text-indigo-700' : ''}`}>{t.name}</span>
      <button className="!bg-transparent" aria-label="В избранное" aria-pressed={favs.includes(t.id)} onClick={e => { e.stopPropagation(); setFavs(f => f.includes(t.id) ? f.filter(x => x !== t.id) : [...f, t.id]); }}>{favs.includes(t.id) ? '♥' : '♡'}</button>
      <button className="!bg-transparent" aria-label={`Удалить ${t.name}`} onClick={e => { e.stopPropagation(); remove(t.id); }}>✕</button>
    </li>)}</ul>
    {!list.length && <p className="text-neutral-500">Здесь пока пусто.</p>}
    {track && <div className="fixed inset-x-0 bottom-0 mx-auto max-w-xl space-y-2 rounded-t-2xl bg-violet-100 p-3" style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}>
      <div className="flex items-center gap-2">
        <button className="min-w-0 flex-1 truncate !bg-transparent text-left" aria-expanded={full} onClick={() => setFull(!full)}>{coverUrl && <img src={coverUrl} alt="" className="mr-2 inline h-9 w-9 rounded-full object-cover" />}{track.name}</button>
        {!full && <><button aria-label="Играть или пауза" onClick={toggle}>{playing ? '⏸' : '▶'}</button><button aria-label="Дальше" onClick={() => step(1)}>⏭</button></>}
      </div>
      {full && <>
    {status && <p role="status" className="text-amber-300">{status}</p>}
    <input type="range" aria-label="Позиция" className="w-full" max={time[1] || 0} value={time[0]} onChange={e => {
      const position = +e.target.value;
      if (isAndroidApp && nativeHandoff.current) {
        void nativeMediaPlayback.seekTo({ position }).catch(() => setStatus('Не удалось перемотать нативный трек.'));
      } else if (act.current) act.current.currentTime = position;
    }} />
    <p className="text-sm">{clock(time[0])} / {isFinite(time[1]) ? clock(time[1]) : 'эфир'}</p>
    <div className="flex flex-wrap gap-2">
      <button aria-label="Назад" onClick={() => step(-1)}>⏮</button>
      <button className="on" aria-label="Играть или пауза" onClick={toggle}>{playing ? '⏸' : '▶'}</button>
      <button aria-label="Дальше" onClick={() => step(1)}>⏭</button>
      <button className={shuffle ? 'on' : ''} aria-label="Вперемешку" aria-pressed={shuffle} onClick={() => setShuffle(!shuffle)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m18 14 4 4-4 4" /><path d="M2 18h2.5a6 6 0 0 0 4.2-1.7L17.3 7.7A6 6 0 0 1 21.5 6H22" />
          <path d="m18 2 4 4-4 4" /><path d="M2 6h2.5a6 6 0 0 1 4.2 1.7l1.5 1.5m4 4 1.1 1.1a6 6 0 0 0 4.2 1.7H22" />
        </svg>
      </button>
      <button className={repeat !== 'off' ? 'on' : ''} aria-label={repeat === 'one' ? 'Повтор одного трека' : repeat === 'all' ? 'Повтор плейлиста' : 'Повтор выключен'} aria-pressed={repeat !== 'off'} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m17 2 4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" />
          <path d="m7 22-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" />
          {repeat === 'one' && <text x="10" y="15" fill="currentColor" stroke="none" fontSize="8" fontWeight="bold">1</text>}
        </svg>
      </button>
      <select value={sleep} onChange={e => setSleep(+e.target.value)}>{[0, 10, 20, 30, 60].map(m => <option key={m} value={m}>{m ? `Сон: ${m} мин` : 'Таймер сна'}</option>)}</select>
    </div>
    <label className="block">Громкость<input type="range" className="w-full" max={1} step={0.01} value={volume} onChange={e => setVolume(+e.target.value)} /></label>
      </>}
    </div>}
    <dialog ref={linkDlg}><form method="dialog" className="space-y-2" onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      const url = new FormData(form).get('url');
      if (typeof url !== 'string') return;
      const item: Track = { id: crypto.randomUUID(), name: url, url, video: /\.(mp4|webm|mkv)(\?|$)/i.test(url) };
      setLibrary(items => [...items, item]);
      setQueue(items => [...items, item]);
      if (S.current.activePlaylist) setPlaylists(items => items.map(p => p.id === S.current.activePlaylist ? { ...p, trackIds: [...p.trackIds, item.id] } : p));
      form.reset();
      linkDlg.current?.close();
    }}>
      <label>Адрес потока<input name="url" type="url" required /></label>
      <div className="flex gap-2"><button className="on">Добавить</button><button type="button" onClick={() => linkDlg.current?.close()}>Отмена</button></div>
    </form></dialog>
    <dialog ref={playlistDlg} className="max-h-[85vh] max-w-lg overflow-auto">
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Плейлисты</h2>
        <form className="flex gap-2" onSubmit={e => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = new FormData(form).get('playlistName');
          if (typeof name === 'string') createPlaylist(name);
          form.reset();
        }}>
          <label className="flex-1">Новый плейлист<input name="playlistName" type="text" maxLength={80} required /></label>
          <button className="on self-end">Создать</button>
        </form>
        <label className="block">Редактировать
          <select value={activePlaylist} onChange={e => selectPlaylist(e.target.value)}>
            <option value="">Выберите плейлист</option>
            {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {selectedPlaylist && <button onClick={() => deletePlaylist(selectedPlaylist.id)}>Удалить плейлист «{selectedPlaylist.name}»</button>}
        {library.length > 0 ? <ul className="max-h-64 space-y-2 overflow-auto">
          {library.map(t => <li key={t.id} className="flex flex-wrap items-center gap-2 border-b border-white/10 py-2">
            {selectedPlaylist
              ? <label className="flex min-w-0 flex-1 items-center gap-2">
                <input type="checkbox" checked={selectedPlaylist.trackIds.includes(t.id)} onChange={e => togglePlaylistTrack(selectedPlaylist.id, t.id, e.target.checked)} />
                <span className="truncate">{t.name}</span>
              </label>
              : <span className="min-w-0 flex-1 truncate">{t.name}</span>}
            <label className="btn">Обложка<input hidden type="file" accept="image/*" onChange={e => { void setTrackCover(t.id, e.target.files?.[0]); e.target.value = ''; }} /></label>
          </li>)}
        </ul> : <p>Добавьте файл, чтобы настроить плейлисты и обложки.</p>}
        {!selectedPlaylist && library.length > 0 && <p>Выберите плейлист, чтобы добавлять и удалять в нём треки.</p>}
        <button onClick={() => playlistDlg.current?.close()}>Готово</button>
      </div>
    </dialog>
  </main>;
}
