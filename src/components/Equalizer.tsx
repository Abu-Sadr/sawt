import { useEffect, useRef, useState } from 'react';
import { apply, response, type Dsp } from '../audio/engine';
import { PRESETS, makeBands, fmt, type Band, type Unit } from '../audio/presets';
import { load, save } from '../storage';
type P = { dsp: Dsp; set: (d: Dsp) => void };
export default function Equalizer({ dsp, set }: P) {
  const [unit, setUnit] = useState<Unit>(() => load('unit', 'auto'));
  const [preset, setPreset] = useState(() => load('preset', 'Flat'));
  const [edit, setEdit] = useState<{ i: number; b: Band } | null>(null);
  const [path, setPath] = useState('');
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => { apply(dsp); setPath(response().map((v, i) => `${i},${40 - Math.max(-18, Math.min(18, v)) * 2}`).join(' ')); }, [dsp]);
  useEffect(() => { save('unit', unit); save('preset', preset); }, [unit, preset]);
  useEffect(() => { if (edit) dlg.current?.showModal(); else dlg.current?.close(); }, [edit !== null]);
  const band = (i: number, b: Band) => { setPreset('Custom'); set({ ...dsp, bands: dsp.bands.map((x, j) => j === i ? b : x) }); };
  const pick = (n: number, p: string) => { setPreset(p); set({ ...dsp, bands: makeBands(n, p === 'Custom' ? 'Flat' : p) }); };
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v || a));
  return <section className="space-y-3">
    <h2 className="text-lg font-semibold">Эквалайзер</h2>
    <div className="flex flex-wrap gap-2">
      {[5, 10, 31].map(n => <button key={n} className={dsp.bands.length === n ? 'on' : ''} onClick={() => pick(n, preset)}>{n}</button>)}
      <select value={preset} onChange={e => pick(dsp.bands.length, e.target.value)}>{[...Object.keys(PRESETS), 'Custom'].map(p => <option key={p}>{p}</option>)}</select>
      <select value={unit} onChange={e => setUnit(e.target.value as Unit)}><option value="auto">Авто</option><option value="hz">Hz</option><option value="khz">kHz</option></select>
      <button className={dsp.bypass ? 'on' : ''} onClick={() => set({ ...dsp, bypass: !dsp.bypass })}>A/B: {dsp.bypass ? 'без обработки' : 'обработка'}</button>
      <button onClick={() => pick(dsp.bands.length, 'Flat')}>Сброс</button>
    </div>
    <svg viewBox="0 0 119 80" preserveAspectRatio="none" className="w-full h-24"><line x1="0" x2="119" y1="40" y2="40" stroke="#3b5a62" /><polyline points={path} fill="none" stroke="#e3b65c" /></svg>
    <div className="flex gap-1 overflow-x-auto">{dsp.bands.map((b, i) => <div key={i} className="flex min-w-16 flex-col items-center text-xs">
      <span>{b.g} dB</span>
      <input type="range" min={-12} max={12} step={0.5} value={b.g} style={{ writingMode: 'vertical-lr', direction: 'rtl', height: 140 }}
        onChange={e => band(i, { ...b, g: +e.target.value })} onDoubleClick={() => band(i, { ...b, g: 0 })} />
      <button className="!px-1" onClick={() => setEdit({ i, b })}>{fmt(b.f, unit)}</button>
    </div>)}</div>
    <label className="block">Усиление басов: {dsp.bass}%<input type="range" className="w-full" max={100} value={dsp.bass} onChange={e => set({ ...dsp, bass: +e.target.value })} /></label>
    <label className="block">Частота среза: {fmt(dsp.cut, unit)}<input type="range" className="w-full" min={50} max={150} value={dsp.cut} onChange={e => set({ ...dsp, cut: +e.target.value })} /></label>
    <button className={dsp.guard ? 'on' : ''} onClick={() => set({ ...dsp, guard: !dsp.guard })}>Лимитер</button>
    <dialog ref={dlg} onClose={() => setEdit(null)}>{edit && <div className="space-y-2">
      {([['f', 'Частота, Гц', 20, 20000], ['q', 'Q-фактор', 0.1, 10]] as const).map(([k, label, a, z]) =>
        <label key={k} className="block">{label}<input type="number" min={a} max={z} step="any" value={edit.b[k]} onChange={e => setEdit({ ...edit, b: { ...edit.b, [k]: +e.target.value } })} /></label>)}
      <select value={edit.b.type} onChange={e => setEdit({ ...edit, b: { ...edit.b, type: e.target.value as BiquadFilterType } })}>{['peaking', 'lowshelf', 'highshelf'].map(t => <option key={t}>{t}</option>)}</select>
      <div className="flex gap-2"><button className="on" onClick={() => { band(edit.i, { ...edit.b, f: clamp(edit.b.f, 20, 20000), q: clamp(edit.b.q, 0.1, 10) }); setEdit(null); }}>Сохранить</button><button onClick={() => setEdit(null)}>Отмена</button></div>
    </div>}</dialog>
  </section>;
}
