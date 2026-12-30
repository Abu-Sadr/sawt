import { useEffect, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import type { Track } from './storage';

type Playlist = { id: string; name: string; trackIds: string[] };
type Screen = 'list' | 'detail' | 'form';

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  playlists: Playlist[];
  setPlaylists: Dispatch<SetStateAction<Playlist[]>>;
  library: Track[];
  activePlaylist: string;
  onReset: () => void;
  onDelete: (id: string) => void;
  onPlay: (ids: string[], startId: string, shuffled: boolean) => void;
  renderThumb: (id: string, className: string) => ReactNode;
};

const primary = '!h-11 !rounded-xl !bg-[#e3b65c] !px-4 !py-0 !text-sm font-semibold !text-[#0f1f24] disabled:opacity-40';
const secondary = '!h-11 !rounded-xl !bg-[#1d353c] !px-4 !py-0 !text-sm font-medium !text-[#e8f0ee] disabled:opacity-40';
const iconButton = 'flex !h-10 !w-10 shrink-0 items-center justify-center !rounded-full !bg-[#1d353c] !p-0 !text-lg !text-[#e8f0ee]';

export default function Playlists({ dialogRef, playlists, setPlaylists, library, activePlaylist, onReset, onDelete, onPlay, renderThumb }: Props) {
  const [screen, setScreen] = useState<Screen>('list');
  const [openId, setOpenId] = useState('');
  const [editId, setEditId] = useState('');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Старый режим «активный плейлист» фильтровал главный список: сбрасываем его
  useEffect(() => { if (activePlaylist) onReset(); }, []);

  const tracksOf = (p: Playlist) => p.trackIds.flatMap(id => library.filter(t => t.id === id));
  const opened = playlists.find(p => p.id === openId);

  const closeMenu = () => { setMenu(false); setConfirmDelete(false); };
  const goList = () => { closeMenu(); setScreen('list'); };
  const openForm = (p?: Playlist) => {
    closeMenu();
    setEditId(p?.id ?? '');
    setName(p?.name ?? '');
    setPicked(p?.trackIds ?? []);
    setScreen('form');
  };
  const leaveForm = () => setScreen(editId ? 'detail' : 'list');
  const submit = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const id = editId || crypto.randomUUID();
    const next = { id, name: cleanName, trackIds: picked };
    setPlaylists(items => editId ? items.map(p => (p.id === editId ? next : p)) : [...items, next]);
    setOpenId(id);
    setScreen('detail');
  };
  const play = (ids: string[], startId: string, shuffled = false) => {
    onPlay(ids, startId, shuffled);
    dialogRef.current?.close();
  };

  const cover = (p: Playlist, className: string) => {
    const first = tracksOf(p)[0];
    return first
      ? renderThumb(first.id, className)
      : <span aria-hidden="true" className={`${className} grid shrink-0 place-items-center bg-[#1d353c] text-2xl text-[#e3b65c]`}>♪</span>;
  };

  const header = (title: string, onBack: () => void, right?: ReactNode) => (
    <div className="flex items-center gap-3">
      <button type="button" aria-label="Назад" onClick={onBack} className={iconButton}>‹</button>
      <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
      {right}
    </div>
  );

  const ids = opened ? tracksOf(opened).map(t => t.id) : [];

  return (
    <dialog
      ref={dialogRef}
      onClose={goList}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-[#0f1f24] p-0 text-[#e8f0ee]"
    >
      <div
        className="mx-auto flex min-h-full max-w-xl flex-col gap-3 px-4"
        style={{ paddingTop: 'calc(16px + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
      >
        {screen === 'list' && (
          <>
            {header('Плейлисты', () => dialogRef.current?.close())}
            <button type="button" onClick={() => openForm()} className={`${primary} w-full`}>+ Добавить плейлист</button>
            {playlists.length ? (
              <ul className="space-y-1">
                {playlists.map(p => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => { setOpenId(p.id); setScreen('detail'); }}
                      className="flex !h-auto w-full items-center gap-3 !rounded-2xl !bg-transparent !px-2 !py-2 text-left !text-[#e8f0ee] active:!bg-[#1d353c]"
                    >
                      {cover(p, 'h-14 w-14 rounded-xl')}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{p.name}</span>
                        <span className="block text-xs text-white/50">Треков: {tracksOf(p).length}</span>
                      </span>
                      <span aria-hidden="true" className="text-xl text-white/40">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-16 text-center text-sm text-white/40">У вас пока нет плейлистов</p>
            )}
          </>
        )}

        {screen === 'detail' && opened && (
          <>
            {header('', goList, (
              <button type="button" aria-label="Действия с плейлистом" aria-expanded={menu} onClick={() => (menu ? closeMenu() : setMenu(true))} className={iconButton}>⋮</button>
            ))}
            {menu && (
              <div className="ml-auto flex w-56 flex-col gap-2 rounded-2xl border border-white/10 bg-[#162a30] p-2 shadow-xl">
                <button type="button" onClick={() => openForm(opened)} className={secondary}>Изменить плейлист</button>
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmDelete) return setConfirmDelete(true);
                    onDelete(opened.id);
                    goList();
                  }}
                  className="!h-11 !rounded-xl !bg-rose-500/20 !px-4 !py-0 !text-sm font-medium !text-rose-300"
                >
                  {confirmDelete ? 'Точно удалить?' : 'Удалить'}
                </button>
              </div>
            )}
            <div className="flex flex-col items-center gap-3 text-center">
              {cover(opened, 'h-44 w-44 rounded-3xl')}
              <h3 className="line-clamp-2 text-xl font-semibold">{opened.name}</h3>
              <p className="text-xs text-white/50">Треков: {ids.length}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!ids.length} onClick={() => play(ids, ids[0])} className={primary}>▶ Слушать</button>
              <button type="button" disabled={!ids.length} onClick={() => play(ids, ids[Math.floor(Math.random() * ids.length)], true)} className={secondary}>Вперемешку</button>
            </div>
            <button type="button" onClick={() => openForm(opened)} className={`${secondary} w-full`}>+ Добавить треки</button>
            {ids.length ? (
              <ul className="space-y-1">
                {tracksOf(opened).map(t => (
                  <li key={t.id}>
                    <button type="button" onClick={() => play(ids, t.id)} className="flex !h-auto w-full items-center gap-3 !rounded-2xl !bg-transparent !px-2 !py-2 text-left !text-[#e8f0ee] active:!bg-[#1d353c]">
                      {renderThumb(t.id, 'h-11 w-11 rounded-lg')}
                      <span className="min-w-0 flex-1 truncate text-sm">{t.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-white/40">В плейлисте пока нет треков</p>
            )}
          </>
        )}

        {screen === 'form' && (
          <>
            {header(editId ? 'Изменить плейлист' : 'Новый плейлист', leaveForm)}
            <label className="block text-xs text-white/65">
              Название
              <input type="text" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Название плейлиста" className="mt-1 h-11 w-full rounded-xl bg-[#1d353c] px-3 text-sm text-[#e8f0ee] placeholder:text-white/40" />
            </label>
            <p className="text-xs text-white/55">Выбрано треков: {picked.filter(id => library.some(t => t.id === id)).length}</p>
            {library.length ? (
              <ul className="space-y-1">
                {library.map(t => (
                  <li key={t.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 active:bg-[#1d353c]">
                      {renderThumb(t.id, 'h-11 w-11 rounded-lg')}
                      <span className="min-w-0 flex-1 truncate text-sm">{t.name}</span>
                      <input
                        type="checkbox"
                        checked={picked.includes(t.id)}
                        onChange={e => setPicked(list => e.target.checked ? [...list, t.id] : list.filter(id => id !== t.id))}
                        className="h-5 w-5 shrink-0 accent-[#e3b65c]"
                      />
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-white/40">Сначала добавьте треки в приложение</p>
            )}
            <div className="sticky bottom-0 mt-auto bg-[#0f1f24] py-2">
              <button type="button" disabled={!name.trim()} onClick={submit} className={`${primary} w-full`}>{editId ? 'Сохранить' : 'Создать плейлист'}</button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
