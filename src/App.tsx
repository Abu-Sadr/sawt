import { useEffect, useRef, useState } from 'react';
import Equalizer from './components/Equalizer';
import Visualizer from './components/Visualizer';
import { init, resume, type Dsp } from './audio/engine';
import { makeBands } from './audio/presets';
import { load, save, getFile, putFile, delFile, getCover, putCover, delCover, delFiles, type Track } from './storage';

type Repeat = 'off' | 'all' | 'one';
type Playlist = { id: string; name: string; trackIds: string[] };
type AudioTrackInfo = { label: string; language: string; enabled: boolean };
type VideoWithAudioTracks = HTMLVideoElement & { audioTracks?: ArrayLike<AudioTrackInfo> };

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
  const [dsp, setDsp] = useState<Dsp>(() => load('dsp', { bands: makeBands(10), bass: 0, cut: 90, guard: true, bypass: false }));
  const [direct, setDirect] = useState(() => load('direct', false));
  const [soundOnly, setSoundOnly] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState([0, 0]);
  const [status, setStatus] = useState('');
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
  const linkDlg = useRef<HTMLDialogElement>(null), playlistDlg = useRef<HTMLDialogElement>(null);
  const S = useRef({ queue, cur, repeat, shuffle, direct, soundOnly, volume, dsp, playlists, activePlaylist, library });
  S.current = { queue, cur, repeat, shuffle, direct, soundOnly, volume, dsp, playlists, activePlaylist, library };

  const start = () => {
    const el = act.current;
    if (!el) return;
    if (el !== d.current && !init(el, S.current.dsp)) setStatus('Web Audio недоступно; воспроизведение напрямую.');
    resume();
    el.play().catch(() => {
      if (act.current === el) setStatus(document.hidden
        ? 'Браузер заблокировал фоновое воспроизведение. Включите «Только звук» заранее или нажмите ▶.'
        : 'Браузер заблокировал воспроизведение. Нажмите ▶, чтобы начать.');
    });
  };

  function switchMedia(target: HTMLMediaElement, play: boolean) {
    const current = act.current;
    if (!current || current === target) return;
    const t = S.current.queue.find(x => x.id === S.current.cur);
    const source = current.currentSrc || current.src;
    if (!source || !t) return;
    const at = current.currentTime;
    const my = ++token.current;
    positionReady.current = false;
    playIntent.current = play;
    act.current = null;
    [a.current, d.current, v.current].forEach(media => {
      if (!media) return;
      media.onloadedmetadata = null;
      media.pause();
    });
    setPlaying(false);
    act.current = target;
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
      if (target !== d.current && !init(target, S.current.dsp)) setStatus('Web Audio недоступно; воспроизведение напрямую.');
      resume();
      target.play().catch(() => {
        if (act.current === target) setStatus(document.hidden
          ? 'Браузер заблокировал фоновое воспроизведение. Включите «Только звук» заранее или нажмите ▶.'
          : 'Браузер заблокировал воспроизведение. Нажмите ▶, чтобы начать.');
      });
    }
  }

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
    positionReady.current = false;
    S.current.cur = id; setCur(id);
    act.current = null;
    playIntent.current = play;
    [a.current, d.current, v.current].forEach(media => {
      if (!media) return;
      media.onloadedmetadata = null;
      media.pause();
    });
    setPlaying(false);
    let url = t.url ?? urls.current.get(id);
    if (!url) {
      const f = await getFile(id).catch(() => undefined);
      if (my !== token.current) return;
      if (!f) return setStatus('Файл не сохранён. Добавьте его заново.');
      url = URL.createObjectURL(f); urls.current.set(id, url);
    }
    const el: HTMLMediaElement = t.video && !S.current.soundOnly && !document.hidden
      ? v.current!
      : S.current.direct ? d.current! : a.current!;
    act.current = el;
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
    const { queue: q, cur: c, repeat: r, shuffle: s } = S.current;
    if (!q.length) return;
    if (ended && r === 'one') { act.current!.currentTime = 0; return start(); }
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
    const on = (e: Event) => {
      const el = e.target as HTMLMediaElement;
      if (el !== act.current) return;
      if (e.type === 'ended') step(1, true);
      else if (e.type === 'error') {
        if (el === a.current && el.crossOrigin) { setDirect(true); S.current.direct = true; open(S.current.cur, true); }
        else setStatus('Этот файл или поток не воспроизводится на устройстве.');
      } else if (e.type === 'timeupdate') {
        setTime([el.currentTime, el.duration || 0]);
        if (positionReady.current) save('time', el.currentTime);
        if (el.duration > 0 && isFinite(el.duration)) try { navigator.mediaSession?.setPositionState({ duration: el.duration, position: Math.min(el.currentTime, el.duration), playbackRate: el.playbackRate }); } catch { /* не поддерживается */ }
      } else {
        playIntent.current = !el.paused;
        setPlaying(!el.paused);
        if (navigator.mediaSession) navigator.mediaSession.playbackState = el.paused ? 'paused' : 'playing';
      }
    };
    const types = ['ended', 'error', 'timeupdate', 'play', 'pause'];
    els.forEach(el => types.forEach(t => el.addEventListener(t, on)));
    const wake = () => {
      const active = act.current;
      if (document.visibilityState === 'hidden') {
        if (active && active === v.current && !active.paused) switchMedia(S.current.direct ? d.current! : a.current!, true);
        else if (active && !active.paused) resume();
        return;
      }
      const t = S.current.queue.find(x => x.id === S.current.cur);
      if (active && active !== v.current && t?.video && !S.current.soundOnly) {
        switchMedia(v.current!, playIntent.current || !active.paused);
      }
      if (act.current && !act.current.paused) resume();
    };
    const bye = (e: PageTransitionEvent) => { if (!e.persisted) urls.current.forEach(url => URL.revokeObjectURL(url)); };
    document.addEventListener('visibilitychange', wake); document.addEventListener('pointerdown', resume); window.addEventListener('pagehide', bye);
    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [['play', () => start()], ['pause', () => act.current?.pause()], ['nexttrack', () => step(1)], ['previoustrack', () => step(-1)], ['seekto', x => { if (act.current && x.seekTime != null) act.current.currentTime = x.seekTime; }]];
    actions.forEach(([k, f]) => { try { navigator.mediaSession?.setActionHandler(k, f); } catch { /* пропускаем */ } });
    if (S.current.cur) open(S.current.cur, false, load('time', 0));
    return () => {
      els.forEach(el => types.forEach(t => el.removeEventListener(t, on)));
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('pointerdown', resume);
      window.removeEventListener('pagehide', bye);
      actions.forEach(([action]) => { try { navigator.mediaSession?.setActionHandler(action, null); } catch { /* пропускаем */ } });
    };
  }, []);

  useEffect(() => {
    save('queue', queue); save('library', library); save('playlists', playlists); save('activePlaylist', activePlaylist);
    save('cur', cur); save('repeat', repeat); save('shuffle', shuffle); save('volume', volume); save('dsp', dsp); save('direct', direct);
  }, [queue, library, playlists, activePlaylist, cur, repeat, shuffle, volume, dsp, direct]);
  useEffect(() => { if (act.current) act.current.volume = volume; }, [volume]);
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
      if (left <= 0) { el?.pause(); if (el) el.volume = S.current.volume; setSleep(0); }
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

  return <main className="mx-auto max-w-xl space-y-4 p-4">
    <h1 className="text-2xl font-bold">Sawt</h1>
    <audio ref={a} /><audio ref={d} />
    <video ref={v} playsInline controls className={track?.video && !soundOnly ? 'w-full rounded-lg' : 'hidden'}>{subs && <track key={subs} src={subs} kind="subtitles" default />}</video>
    {track && <div className="flex items-center gap-3">
      {coverUrl
        ? <img src={coverUrl} alt={`Обложка: ${track.name}`} className="h-16 w-16 rounded object-cover" />
        : <div aria-hidden="true" className="h-16 w-16 rounded bg-white/10" />}
      <p className="truncate">{track.name}</p>
    </div>}
    {!track && <p className="truncate">Добавьте файл или ссылку на поток</p>}
    <Visualizer />
    {status && <p role="status" className="text-amber-300">{status}</p>}
    <input type="range" aria-label="Позиция" className="w-full" max={time[1] || 0} value={time[0]} onChange={e => { if (act.current) act.current.currentTime = +e.target.value; }} />
    <p className="text-sm">{clock(time[0])} / {isFinite(time[1]) ? clock(time[1]) : 'эфир'}</p>
    <div className="flex flex-wrap gap-2">
      <button aria-label="Назад" onClick={() => step(-1)}>⏮</button>
      <button className="on" aria-label="Играть или пауза" onClick={() => playing ? act.current?.pause() : act.current ? start() : queue[0] && open(queue[0].id, true)}>{playing ? '⏸' : '▶'}</button>
      <button aria-label="Дальше" onClick={() => step(1)}>⏭</button>
      <button className={shuffle ? 'on' : ''} onClick={() => setShuffle(!shuffle)}>Вперемешку</button>
      <button onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}>Повтор: {{ off: 'нет', all: 'все', one: 'один' }[repeat]}</button>
      <select value={sleep} onChange={e => setSleep(+e.target.value)}>{[0, 10, 20, 30, 60].map(m => <option key={m} value={m}>{m ? `Сон: ${m} мин` : 'Таймер сна'}</option>)}</select>
      <button className={direct ? 'on' : ''} onClick={() => { S.current.direct = !direct; setDirect(!direct); reload(); }}>Прямой режим</button>
      {track?.video && <>
        <button className={soundOnly ? 'on' : ''} onClick={() => {
          const next = !soundOnly;
          const active = act.current;
          S.current.soundOnly = next;
          setSoundOnly(next);
          if (active) switchMedia(next ? (S.current.direct ? d.current! : a.current!) : v.current!, !active.paused);
          else reload();
        }}>Только звук (фон)</button>
        <button onClick={() => { void v.current?.requestPictureInPicture?.().catch(() => setStatus('PiP недоступен')); }}>PiP</button>
        <button onClick={() => { void toggleFullscreen(); }}>Полный экран</button>
        {!soundOnly && audioTrackOptions.length > 0 && <label>Аудиодорожка
          <select aria-label="Аудиодорожка" value={selectedAudioTrack} onChange={e => selectAudioTrack(+e.target.value)}>
            {audioTrackOptions.map(option => <option key={option.index} value={option.index}>{option.label}</option>)}
          </select>
        </label>}
        <label className="btn flex items-center">Субтитры<input hidden type="file" accept=".vtt,.srt" onChange={e => addSubs(e.target.files?.[0])} /></label>
      </>}
    </div>
    <label className="block">Громкость<input type="range" className="w-full" max={1} step={0.01} value={volume} onChange={e => setVolume(+e.target.value)} /></label>
    <div className="flex flex-wrap gap-2">
      <label className="btn on flex items-center">Добавить файлы<input hidden multiple type="file" accept="audio/*,video/*,.flac,.m4a,.mkv" onChange={e => { void add(e.target.files); e.target.value = ''; }} /></label>
      <button onClick={() => linkDlg.current?.showModal()}>Ссылка</button>
      <button onClick={() => { void clearQueue(); }}>Очистить</button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="playlist-select">Плейлист</label>
      <select id="playlist-select" value={activePlaylist} onChange={e => selectPlaylist(e.target.value)}>
        <option value="">Все треки</option>
        {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button onClick={() => playlistDlg.current?.showModal()}>Управление плейлистами</button>
    </div>
    <ul>{queue.map(t => <li key={t.id} onClick={() => open(t.id, true)} className={`flex cursor-pointer items-center justify-between gap-2 border-b border-white/10 py-1 ${t.id === cur ? 'text-amber-300' : ''}`}>
      <span className="truncate">{t.name}</span>
      <button aria-label={`Удалить ${t.name}`} onClick={e => { e.stopPropagation(); remove(t.id); }}>✕</button>
    </li>)}</ul>
    <Equalizer dsp={dsp} set={setDsp} />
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
