import fs from 'node:fs';

const appPath = 'src/App.tsx';
const target = 'src/Playlists.tsx';
const fail = message => { console.error('СТОП, файлы не изменены: ' + message); process.exit(1); };

if (!fs.existsSync(appPath)) fail('запустите скрипт из папки sawt');
if (!fs.existsSync('Playlists.tsx')) fail('положите Playlists.tsx в папку sawt');

const original = fs.readFileSync(appPath, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
let s = original.replace(/\r\n/g, '\n');
if (s.includes("from './Playlists'")) fail('изменения уже внесены');

const swap = (pattern, text, label) => {
  if (!pattern.test(s)) fail('не найдено: ' + label);
  s = s.replace(pattern, () => text);
};

swap(/from '\.\/storage';\n/, "from './storage';\nimport Playlists from './Playlists';\n", 'импорт storage');

swap(/[ \t]*\{\/\* Диалог плейлистов \*\/\}\n\s*<dialog ref=\{playlistDlg\}[\s\S]*?<\/dialog>\n/, `      {/* Плейлисты */}
      <Playlists
        dialogRef={playlistDlg}
        playlists={playlists}
        setPlaylists={setPlaylists}
        library={library}
        activePlaylist={activePlaylist}
        onReset={() => selectPlaylist('')}
        onDelete={deletePlaylist}
        onPlay={(ids, startId, shuffled) => {
          if (shuffled) { setShuffle(true); S.current.shuffle = true; }
          playFrom(ids, startId);
        }}
        renderThumb={(id, className) => <TrackThumb id={id} revision={coverRevision} className={className} />}
      />
`, 'старое окно плейлистов');

swap(/  function createPlaylist\(name: string\) \{[\s\S]*?\n  \}\n\n?/, '', 'createPlaylist');

// Кнопка «Обложка» в меню «Прочее» (если прошлый скрипт ещё не запускали)
if (!s.includes('setCoverPickerTrackId(id);')) {
  swap(/<label className="flex !h-11 cursor-pointer[\s\S]*?<\/label>/, `<button
                type="button"
                onClick={() => { const id = menuTrack.id; setMenuTrackId(null); setCoverPickerTrackId(id); }}
                className="flex !h-11 items-center justify-center !rounded-xl !bg-[#1d353c] !px-2 !py-0 !text-sm font-medium !text-[#e8f0ee]"
              >
                Обложка
              </button>`, 'кнопка «Обложка» в меню');
}

fs.writeFileSync(appPath + '.bak_playlists', original);
fs.writeFileSync(appPath, s.replace(/\n/g, eol));
fs.renameSync('Playlists.tsx', target);
console.log('OK: новое окно плейлистов подключено');
