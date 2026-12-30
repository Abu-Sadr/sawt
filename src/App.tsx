import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { load, save, getFile, putFile, delFile, getCover, putCover, delCover, delFiles, type Track } from './storage';

type Repeat = 'off' | 'all' | 'one';
type Playlist = { id: string; name: string; trackIds: string[] };
type TrackMeta = { artist?: string; album?: string };
type View = 'all' | 'favorites' | 'recents' | 'playlists' | 'artists' | 'albums';
type SortMode = 'default' | 'asc' | 'desc';

type NativeMediaControl = {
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
  load(options: { uri: string; title: string; position: number; autoPlay: boolean; volume: number }): Promise<void>;
  playUri(options: { uri: string; title: string; position: number; volume: number }): Promise<void>;
  unload(options: { title: string; position: number; playing: boolean }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(options: { position: number }): Promise<void>;
  setModes(options: { repeat: Repeat; shuffle: boolean }): Promise<void>;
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

const UNKNOWN_ARTIST = 'Неизвестный исполнитель';
const UNKNOWN_ALBUM = 'Неизвестный альбом';

const GRADIENTS = [
  'linear-gradient(135deg, #6e4532 0%, #3b2419 100%)',
  'linear-gradient(135deg, #6e2d4b 0%, #361726 100%)',
  'linear-gradient(135deg, #3c5442 0%, #1d2b21 100%)',
  'linear-gradient(135deg, #364e73 0%, #1b283b 100%)',
  'linear-gradient(135deg, #5c4973 0%, #2d223b 100%)',
  'linear-gradient(135deg, #275861 0%, #142f34 100%)',
];

function coverGradient(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return GRADIENTS[hash % GRADIENTS.length];
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function trackSubtitle(t: Track, metaMap: Record<string, TrackMeta>) {
  const m = metaMap[t.id];
  const artist = m?.artist?.trim();
  const album = m?.album?.trim();
  if (artist && album) return `${artist} • ${album}`;
  if (artist) return artist;
  if (album) return album;
  if (t.url) return 'Поток';
  if (t.video) return 'Видео';
  return 'Аудио';
}

function clock(s: number) {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function TrackThumb({
  track,
  revision,
  className = 'h-12 w-12 rounded-xl',
  iconClassName = 'h-5 w-5',
}: {
  track: Track;
  revision: number;
  className?: string;
  iconClassName?: string;
}) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let cancelled = false;
    let url = '';
    setSrc('');
    getCover(track.id)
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
  }, [track.id, revision]);

  if (src) {
    return <img src={src} alt="" className={`${className} shrink-0 object-cover`} />;
  }

  return (
    <div
      aria-hidden="true"
      className={`${className} flex shrink-0 items-center justify-center text-white/75`}
      style={{ background: coverGradient(track.id) }}
    >
      <svg viewBox="0 0 24 24" className={iconClassName} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    </div>
  );
}

export default function App() {
  const [queue, setQueue] = useState<Track[]>(() => load('queue', []));
  const [library, setLibrary] = useState<Track[]>(() => load('library', load('queue', [])));
  const [playlists, setPlaylists] = useState<Playlist[]>(() => load('playlists', []));
  const [favorites, setFavorites] = useState<string[]>(() => load('favorites', []));
  const [recents, setRecents] = useState<string[]>(() => load('recents', []));
  const [meta, setMeta] = useState<Record<string, TrackMeta>>(() => load('meta', {}));
  const [activePlaylist, setActivePlaylist] = useState(() => load('activePlaylist', ''));
  const [cur, setCur] = useState<string>(() => load('cur', ''));
  const [repeat, setRepeat] = useState<Repeat>(() => load('repeat', 'off'));
  const [shuffle, setShuffle] = useState(() => load('shuffle', false));
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState([0, 0]);
  const [status, setStatus] = useState('');
  const [sleep, setSleep] = useState(0);
  const [coverUrl, setCoverUrl] = useState('');
  const [coverType, setCoverType] = useState('image/png');
  const [coverRevision, setCoverRevision] = useState(0);

  const [view, setView] = useState<View>('all');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [playerOpen, setPlayerOpen] = useState(false);
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [playlistManageOpen, setPlaylistManageOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const a = useRef<HTMLAudioElement>(null);
  const v = useRef<HTMLVideoElement>(null);
  const act = useRef<HTMLMediaElement | null>(null);
  const urls = useRef(new Map<string, string>());
  const token = useRef(0);
  const positionReady = useRef(false);
  const playIntent = useRef(false);
  const pauseOrigin = useRef<string | null>(null);
  const backgroundPauseRetry = useRef(false);
  const backgroundDirectSwitch = useRef(false);
  const nativeHandoff = useRef(false);
  const nativeHandoffElement = useRef<HTMLMediaElement | null>(null);
  const nativeHandoffTrack = useRef('');
  const nativeTransferToken = useRef(0);
  const nativeLoadPending = useRef(false);
  const nativeCacheWait = useRef<{ id: string; selection: number; el: HTMLMediaElement } | null>(null);
  const nativeDesiredPlaying = useRef(false);
  const nativeModesReady = useRef(false);
  const systemPauseAt = useRef(0);
  const nativeFileUris = useRef(new Map<string, string>());
  const nativeFileTransfers = useRef(new Map<string, Promise<string>>());
  const notificationPermissionRequested = useRef(false);

  const S = useRef({
    queue,
    cur,
    repeat,
    shuffle,
    playlists,
    activePlaylist,
    library,
    meta,
    view,
    selectedPlaylistId,
    selectedArtist,
    selectedAlbum,
  });
  S.current = {
    queue,
    cur,
    repeat,
    shuffle,
    playlists,
    activePlaylist,
    library,
    meta,
    view,
    selectedPlaylistId,
    selectedArtist,
    selectedAlbum,
  };

  const isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  const findTrack = (id: string) =>
    S.current.queue.find(x => x.id === id) ?? S.current.library.find(x => x.id === id);

  const requestNotificationPermission = () => {
    if (!isAndroidApp || notificationPermissionRequested.current) return;
    notificationPermissionRequested.current = true;
    nativeMediaPlayback
      .requestNotificationPermission()
      .then(({ granted }) => {
        if (!granted) setStatus('Разрешите Sawt показывать уведомления, чтобы плеер был виден в шторке.');
      })
      .catch(() => {
        notificationPermissionRequested.current = false;
        setStatus('Не удалось запросить разрешение на уведомления.');
      });
  };

  async function cacheNativeFile(trackId: string, fileName: string): Promise<string> {
    const cached = nativeFileUris.current.get(trackId);
    if (cached) return cached;
    const pending = nativeFileTransfers.current.get(trackId);
    if (pending) return pending;

    const transfer = (async () => {
      const existing = await nativeMediaPlayback
        .getLocalFileUri({ transferId: trackId, fileName })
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
    const t = findTrack(S.current.cur);
    void nativeMediaPlayback
      .prepare({
        title: t?.name ?? 'Sawt',
        position: el && Number.isFinite(el.currentTime) ? el.currentTime : 0,
        playing: isPlaying,
      })
      .catch(() => setStatus('Не удалось запустить системную медиасессию.'));
  };

  const startNativePlayback = async (
    el: HTMLMediaElement,
    position = el.currentTime,
    shouldPlay = true,
  ) => {
    const trackId = S.current.cur;
    const t = findTrack(trackId);
    if (!t) return;
    if (nativeHandoff.current && nativeHandoffTrack.current === trackId) {
      if (nativeLoadPending.current) return;
      if (shouldPlay) await nativeMediaPlayback.play();
      else await nativeMediaPlayback.pause();
      return;
    }
    if (!t.url && !nativeFileUris.current.has(trackId)) {
      playIntent.current = shouldPlay;
      if (shouldPlay && el.paused) void el.play().catch(() => {});
      const selection = token.current;
      const waiting = nativeCacheWait.current;
      if (waiting?.id === trackId && waiting.selection === selection && waiting.el === el) return;
      const wait = { id: trackId, selection, el };
      nativeCacheWait.current = wait;
      try {
        await cacheNativeFile(trackId, t.name);
        if (
          nativeCacheWait.current !== wait ||
          token.current !== selection ||
          S.current.cur !== trackId ||
          act.current !== el ||
          !document.hidden ||
          !playIntent.current
        ) return;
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
        volume: 1,
      });
      if (my !== nativeTransferToken.current || S.current.cur !== trackId) return;
      playIntent.current = startAfterLoad;
      setPlaying(startAfterLoad);
      if (navigator.mediaSession) navigator.mediaSession.playbackState = startAfterLoad ? 'playing' : 'paused';
      nativeLoadPending.current = false;
    } catch (error) {
      if (my === nativeTransferToken.current) {
        nativeHandoff.current = false;
        nativeLoadPending.current = false;
        nativeHandoffElement.current = null;
        setPlaying(false);
        playIntent.current = false;
        const message = error instanceof Error ? error.message : String(error);
        setStatus(`Не удалось передать файл нативному MediaPlayer: ${message}`);
        prepareNativeSession(false, el);
      }
    }
  };

  const restoreWebPlayback = (el: HTMLMediaElement, shouldPlay: boolean, position = el.currentTime) => {
    const t = findTrack(S.current.cur);
    if (t?.video && !document.hidden && v.current) {
      switchMedia(v.current, shouldPlay, position);
    } else {
      if (Number.isFinite(position)) el.currentTime = position;
      if (shouldPlay) start();
    }
  };

  const returnFromNative = async () => {
    if (!nativeHandoff.current || findTrack(S.current.cur)?.video) return;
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
          title: findTrack(trackId)?.name ?? 'Sawt',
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
      const nativeStatus = await nativeMediaPlayback.getStatus();
      if (transfer !== nativeTransferToken.current || trackId !== S.current.cur) return;
      const shouldPlay = nativeStatus.isPlaying;
      await nativeMediaPlayback.unload({
        title: nativeStatus.title,
        position: nativeStatus.position,
        playing: shouldPlay,
      });
      if (transfer !== nativeTransferToken.current || trackId !== S.current.cur) return;
      nativeHandoff.current = false;
      nativeLoadPending.current = false;
      nativeHandoffElement.current = null;
      nativeHandoffTrack.current = '';
      if (!el || el !== act.current || trackId !== S.current.cur) return;
      const position = Number.isFinite(nativeStatus.position) ? nativeStatus.position : el.currentTime;
      setTime([position, nativeStatus.duration || el.duration || 0]);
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

  const stopActiveElement = () => {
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
    act.current = null;
    setCur('');
    setPlaying(false);
    setTime([0, 0]);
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
      void nativeMediaPlayback
        .play()
        .then(() => setPlaying(true))
        .catch(() => setStatus('Нативный MediaPlayer не смог продолжить воспроизведение.'));
      return;
    }
    if (isAndroidApp && document.hidden) {
      void startNativePlayback(el, el.currentTime, true);
      return;
    }
    const t = findTrack(S.current.cur);
    if (t && 'mediaSession' in navigator) {
      const m = S.current.meta[t.id];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.name,
        artist: m?.artist?.trim() || 'Sawt',
        album: m?.album?.trim() || '',
        artwork: [{ src: coverUrl || '/icon-512.png', sizes: '512x512', type: coverUrl ? coverType : 'image/png' }],
      });
      navigator.mediaSession.playbackState = 'playing';
    }
    prepareNativeSession(true, el);
    el.play().catch(() => {
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
      prepareNativeSession(false, el);
      if (act.current === el) {
        setStatus(
          document.hidden
            ? 'Браузер заблокировал фоновое воспроизведение. Нажмите ▶.'
            : 'Браузер заблокировал воспроизведение. Нажмите ▶, чтобы начать.',
        );
      }
    });
  };

  function switchMedia(target: HTMLMediaElement, play: boolean, position?: number) {
    const current = act.current;
    if (!current || (current === target && position === undefined)) return;
    const t = findTrack(S.current.cur);
    const source = t && (t.url ?? urls.current.get(t.id));
    if (!source || !t) return;
    const at = position ?? current.currentTime;
    const my = ++token.current;
    positionReady.current = false;
    playIntent.current = play;
    act.current = null;
    [a.current, v.current].forEach(media => {
      if (!media) return;
      media.onloadedmetadata = null;
      media.pause();
    });
    setPlaying(false);
    act.current = target;
    target.volume = 1;
    target.removeAttribute('crossorigin');
    target.onloadedmetadata = () => {
      if (my !== token.current) return;
      target.currentTime = target.duration > 0 ? Math.min(at, target.duration) : at;
      positionReady.current = true;
      setTime([target.currentTime, target.duration || 0]);
    };
    target.src = source;
    target.load();
    if (play) {
      target.play().catch(() => {
        if (act.current === target) {
          setStatus(
            document.hidden
              ? 'Браузер заблокировал фоновое воспроизведение. Нажмите ▶.'
              : 'Браузер заблокировал воспроизведение. Нажмите ▶, чтобы начать.',
          );
        }
      });
    }
  }

  const pauseByUser = (reason: string) => {
    const el = act.current;
    if (isAndroidApp && nativeHandoff.current) {
      playIntent.current = false;
      setPlaying(false);
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
      if (nativeLoadPending.current) {
        nativeDesiredPlaying.current = false;
        return;
      }
      void nativeMediaPlayback
        .pause()
        .catch(() => setStatus('Нативный MediaPlayer не смог поставить воспроизведение на паузу.'));
      return;
    }
    if (!el || el.paused) return;
    playIntent.current = false;
    setPlaying(false);
    pauseOrigin.current = reason;
    el.pause();
  };

  const playFromControl = () => {
    const active = act.current;
    if (isAndroidApp && nativeHandoff.current) {
      playIntent.current = true;
      setPlaying(true);
      if (nativeLoadPending.current) {
        nativeDesiredPlaying.current = true;
        return;
      }
      void nativeMediaPlayback
        .play()
        .then(() => {
          if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        })
        .catch(() => {
          setPlaying(false);
          setStatus('Нативный MediaPlayer не смог продолжить воспроизведение.');
        });
    } else if (isAndroidApp && active && document.hidden) {
      void startNativePlayback(active, active.currentTime, true);
    } else if (active && document.hidden && active === v.current && a.current) {
      switchMedia(a.current, true);
    } else if (active) {
      start();
    } else {
      const id = S.current.cur || S.current.queue[0]?.id || S.current.library[0]?.id;
      if (id) void open(id, true);
    }
  };

  async function open(id: string, play: boolean, at = 0, nextQueue?: Track[]) {
    if (nextQueue) {
      S.current.queue = nextQueue;
      setQueue(nextQueue);
    }
    const t = findTrack(id);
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
    S.current.cur = id;
    setCur(id);
    if (play) {
      setRecents(items => [id, ...items.filter(x => x !== id)].slice(0, 50));
    }
    if (isAndroidApp) {
      const list = S.current.queue.length ? S.current.queue : S.current.library;
      const idx = list.findIndex(x => x.id === id);
      const neighbors: Track[] = [];
      if (idx >= 0 && list.length > 1) {
        const nextTrack = list[(idx + 1) % list.length];
        const prevTrack = list[(idx - 1 + list.length) % list.length];
        if (nextTrack && !nextTrack.url && nextTrack.id !== id) neighbors.push(nextTrack);
        if (prevTrack && !prevTrack.url && prevTrack.id !== id && prevTrack.id !== nextTrack?.id) neighbors.push(prevTrack);
      }
      void (async () => {
        if (!t.url) {
          try {
            await cacheNativeFile(t.id, t.name);
          } catch (error) {
            setStatus(`Нативная копия файла не подготовлена: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        for (const item of neighbors) {
          if (my !== token.current) return;
          await cacheNativeFile(item.id, item.name).catch(() => {});
        }
      })();
    }
    act.current = null;
    playIntent.current = play;
    if (isAndroidApp && t.video) {
      [a.current, v.current].forEach(media => {
        if (media) {
          media.onloadedmetadata = null;
          media.pause();
        }
      });
      setStatus(t.url ? '' : 'Готовлю звук…');
      try {
        const uri = t.url ?? (await cacheNativeFile(t.id, t.name));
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
          setStatus(`Не удалось открыть звук видео: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return;
    }
    [a.current, v.current].forEach(media => {
      if (!media) return;
      media.onloadedmetadata = null;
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
      url = URL.createObjectURL(f);
      urls.current.set(id, url);
    }
    const el: HTMLMediaElement = t.video && !document.hidden ? v.current! : a.current!;
    act.current = el;
    setStatus('');
    el.removeAttribute('crossorigin');
    el.src = url;
    el.volume = 1;
    el.onloadedmetadata = () => {
      if (my !== token.current) return;
      el.currentTime = at;
      positionReady.current = true;
      setTime([el.currentTime, el.duration || 0]);
      if (play) start();
    };
    el.load();
  }

  function step(dir: 1 | -1, ended = false) {
    const { queue: q, cur: c, repeat: r, shuffle: s } = S.current;
    const list = q.length ? q : S.current.library;
    if (!list.length) return;
    if (ended && r === 'one') {
      if (isAndroidApp && nativeHandoff.current) {
        void nativeMediaPlayback
          .seekTo({ position: 0 })
          .then(() => nativeMediaPlayback.play())
          .catch(() => setStatus('Не удалось повторить текущий нативный трек.'));
      } else if (act.current) {
        act.current.currentTime = 0;
        start();
      }
      return;
    }
    const i = list.findIndex(x => x.id === c);
    let n = i + dir;
    if (s && list.length > 1) n = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    else if (ended && r === 'off' && n >= list.length) return;
    void open(list[(n + list.length) % list.length].id, true);
  }

  function updateTrackMeta(id: string, patch: Partial<TrackMeta>) {
    setMeta(prev => {
      const merged: TrackMeta = { ...prev[id], ...patch };
      if (!merged.artist && !merged.album) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: merged };
    });
  }
  function renameTrack(id: string, name: string) {
    setLibrary(items => items.map(t => (t.id === id ? { ...t, name } : t)));
    setQueue(items => items.map(t => (t.id === id ? { ...t, name } : t)));
  }
  async function add(files: FileList | null) {
    const additions: Track[] = [];
    for (const f of Array.from(files ?? [])) {
      const t: Track = {
        id: crypto.randomUUID(),
        name: f.name,
        video: f.type.startsWith('video') || /\.(mp4|webm|mkv)$/i.test(f.name),
      };
      urls.current.set(t.id, URL.createObjectURL(f));
      try {
        await putFile(t.id, f);
        if (isAndroidApp && t.video) void cacheNativeFile(t.id, t.name).catch(() => {});
      } catch {
        setStatus(`«${f.name}» не поместится в память: пропадёт после перезахода.`);
      }
      additions.push(t);
    }
    if (!additions.length) return;
    const ids = additions.map(t => t.id);
    const autoArtist =
      S.current.view === 'artists' && S.current.selectedArtist && S.current.selectedArtist !== UNKNOWN_ARTIST
        ? S.current.selectedArtist
        : '';
    const autoAlbum =
      S.current.view === 'albums' && S.current.selectedAlbum && S.current.selectedAlbum !== UNKNOWN_ALBUM
        ? S.current.selectedAlbum
        : '';

    setLibrary(items => [...items, ...additions]);
    if (autoArtist || autoAlbum) {
      setMeta(prev => {
        const next = { ...prev };
        for (const t of additions) {
          next[t.id] = {
            ...(autoArtist ? { artist: autoArtist } : {}),
            ...(autoAlbum ? { album: autoAlbum } : {}),
          };
        }
        return next;
      });
    }
    if (S.current.view === 'playlists' && S.current.selectedPlaylistId) {
      const targetId = S.current.selectedPlaylistId;
      setPlaylists(items =>
        items.map(p => (p.id === targetId ? { ...p, trackIds: [...p.trackIds, ...ids] } : p)),
      );
    } else {
      setQueue(items => [...items, ...additions]);
      if (S.current.view === 'favorites' || S.current.view === 'recents') {
        setView('all');
      }
    }
    setStatus('');
  }

  const revoke = (id: string) => {
    const url = urls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.current.delete(id);
  };

  function remove(id: string) {
    if (id === S.current.cur) stopActiveElement();
    revoke(id);
    delFile(id).catch(() => setStatus('Не удалось удалить файл из хранилища.'));
    delCover(id).catch(() => setStatus('Не удалось удалить обложку из хранилища.'));
    setQueue(items => items.filter(x => x.id !== id));
    setLibrary(items => items.filter(x => x.id !== id));
    setFavorites(items => items.filter(x => x !== id));
    setRecents(items => items.filter(x => x !== id));
    setMeta(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPlaylists(items => items.map(p => ({ ...p, trackIds: p.trackIds.filter(trackId => trackId !== id) })));
    if (menuTrackId === id) setMenuTrackId(null);
  }

  function clearAll() {
    if (!library.length) return;
    if (!window.confirm('Удалить все треки и сохранённые файлы из Sawt?')) return;
    const ids = library.map(t => t.id);
    stopActiveElement();
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current.clear();
    setQueue([]);
    setLibrary([]);
    setFavorites([]);
    setRecents([]);
    setMeta({});
    setPlaylists(items => items.map(p => ({ ...p, trackIds: [] })));
    setSelectedArtist(null);
    setSelectedAlbum(null);
    setPlayerOpen(false);
    setMenuTrackId(null);
    if (ids.length) {
      delFiles(ids).catch(() => setStatus('Не удалось удалить файлы из хранилища.'));
    }
  }

  function toggleFavorite(id: string) {
    setFavorites(items => (items.includes(id) ? items.filter(x => x !== id) : [id, ...items]));
  }

  function createPlaylist(name: string) {
    const cleanName = name.trim();
    if (!cleanName) return;
    const playlist: Playlist = { id: crypto.randomUUID(), name: cleanName, trackIds: [] };
    setPlaylists(items => [...items, playlist]);
    setSelectedPlaylistId(playlist.id);
    setActivePlaylist(playlist.id);
    setNewPlaylistName('');
  }

  function deletePlaylist(id: string) {
    const p = playlists.find(x => x.id === id);
    if (!window.confirm(`Удалить плейлист «${p?.name ?? ''}»?`)) return;
    setPlaylists(items => items.filter(item => item.id !== id));
    if (selectedPlaylistId === id) setSelectedPlaylistId('');
    if (activePlaylist === id) setActivePlaylist('');
  }

  function togglePlaylistTrack(playlistId: string, trackId: string, included: boolean) {
    setPlaylists(items =>
      items.map(p => {
        if (p.id !== playlistId) return p;
        const trackIds = included
          ? p.trackIds.includes(trackId)
            ? p.trackIds
            : [...p.trackIds, trackId]
          : p.trackIds.filter(id => id !== trackId);
        return { ...p, trackIds };
      }),
    );
  }

  async function setTrackCover(id: string, file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatus('Выберите файл изображения для обложки.');
      return;
    }
    try {
      await putCover(id, file);
      setCoverRevision(value => value + 1);
      setStatus('');
    } catch {
      setStatus('Не удалось сохранить обложку.');
    }
  }

  function cycleSort() {
    setSortMode(mode => (mode === 'default' ? 'asc' : mode === 'asc' ? 'desc' : 'default'));
  }

  function playRandomFrom(list: Track[]) {
    if (!list.length) return;
    const idx = Math.floor(Math.random() * list.length);
    setShuffle(true);
    S.current.shuffle = true;
    void open(list[idx].id, true, 0, list);
  }

  function seekToPosition(position: number) {
    setTime(prev => [position, prev[1]]);
    if (isAndroidApp && nativeHandoff.current) {
      void nativeMediaPlayback
        .seekTo({ position })
        .catch(() => setStatus('Не удалось перемотать нативный трек.'));
    } else if (act.current) {
      act.current.currentTime = position;
    }
  }

  useEffect(() => {
    const els = [a.current!, v.current!];
    const on = (e: Event) => {
      const el = e.target as HTMLMediaElement;
      if (el !== act.current) return;
      if (e.type === 'ended') {
        step(1, true);
      } else if (e.type === 'error') {
        setStatus('Этот файл или поток не воспроизводится на устройстве.');
      } else if (e.type === 'timeupdate') {
        setTime([el.currentTime, el.duration || 0]);
        if (positionReady.current) save('time', el.currentTime);
        if (el.duration > 0 && isFinite(el.duration)) {
          try {
            navigator.mediaSession?.setPositionState({
              duration: el.duration,
              position: Math.min(el.currentTime, el.duration),
              playbackRate: el.playbackRate,
            });
          } catch {
            /* не поддерживается */
          }
        }
      } else if (e.type === 'play') {
        playIntent.current = true;
        setPlaying(true);
        if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        if (!nativeHandoff.current) prepareNativeSession(true, el);
      } else {
        if (pauseOrigin.current) {
          const reason = pauseOrigin.current;
          pauseOrigin.current = null;
          if (reason === 'native handoff') return;
        } else if (isAndroidApp && document.hidden && playIntent.current) {
          void startNativePlayback(el, el.currentTime, true);
          return;
        } else if (document.hidden && playIntent.current) {
          setPlaying(true);
          if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
          if (!backgroundPauseRetry.current) {
            backgroundPauseRetry.current = true;
            el.play().catch(() => {});
          }
          return;
        } else if (playIntent.current && !el.ended) {
          systemPauseAt.current = Date.now();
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
            void startNativePlayback(active, active.currentTime, !active.paused || playIntent.current || justPaused);
          }
          return;
        }
        if (active && active === v.current && !active.paused && a.current) {
          backgroundDirectSwitch.current = true;
          switchMedia(a.current, true);
        }
        return;
      }
      backgroundPauseRetry.current = false;
      if (isAndroidApp && nativeHandoff.current) {
        void returnFromNative();
        return;
      }
      const t = findTrack(S.current.cur);
      if (backgroundDirectSwitch.current && active && active === a.current) {
        backgroundDirectSwitch.current = false;
        const target = t?.video ? v.current! : a.current!;
        if (active !== target) switchMedia(target, playIntent.current || !active.paused);
      } else if (active && active !== v.current && t?.video && v.current) {
        switchMedia(v.current, playIntent.current || !active.paused);
      }
      if (isAndroidApp && act.current?.paused && playIntent.current) start();
    };

    const bye = (e: PageTransitionEvent) => {
      if (!e.persisted) urls.current.forEach(url => URL.revokeObjectURL(url));
    };

    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pagehide', bye);

    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => playFromControl()],
      ['pause', () => pauseByUser('MediaSession')],
      ['nexttrack', () => step(1)],
      ['previoustrack', () => step(-1)],
      [
        'seekto',
        x => {
          if (x.seekTime == null) return;
          if (isAndroidApp && nativeHandoff.current) {
            void nativeMediaPlayback
              .seekTo({ position: x.seekTime })
              .catch(() => setStatus('Не удалось перемотать нативный трек.'));
          } else if (act.current) {
            act.current.currentTime = x.seekTime;
          }
        },
      ],
    ];
    actions.forEach(([k, f]) => {
      try {
        navigator.mediaSession?.setActionHandler(k, f);
      } catch {
        /* пропускаем */
      }
    });

    if (S.current.cur) void open(S.current.cur, false, load('time', 0));

    return () => {
      els.forEach(el => types.forEach(t => el.removeEventListener(t, on)));
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pagehide', bye);
      actions.forEach(([action]) => {
        try {
          navigator.mediaSession?.setActionHandler(action, null);
        } catch {
          /* пропускаем */
        }
      });
    };
  }, []);

  useEffect(() => {
    if (!isAndroidApp) return;
    let disposed = false;
    let listener: PluginListenerHandle | undefined;
    nativeMediaPlayback
      .addListener('mediaControl', ({ action, position, repeat: nativeRepeat, shuffle: nativeShuffle }) => {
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
        if (action === 'play') playFromControl();
        else if (active) pauseByUser('шторка');
      })
      .then(handle => {
        if (disposed) void handle.remove();
        else listener = handle;
      })
      .catch(() => setStatus('Не удалось подключить управление плеером из шторки.'));

    let statusListener: PluginListenerHandle | undefined;
    nativeMediaPlayback
      .addListener('playbackStatus', event => {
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
          } catch {
            /* not supported */
          }
        }
        if (event.error) setStatus(`Нативный MediaPlayer: ${event.error}`);
      })
      .then(handle => {
        if (disposed) void handle.remove();
        else statusListener = handle;
      })
      .catch(() => setStatus('Не удалось получить состояние нативного MediaPlayer.'));

    return () => {
      disposed = true;
      void listener?.remove();
      void statusListener?.remove();
    };
  }, []);

  useEffect(() => {
    save('queue', queue);
    save('library', library);
    save('playlists', playlists);
    save('favorites', favorites);
    save('recents', recents);
    save('meta', meta);
    save('activePlaylist', activePlaylist);
    save('cur', cur);
    save('repeat', repeat);
    save('shuffle', shuffle);
  }, [queue, library, playlists, favorites, recents, meta, activePlaylist, cur, repeat, shuffle]);

  useEffect(() => {
    if (!isAndroidApp) return;
    let disposed = false;
    void nativeMediaPlayback
      .getStatus()
      .then(({ repeat: savedRepeat, shuffle: savedShuffle }) => {
        if (disposed) return;
        if (savedRepeat === 'off' || savedRepeat === 'all' || savedRepeat === 'one') setRepeat(savedRepeat);
        if (typeof savedShuffle === 'boolean') setShuffle(savedShuffle);
      })
      .catch(() => {
        if (!disposed) setStatus('Не удалось загрузить настройки управления из шторки.');
      })
      .finally(() => {
        if (!disposed) nativeModesReady.current = true;
      });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    if (!isAndroidApp || !nativeModesReady.current) return;
    void nativeMediaPlayback.setModes({ repeat, shuffle }).catch(() => {
      setStatus('Не удалось обновить настройки управления в шторке.');
    });
  }, [repeat, shuffle]);

  useEffect(() => {
    let cancelled = false;
    let url = '';
    setCoverUrl('');
    setCoverType('image/png');
    if (cur) {
      getCover(cur)
        .then(blob => {
          if (!cancelled && blob) {
            url = URL.createObjectURL(blob);
            setCoverUrl(url);
            setCoverType(blob.type || 'image/png');
          }
        })
        .catch(() => {
          if (!cancelled) setStatus('Не удалось загрузить обложку.');
        });
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cur, coverRevision]);

  useEffect(() => {
    const t = queue.find(x => x.id === cur) ?? library.find(x => x.id === cur);
    if (t && 'mediaSession' in navigator) {
      const m = meta[t.id];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.name,
        artist: m?.artist?.trim() || 'Sawt',
        album: m?.album?.trim() || '',
        artwork: [{ src: coverUrl || '/icon-512.png', sizes: '512x512', type: coverUrl ? coverType : 'image/png' }],
      });
    }
  }, [cur, queue, library, meta, coverUrl, coverType]);

  useEffect(() => {
    if (!sleep) return;
    const end = Date.now() + sleep * 60000;
    const id = setInterval(() => {
      const left = (end - Date.now()) / 1000;
      const el = act.current;
      if (el && !nativeHandoff.current && left < 5) {
        el.volume = Math.max(0, left / 5);
      }
      if (left <= 0) {
        if (nativeHandoff.current) pauseByUser('таймер сна');
        if (el) {
          if (!el.paused) {
            pauseOrigin.current = 'таймер сна';
            el.pause();
          }
          el.volume = 1;
        }
        setSleep(0);
      }
    }, 200);
    return () => {
      clearInterval(id);
      if (act.current) act.current.volume = 1;
    };
  }, [sleep]);

  const byId = useMemo(() => new Map(library.map(t => [t.id, t])), [library]);
  const selectedPlaylist = useMemo(
    () => playlists.find(p => p.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId],
  );
  const track = useMemo(() => queue.find(x => x.id === cur) ?? byId.get(cur) ?? null, [queue, byId, cur]);
  const menuTrack = useMemo(() => (menuTrackId ? byId.get(menuTrackId) ?? null : null), [byId, menuTrackId]);

  const normalizedQuery = query.trim().toLowerCase();

  const existingArtists = useMemo(() => {
    const names = new Set<string>();
    for (const t of library) {
      const aName = meta[t.id]?.artist?.trim();
      if (aName) names.add(aName);
    }
    return Array.from(names).sort((x, y) => x.localeCompare(y, 'ru', { numeric: true }));
  }, [library, meta]);

  const existingAlbums = useMemo(() => {
    const names = new Set<string>();
    for (const t of library) {
      const alName = meta[t.id]?.album?.trim();
      if (alName) names.add(alName);
    }
    return Array.from(names).sort((x, y) => x.localeCompare(y, 'ru', { numeric: true }));
  }, [library, meta]);

  const artistGroups = useMemo(() => {
    const map = new Map<string, Track[]>();
    for (const t of library) {
      const key = meta[t.id]?.artist?.trim() || UNKNOWN_ARTIST;
      const arr = map.get(key);
      if (arr) arr.push(t);
      else map.set(key, [t]);
    }
    let list = Array.from(map.entries()).map(([name, tracks]) => ({ name, tracks }));
    if (normalizedQuery) {
      list = list.filter(
        g =>
          g.name.toLowerCase().includes(normalizedQuery) ||
          g.tracks.some(t => t.name.toLowerCase().includes(normalizedQuery)),
      );
    }
    return list.sort((x, y) => {
      if (x.name === UNKNOWN_ARTIST && y.name !== UNKNOWN_ARTIST) return 1;
      if (y.name === UNKNOWN_ARTIST && x.name !== UNKNOWN_ARTIST) return -1;
      return x.name.localeCompare(y.name, 'ru', { numeric: true });
    });
  }, [library, meta, normalizedQuery]);

  const albumGroups = useMemo(() => {
    const map = new Map<string, Track[]>();
    for (const t of library) {
      const key = meta[t.id]?.album?.trim() || UNKNOWN_ALBUM;
      const arr = map.get(key);
      if (arr) arr.push(t);
      else map.set(key, [t]);
    }
    let list = Array.from(map.entries()).map(([name, tracks]) => ({ name, tracks }));
    if (normalizedQuery) {
      list = list.filter(
        g =>
          g.name.toLowerCase().includes(normalizedQuery) ||
          g.tracks.some(t => t.name.toLowerCase().includes(normalizedQuery)),
      );
    }
    return list.sort((x, y) => {
      if (x.name === UNKNOWN_ALBUM && y.name !== UNKNOWN_ALBUM) return 1;
      if (y.name === UNKNOWN_ALBUM && x.name !== UNKNOWN_ALBUM) return -1;
      return x.name.localeCompare(y.name, 'ru', { numeric: true });
    });
  }, [library, meta, normalizedQuery]);

  const visibleTracks = useMemo(() => {
    let base: Track[] = [];
    if (view === 'all') base = library;
    else if (view === 'favorites') base = favorites.map(id => byId.get(id)).filter((t): t is Track => !!t);
    else if (view === 'recents') base = recents.map(id => byId.get(id)).filter((t): t is Track => !!t);
    else if (view === 'playlists' && selectedPlaylist) {
      base = selectedPlaylist.trackIds.map(id => byId.get(id)).filter((t): t is Track => !!t);
    } else if (view === 'artists' && selectedArtist !== null) {
      base = library.filter(t => (meta[t.id]?.artist?.trim() || UNKNOWN_ARTIST) === selectedArtist);
    } else if (view === 'albums' && selectedAlbum !== null) {
      base = library.filter(t => (meta[t.id]?.album?.trim() || UNKNOWN_ALBUM) === selectedAlbum);
    }
    const filtered = normalizedQuery
      ? base.filter(t => {
          const m = meta[t.id];
          return (
            t.name.toLowerCase().includes(normalizedQuery) ||
            (m?.artist?.toLowerCase().includes(normalizedQuery) ?? false) ||
            (m?.album?.toLowerCase().includes(normalizedQuery) ?? false)
          );
        })
      : base;
    if (sortMode === 'asc') {
      return [...filtered].sort((x, y) => x.name.localeCompare(y.name, 'ru', { numeric: true }));
    }
    if (sortMode === 'desc') {
      return [...filtered].sort((x, y) => y.name.localeCompare(x.name, 'ru', { numeric: true }));
    }
    return filtered;
  }, [view, library, favorites, recents, byId, selectedPlaylist, selectedArtist, selectedAlbum, meta, normalizedQuery, sortMode]);

  const filteredPlaylists = useMemo(
    () => (normalizedQuery ? playlists.filter(p => p.name.toLowerCase().includes(normalizedQuery)) : playlists),
    [playlists, normalizedQuery],
  );

  const validFavoritesCount = useMemo(() => favorites.filter(id => byId.has(id)).length, [favorites, byId]);
  const validRecentsCount = useMemo(() => recents.filter(id => byId.has(id)).length, [recents, byId]);

  const showTrackSection =
    view === 'all' ||
    view === 'favorites' ||
    view === 'recents' ||
    (view === 'playlists' && selectedPlaylist !== null) ||
    (view === 'artists' && selectedArtist !== null) ||
    (view === 'albums' && selectedAlbum !== null);

  const maxDuration = isFinite(time[1]) && time[1] > 0 ? time[1] : 0;
  const progressPercent = maxDuration > 0
  ? Math.min(100, Math.max(0, (time[0] / maxDuration) * 100))
  : 0;
  return (
    <div className="min-h-screen bg-[#0f1f24] text-[#e8f0ee]">
      <audio ref={a} />
      <video ref={v} playsInline className="hidden" />

      <datalist id="sawt-artists">
        {existingArtists.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="sawt-albums">
        {existingAlbums.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <main className="mx-auto max-w-xl px-4 pb-28 pt-4">
        {/* Верхняя шапка */}
        <header className="mb-3 flex items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Sawt</h1>
          <div className="flex items-center gap-2">
            <label className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#e3b65c] px-3.5 text-sm font-medium text-[#0f1f24]">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Файлы
              <input
                hidden
                multiple
                type="file"
                accept="audio/*,video/*,.flac,.m4a,.mkv"
                onChange={e => {
                  void add(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => setLinkOpen(true)}
              className="inline-flex h-9 items-center rounded-full bg-[#1d353c] px-3.5 text-sm font-medium text-[#e8f0ee]"
            >
              Ссылка
            </button>
          </div>
        </header>

        {/* Поиск */}
        <div className="relative mb-4">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Поиск треков, исполнителей и альбомов..."
            className="h-11 w-full rounded-full bg-[#1d353c] pl-10 pr-10 text-sm text-[#e8f0ee] placeholder:text-white/45"
          />
          {query && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white/75"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Три карточки быстрого доступа */}
        <section className="mb-5 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setView('favorites')}
            style={{ background: 'linear-gradient(135deg, #9b2d56 0%, #4d192f 100%)' }}
            className={`flex h-20 flex-col justify-between rounded-2xl p-3 text-left text-white transition ${
              view === 'favorites' ? 'ring-2 ring-[#e3b65c]' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                <path d="M12 21s-7-4.6-9.3-8.7C1 9.1 2.7 5 6.8 5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 4.1 0 5.8 4.1 4.1 7.3C19 16.4 12 21 12 21Z" />
              </svg>
              <span className="text-xs font-medium text-white/80">{validFavoritesCount}</span>
            </div>
            <span className="truncate text-sm font-semibold">Избранные</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setView('playlists');
              setSelectedPlaylistId('');
            }}
            style={{ background: 'linear-gradient(135deg, #215e6b 0%, #123139 100%)' }}
            className={`flex h-20 flex-col justify-between rounded-2xl p-3 text-left text-white transition ${
              view === 'playlists' ? 'ring-2 ring-[#e3b65c]' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              </svg>
              <span className="text-xs font-medium text-white/80">{playlists.length}</span>
            </div>
            <span className="truncate text-sm font-semibold">Плейлисты</span>
          </button>

          <button
            type="button"
            onClick={() => setView('recents')}
            style={{ background: 'linear-gradient(135deg, #5649b0 0%, #2a2264 100%)' }}
            className={`flex h-20 flex-col justify-between rounded-2xl p-3 text-left text-white transition ${
              view === 'recents' ? 'ring-2 ring-[#e3b65c]' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              <span className="text-xs font-medium text-white/80">{validRecentsCount}</span>
            </div>
            <span className="truncate text-sm font-semibold">Недавние</span>
          </button>
        </section>

        {/* Статус / уведомления */}
        {status && (
          <div role="status" className="mb-3 flex items-start justify-between gap-2 rounded-xl bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
            <span>{status}</span>
            <button type="button" aria-label="Скрыть уведомление" onClick={() => setStatus('')} className="shrink-0 text-amber-200/80">
              ✕
            </button>
          </div>
        )}

        {/* Вкладки */}
        <nav className="mb-3 flex items-center justify-between gap-2">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setView('all')}
              className={`h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition ${
                view === 'all' ? 'bg-[#e3b65c] text-[#0f1f24]' : 'bg-transparent text-white/65'
              }`}
            >
              Треки
            </button>
            <button
              type="button"
              onClick={() => {
                setView('artists');
                setSelectedArtist(null);
              }}
              className={`h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition ${
                view === 'artists' ? 'bg-[#e3b65c] text-[#0f1f24]' : 'bg-transparent text-white/65'
              }`}
            >
              Исполнители
            </button>
            <button
              type="button"
              onClick={() => {
                setView('albums');
                setSelectedAlbum(null);
              }}
              className={`h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition ${
                view === 'albums' ? 'bg-[#e3b65c] text-[#0f1f24]' : 'bg-transparent text-white/65'
              }`}
            >
              Альбомы
            </button>
          </div>
          {view === 'all' && library.length > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className="h-8 shrink-0 rounded-full px-2.5 text-xs text-white/45 hover:text-rose-300"
            >
              Очистить
            </button>
          )}
        </nav>

        {/* Заголовки подразделов */}
        {(view === 'favorites' || view === 'recents') && (
          <div className="mb-2 flex items-center gap-2 text-sm text-white/75">
            <button
              type="button"
              onClick={() => setView('all')}
              className="rounded-lg bg-[#1d353c] px-2.5 py-1 text-xs font-medium text-white/85"
            >
              ← Все
            </button>
            <span className="font-semibold text-white">{view === 'favorites' ? 'Избранные' : 'Недавние'}</span>
          </div>
        )}

        {view === 'playlists' && selectedPlaylist && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#1d353c]/70 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedPlaylistId('')}
                className="rounded-lg bg-[#0f1f24]/60 px-2.5 py-1 text-xs font-medium text-white/85"
              >
                ← Назад
              </button>
              <span className="truncate font-semibold">{selectedPlaylist.name}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlaylistManageOpen(true)}
                className="rounded-lg bg-[#e3b65c] px-2.5 py-1 text-xs font-semibold text-[#0f1f24]"
              >
                + Треки
              </button>
              <button
                type="button"
                aria-label={`Удалить плейлист ${selectedPlaylist.name}`}
                onClick={() => deletePlaylist(selectedPlaylist.id)}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0f1f24]/60 text-white/70 hover:text-rose-300"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {view === 'artists' && selectedArtist !== null && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-[#1d353c]/70 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedArtist(null)}
                className="shrink-0 rounded-lg bg-[#0f1f24]/60 px-2.5 py-1 text-xs font-medium text-white/85"
              >
                ← Назад
              </button>
              <span className="truncate font-semibold">{selectedArtist}</span>
            </div>
            <span className="shrink-0 text-xs text-white/55">Треков: {visibleTracks.length}</span>
          </div>
        )}

        {view === 'albums' && selectedAlbum !== null && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-[#1d353c]/70 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedAlbum(null)}
                className="shrink-0 rounded-lg bg-[#0f1f24]/60 px-2.5 py-1 text-xs font-medium text-white/85"
              >
                ← Назад
              </button>
              <span className="truncate font-semibold">{selectedAlbum}</span>
            </div>
            <span className="shrink-0 text-xs text-white/55">Треков: {visibleTracks.length}</span>
          </div>
        )}

        {/* Список плейлистов */}
        {view === 'playlists' && !selectedPlaylist && (
          <section className="space-y-3">
            <form
              className="flex gap-2"
              onSubmit={e => {
                e.preventDefault();
                createPlaylist(newPlaylistName);
              }}
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={e => setNewPlaylistName(e.target.value)}
                maxLength={80}
                placeholder="Название нового плейлиста"
                className="h-11 flex-1 rounded-xl bg-[#1d353c] px-3.5 text-sm text-[#e8f0ee] placeholder:text-white/45"
              />
              <button
                type="submit"
                className="h-11 rounded-xl bg-[#e3b65c] px-4 text-sm font-semibold text-[#0f1f24]"
              >
                Создать
              </button>
            </form>

            {filteredPlaylists.length === 0 ? (
              <p className="py-8 text-center text-sm text-white/50">
                {playlists.length ? 'Плейлисты не найдены.' : 'Плейлистов пока нет. Создайте первый выше.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {filteredPlaylists.map(p => {
                  const pTracks = p.trackIds.map(id => byId.get(id)).filter((t): t is Track => !!t);
                  return (
                    <li
                      key={p.id}
                      onClick={() => {
                        setSelectedPlaylistId(p.id);
                        setActivePlaylist(p.id);
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-2xl bg-[#1d353c]/75 p-2.5 transition active:bg-[#1d353c]"
                    >
                      <div
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white/85"
                        style={{ background: coverGradient(p.id) }}
                      >
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 6h16M4 12h12M4 18h8" />
                        </svg>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{p.name}</p>
                        <p className="text-xs text-white/50">Треков: {pTracks.length}</p>
                      </div>
                      {pTracks.length > 0 && (
                        <button
                          type="button"
                          aria-label={`Воспроизвести плейлист ${p.name}`}
                          onClick={e => {
                            e.stopPropagation();
                            void open(pTracks[0].id, true, 0, pTracks);
                          }}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e3b65c] text-[#0f1f24]"
                        >
                          <svg viewBox="0 0 24 24" className="h-4 w-4 translate-x-[1px]" fill="currentColor">
                            <path d="M6 4l15 8-15 8V4z" />
                          </svg>
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Удалить плейлист ${p.name}`}
                        onClick={e => {
                          e.stopPropagation();
                          deletePlaylist(p.id);
                        }}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/55 hover:text-rose-300"
                      >
                        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                        </svg>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* Список исполнителей */}
        {view === 'artists' && selectedArtist === null && (
          <section>
            {artistGroups.length === 0 ? (
              <p className="py-12 text-center text-sm text-white/50">
                {library.length
                  ? 'Исполнители не найдены.'
                  : 'Добавьте треки, чтобы увидеть исполнителей. Указать исполнителя можно в меню ⋮ у трека.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {artistGroups.map(g => (
                  <li
                    key={g.name}
                    onClick={() => setSelectedArtist(g.name)}
                    className="flex cursor-pointer items-center gap-3 rounded-2xl bg-[#1d353c]/75 p-2.5 transition active:bg-[#1d353c]"
                  >
                    <div
                      aria-hidden="true"
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white/85"
                      style={{ background: coverGradient(`artist:${g.name}`) }}
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="8" r="4" />
                        <path d="M4 20c1.6-3.8 4.8-5.5 8-5.5s6.4 1.7 8 5.5" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{g.name}</p>
                      <p className="text-xs text-white/50">Треков: {g.tracks.length}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Воспроизвести исполнителя ${g.name}`}
                      onClick={e => {
                        e.stopPropagation();
                        void open(g.tracks[0].id, true, 0, g.tracks);
                      }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e3b65c] text-[#0f1f24]"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 translate-x-[1px]" fill="currentColor">
                        <path d="M6 4l15 8-15 8V4z" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Список альбомов */}
        {view === 'albums' && selectedAlbum === null && (
          <section>
            {albumGroups.length === 0 ? (
              <p className="py-12 text-center text-sm text-white/50">
                {library.length
                  ? 'Альбомы не найдены.'
                  : 'Добавьте треки, чтобы увидеть альбомы. Указать альбом можно в меню ⋮ у трека.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {albumGroups.map(g => (
                  <li
                    key={g.name}
                    onClick={() => setSelectedAlbum(g.name)}
                    className="flex cursor-pointer items-center gap-3 rounded-2xl bg-[#1d353c]/75 p-2.5 transition active:bg-[#1d353c]"
                  >
                    <div
                      aria-hidden="true"
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white/85"
                      style={{ background: coverGradient(`album:${g.name}`) }}
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <circle cx="12" cy="12" r="2.5" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{g.name}</p>
                      <p className="text-xs text-white/50">Треков: {g.tracks.length}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Воспроизвести альбом ${g.name}`}
                      onClick={e => {
                        e.stopPropagation();
                        void open(g.tracks[0].id, true, 0, g.tracks);
                      }}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e3b65c] text-[#0f1f24]"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 translate-x-[1px]" fill="currentColor">
                        <path d="M6 4l15 8-15 8V4z" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Панель «В случайном порядке» + список треков */}
        {showTrackSection && (
          <section>
            <div className="mb-2 flex items-center justify-between gap-2 py-1">
              <button
                type="button"
                disabled={!visibleTracks.length}
                onClick={() => playRandomFrom(visibleTracks)}
                className="flex items-center gap-2.5 text-sm font-semibold text-[#e8f0ee] disabled:opacity-40"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e3b65c] text-[#0f1f24]">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 translate-x-[1px]" fill="currentColor">
                    <path d="M6 4l15 8-15 8V4z" />
                  </svg>
                </span>
                <span>В случайном порядке</span>
              </button>

              <button
                type="button"
                onClick={cycleSort}
                aria-label="Сортировка треков"
                className={`inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-medium ${
                  sortMode === 'default' ? 'text-white/65' : 'bg-[#1d353c] text-[#e3b65c]'
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 18V6M5 9l3-3 3 3M16 6v12M13 15l3 3 3-3" />
                </svg>
                {sortMode === 'asc' && <span>А–Я</span>}
                {sortMode === 'desc' && <span>Я–А</span>}
              </button>
            </div>

            {visibleTracks.length === 0 ? (
              <div className="py-12 text-center text-sm text-white/50">
                {normalizedQuery
                  ? 'По запросу ничего не найдено.'
                  : view === 'favorites'
                    ? 'В избранном пока пусто. Нажмите ⋮ у трека, чтобы добавить.'
                    : view === 'recents'
                      ? 'Здесь появятся треки, которые вы включали.'
                      : view === 'playlists'
                        ? 'В этом плейлисте пока нет треков. Нажмите «+ Треки».'
                        : view === 'artists' || view === 'albums'
                          ? 'Здесь пока нет треков.'
                          : 'Добавьте аудиофайлы или ссылку на поток сверху.'}
              </div>
            ) : (
              <ul className="space-y-1">
                {visibleTracks.map(t => {
                  const isCurrent = t.id === cur;
                  const isFav = favorites.includes(t.id);
                  return (
                    <li
                      key={t.id}
                      onClick={() => void open(t.id, true, 0, visibleTracks)}
                      className={`flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 transition ${
                        isCurrent ? 'bg-[#1d353c]' : 'active:bg-[#1d353c]/60'
                      }`}
                    >
                      <TrackThumb track={t} revision={coverRevision} className="h-12 w-12 rounded-xl" />
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-sm font-medium ${isCurrent ? 'text-[#e3b65c]' : 'text-[#e8f0ee]'}`}>
                          {t.name}
                        </p>
                        <p className="flex items-center gap-1.5 text-xs text-white/50">
                          <span className="truncate">{trackSubtitle(t, meta)}</span>
                          {isFav && (
                            <svg viewBox="0 0 24 24" className="h-3 w-3 shrink-0 text-[#d95b83]" fill="currentColor">
                              <path d="M12 21s-7-4.6-9.3-8.7C1 9.1 2.7 5 6.8 5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 4.1 0 5.8 4.1 4.1 7.3C19 16.4 12 21 12 21Z" />
                            </svg>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Действия для ${t.name}`}
                        onClick={e => {
                          e.stopPropagation();
                          setMenuTrackId(t.id);
                        }}
                        className="flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
                      >
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                          <circle cx="12" cy="5" r="1.8" />
                          <circle cx="12" cy="12" r="1.8" />
                          <circle cx="12" cy="19" r="1.8" />
                        </svg>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </main>

      {/* Плавающий мини-плеер */}
      {track && (
        <div className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto max-w-xl">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setPlayerOpen(true)}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setPlayerOpen(true);
              }
            }}
            className="flex cursor-pointer items-center gap-3 rounded-full border border-white/10 bg-[#1d353c]/95 p-1.5 pr-2 shadow-2xl backdrop-blur-md"
          >
            <TrackThumb
              track={track}
              revision={coverRevision}
              className="h-11 w-11 rounded-full"
              iconClassName="h-5 w-5"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[#e8f0ee]">{track.name}</p>
              <p className="text-xs text-white/55">
                {clock(time[0])} / {isFinite(time[1]) ? clock(time[1]) : 'эфир'}
              </p>
            </div>
            <button
              type="button"
              aria-label={playing ? 'Пауза' : 'Играть'}
              onClick={e => {
                e.stopPropagation();
                if (playing) pauseByUser('мини-плеер');
                else if (nativeHandoff.current) playFromControl();
                else if (act.current) start();
                else void open(track.id, true);
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e3b65c] text-[#0f1f24]"
            >
              {playing ? (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                  <rect x="6" y="4" width="4.5" height="16" rx="1" />
                  <rect x="13.5" y="4" width="4.5" height="16" rx="1" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-5 w-5 translate-x-[1px]" fill="currentColor">
                  <path d="M6 4l15 8-15 8V4z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              aria-label="Следующий трек"
              onClick={e => {
                e.stopPropagation();
                step(1);
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/85"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                <path d="M5 4l10 8-10 8V4zM17 4h2.5v16H17V4z" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* Полноэкранный плеер */}
      {playerOpen && track && (
        <div
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#0f1f24] px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]"
        >
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
            <div className="mb-4 flex items-center justify-between">
              <button
                type="button"
                aria-label="Свернуть плеер"
                onClick={() => setPlayerOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1d353c] text-white/85"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <span className="text-xs font-medium uppercase tracking-wider text-white/50">Сейчас играет</span>
              <button
                type="button"
                aria-label={favorites.includes(track.id) ? 'Убрать из избранного' : 'В избранное'}
                onClick={() => toggleFavorite(track.id)}
                className={`flex h-10 w-10 items-center justify-center rounded-full bg-[#1d353c] ${
                  favorites.includes(track.id) ? 'text-[#e35c86]' : 'text-white/75'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill={favorites.includes(track.id) ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M12 21s-7-4.6-9.3-8.7C1 9.1 2.7 5 6.8 5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 4.1 0 5.8 4.1 4.1 7.3C19 16.4 12 21 12 21Z" />
                </svg>
              </button>
            </div>

            <div className="my-auto flex flex-col items-center">
              <TrackThumb
                track={track}
                revision={coverRevision}
                className="mb-6 aspect-square w-full max-w-[260px] rounded-3xl shadow-2xl"
                iconClassName="h-16 w-16"
              />
              <h2 className="mb-1 line-clamp-2 w-full text-center text-lg font-semibold leading-snug">
                {track.name}
              </h2>
              <p className="mb-5 text-xs text-white/50">{trackSubtitle(track, meta)}</p>

              {status && (
                <p role="status" className="mb-3 w-full rounded-xl bg-amber-500/15 px-3 py-2 text-center text-xs text-amber-200">
                  {status}
                </p>
              )}

              {/* Полоса перемотки */}
              <div className="mb-5 w-full">
                <input
                  type="range"
                  aria-label="Позиция"
                  className="sawt-range w-full"
                  min={0}
                  max={maxDuration}
                  step={0.5}
                  disabled={!maxDuration}
                  value={Math.min(time[0], maxDuration || time[0])}
                  onChange={e => seekToPosition(+e.target.value)}
                  style={{

background: `linear-gradient(to right, #e3b65c 0%, #e3b65c ${progressPercent}%, rgba(255,255,255,0.16) ${progressPercent}%, rgba(255,255,255,0.16) 100%)`

}}
                />
                <div className="mt-1.5 flex justify-between text-xs text-white/55">
                  <span>{clock(time[0])}</span>
                  <span>{isFinite(time[1]) ? clock(time[1]) : 'эфир'}</span>
                </div>
              </div>

              {/* Основные кнопки управления */}
              <div className="mb-6 flex w-full items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Вперемешку"
                  aria-pressed={shuffle}
                  onClick={() => setShuffle(!shuffle)}
                  className={`flex h-11 w-11 items-center justify-center rounded-full ${
                    shuffle ? 'bg-[#e3b65c]/20 text-[#e3b65c]' : 'text-white/70'
                  }`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1d353c] text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                    <path d="M19 4 9 12l10 8V4zM4.5 4H7v16H4.5V4z" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-label="Играть или пауза"
                  onClick={() => {
                    if (playing) pauseByUser('полный плеер');
                    else if (nativeHandoff.current) playFromControl();
                    else if (act.current) start();
                    else void open(track.id, true);
                  }}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-[#e3b65c] text-[#0f1f24] shadow-lg"
                >
                  {playing ? (
                    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor">
                      <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                      <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-7 w-7 translate-x-[1.5px]" fill="currentColor">
                      <path d="M6 4l15 8-15 8V4z" />
                    </svg>
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Дальше"
                  onClick={() => step(1)}
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1d353c] text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                    <path d="M5 4l10 8-10 8V4zM17 4h2.5v16H17V4z" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-label={repeat === 'one' ? 'Повтор одного трека' : repeat === 'all' ? 'Повтор плейлиста' : 'Повтор выключен'}
                  aria-pressed={repeat !== 'off'}
                  onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
                  className={`flex h-11 w-11 items-center justify-center rounded-full ${
                    repeat !== 'off' ? 'bg-[#e3b65c]/20 text-[#e3b65c]' : 'text-white/70'
                  }`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m17 2 4 4-4 4" />
                    <path d="M3 11V9a3 3 0 0 1 3-3h15" />
                    <path d="m7 22-4-4 4-4" />
                    <path d="M21 13v2a3 3 0 0 1-3 3H3" />
                    {repeat === 'one' && (
                      <text x="10" y="15" fill="currentColor" stroke="none" fontSize="8" fontWeight="bold">
                        1
                      </text>
                    )}
                  </svg>
                </button>
              </div>

              {/* Таймер сна */}
              <div className="flex w-full items-center justify-between gap-2 rounded-2xl bg-[#1d353c]/70 p-3.5">
                <span className="text-xs text-white/65">Таймер сна</span>
                <select
                  value={sleep}
                  onChange={e => setSleep(+e.target.value)}
                  className="h-9 rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee]"
                >
                  {[0, 10, 20, 30, 60].map(m => (
                    <option key={m} value={m}>
                      {m ? `${m} мин` : 'Выключен'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Меню действий трека (⋮) */}
      {menuTrack && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
          onClick={() => setMenuTrackId(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-xl space-y-3 overflow-y-auto rounded-t-3xl bg-[#162a30] p-4 pb-[max(20px,env(safe-area-inset-bottom))]"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-white/10 pb-3">
              <TrackThumb track={menuTrack} revision={coverRevision} className="h-11 w-11 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{menuTrack.name}</p>
                <p className="truncate text-xs text-white/50">{trackSubtitle(menuTrack, meta)}</p>
              </div>
            </div>
            <label className="block space-y-1">
              <span className="block text-[11px] text-white/55">Название</span>
              <input
                type="text"
                maxLength={120}
                value={menuTrack.name}
                onChange={e => renameTrack(menuTrack.id, e.target.value)}
                onBlur={e => {
                  const trimmed = e.target.value.trim();
                  if (trimmed !== menuTrack.name) renameTrack(menuTrack.id, trimmed || menuTrack.name);
                }}
                placeholder="Название трека"
                className="h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee] placeholder:text-white/35"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] text-white/55">Исполнитель</span>
                <input
                  type="text"
                  list="sawt-artists"
                  maxLength={80}
                  value={meta[menuTrack.id]?.artist ?? ''}
                  onChange={e => updateTrackMeta(menuTrack.id, { artist: e.target.value })}
                  placeholder={UNKNOWN_ARTIST}
                  className="h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee] placeholder:text-white/35"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-white/55">Альбом</span>
                <input
                  type="text"
                  list="sawt-albums"
                  maxLength={80}
                  value={meta[menuTrack.id]?.album ?? ''}
                  onChange={e => updateTrackMeta(menuTrack.id, { album: e.target.value })}
                  placeholder={UNKNOWN_ALBUM}
                  className="h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee] placeholder:text-white/35"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => toggleFavorite(menuTrack.id)}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1d353c] text-sm font-medium"
              >
                {favorites.includes(menuTrack.id) ? 'Убрать из избранного' : 'В избранное'}
              </button>
              <label className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1d353c] text-sm font-medium">
                Обложка
                <input
                  hidden
                  type="file"
                  accept="image/*"
                  onChange={e => {
                    void setTrackCover(menuTrack.id, e.target.files?.[0]);
                    e.target.value = '';
                    setMenuTrackId(null);
                  }}
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-white/55">Плейлисты</p>
              {playlists.length === 0 ? (
                <p className="text-xs text-white/40">Создайте плейлист через карточку «Плейлисты».</p>
              ) : (
                <div className="max-h-40 space-y-1 overflow-auto">
                  {playlists.map(p => {
                    const checked = p.trackIds.includes(menuTrack.id);
                    return (
                      <label
                        key={p.id}
                        className="flex h-10 cursor-pointer items-center gap-2.5 rounded-xl bg-[#0f1f24]/60 px-3 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={e => togglePlaylistTrack(p.id, menuTrack.id, e.target.checked)}
                          className="h-4 w-4 accent-[#e3b65c]"
                        />
                        <span className="truncate">{p.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {view === 'playlists' && selectedPlaylist && (
              <button
                type="button"
                onClick={() => {
                  togglePlaylistTrack(selectedPlaylist.id, menuTrack.id, false);
                  setMenuTrackId(null);
                }}
                className="flex h-11 w-full items-center justify-center rounded-xl bg-[#1d353c] text-sm font-medium text-amber-200"
              >
                Убрать из плейлиста «{selectedPlaylist.name}»
              </button>
            )}

            <button
              type="button"
              onClick={() => remove(menuTrack.id)}
              className="flex h-11 w-full items-center justify-center rounded-xl bg-rose-500/15 text-sm font-medium text-rose-300"
            >
              Удалить трек
            </button>
            <button
              type="button"
              onClick={() => setMenuTrackId(null)}
              className="flex h-11 w-full items-center justify-center rounded-xl bg-white/10 text-sm font-medium"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      {/* Выбор треков для открытого плейлиста */}
      {playlistManageOpen && selectedPlaylist && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
          onClick={() => setPlaylistManageOpen(false)}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-xl flex-col gap-3 rounded-t-3xl bg-[#162a30] p-4 pb-[max(20px,env(safe-area-inset-bottom))]"
            onClick={e => e.stopPropagation()}
          >
            <h2 className="text-base font-semibold">Треки в «{selectedPlaylist.name}»</h2>
            {library.length === 0 ? (
              <p className="py-6 text-center text-sm text-white/50">Сначала добавьте аудиофайлы.</p>
            ) : (
              <ul className="space-y-1.5 overflow-auto">
                {library.map(t => (
                  <li key={t.id}>
                    <label className="flex h-12 cursor-pointer items-center gap-3 rounded-xl bg-[#0f1f24]/60 px-3">
                      <input
                        type="checkbox"
                        checked={selectedPlaylist.trackIds.includes(t.id)}
                        onChange={e => togglePlaylistTrack(selectedPlaylist.id, t.id, e.target.checked)}
                        className="h-4 w-4 accent-[#e3b65c]"
                      />
                      <span className="truncate text-sm">{t.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => setPlaylistManageOpen(false)}
              className="h-11 rounded-xl bg-[#e3b65c] text-sm font-semibold text-[#0f1f24]"
            >
              Готово
            </button>
          </div>
        </div>
      )}

      {/* Добавление по ссылке */}
      {linkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setLinkOpen(false)}
        >
          <form
            className="w-full max-w-sm space-y-3 rounded-2xl bg-[#162a30] p-4"
            onClick={e => e.stopPropagation()}
            onSubmit={e => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const url = String(data.get('url') ?? '').trim();
              const title = String(data.get('title') ?? '').trim();
              const rawArtist = String(data.get('artist') ?? '').trim();
              const rawAlbum = String(data.get('album') ?? '').trim();
              if (!url) return;
              const item: Track = {
                id: crypto.randomUUID(),
                name: title || url,
                url,
                video: /\.(mp4|webm|mkv)(\?|$)/i.test(url),
              };
              const artist =
                rawArtist ||
                (view === 'artists' && selectedArtist && selectedArtist !== UNKNOWN_ARTIST ? selectedArtist : '');
              const album =
                rawAlbum ||
                (view === 'albums' && selectedAlbum && selectedAlbum !== UNKNOWN_ALBUM ? selectedAlbum : '');
              setLibrary(items => [...items, item]);
              if (artist || album) {
                setMeta(prev => ({
                  ...prev,
                  [item.id]: {
                    ...(artist ? { artist } : {}),
                    ...(album ? { album } : {}),
                  },
                }));
              }
              if (view === 'playlists' && selectedPlaylistId) {
                setPlaylists(items =>
                  items.map(p => (p.id === selectedPlaylistId ? { ...p, trackIds: [...p.trackIds, item.id] } : p)),
                );
              } else {
                setQueue(items => [...items, item]);
                if (view === 'favorites' || view === 'recents') setView('all');
              }
              form.reset();
              setLinkOpen(false);
            }}
          >
            <h2 className="text-base font-semibold">Добавить ссылку</h2>
            <input
              name="url"
              type="url"
              required
              placeholder="https://..."
              className="h-11 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee] placeholder:text-white/40"
            />
            <input
              name="title"
              type="text"
              maxLength={100}
              placeholder="Название (необязательно)"
              className="h-11 w-full rounded-xl bg-[#0f1f24] px-3 text-sm text-[#e8f0ee] placeholder:text-white/40"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                name="artist"
                type="text"
                list="sawt-artists"
                maxLength={80}
                placeholder="Исполнитель"
                className="h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee] placeholder:text-white/40"
              />
              <input
                name="album"
                type="text"
                list="sawt-albums"
                maxLength={80}
                placeholder="Альбом"
                className="h-10 w-full rounded-xl bg-[#0f1f24] px-3 text-xs text-[#e8f0ee] placeholder:text-white/40"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="h-11 flex-1 rounded-xl bg-[#e3b65c] text-sm font-semibold text-[#0f1f24]"
              >
                Добавить
              </button>
              <button
                type="button"
                onClick={() => setLinkOpen(false)}
                className="h-11 flex-1 rounded-xl bg-white/10 text-sm font-medium"
              >
                Отмена
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}