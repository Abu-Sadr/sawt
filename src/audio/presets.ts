export type Band = { f: number; q: number; g: number; type: BiquadFilterType };
const F: Record<number, number[]> = {
  5: [60, 230, 910, 3600, 14000],
  10: [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
  31: [20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000],
};
// усиление задано точками [частота, dB] и интерполируется под любое число полос
export const PRESETS: Record<string, [number, number][]> = {
  'Flat': [[20,0],[20000,0]],
  'Голос / Лекция': [[60,-6],[200,-2],[1000,2],[3000,4],[12000,-1]],
  'Коран / Рецитация': [[60,-3],[200,1],[800,2],[3000,3],[12000,0]],
  'Кино / Подкаст': [[60,3],[400,-1],[2500,3],[12000,2]],
  'Бас (НЧ)': [[40,7],[120,5],[500,0],[20000,0]],
};
function gain(p: [number, number][], f: number) {
  const i = p.findIndex(x => x[0] >= f);
  if (i === 0) return p[0][1];
  if (i < 0) return p[p.length - 1][1];
  const [a, b] = [p[i - 1], p[i]];
  return Math.round((a[1] + (b[1] - a[1]) * Math.log(f / a[0]) / Math.log(b[0] / a[0])) * 2) / 2;
}
export const makeBands = (n: number, preset = 'Flat'): Band[] =>
  F[n].map(f => ({ f, q: n === 31 ? 4.3 : n === 10 ? 1.4 : 0.9, g: gain(PRESETS[preset], f), type: 'peaking' }));
export type Unit = 'auto' | 'hz' | 'khz';
export const fmt = (f: number, u: Unit) =>
  u === 'khz' || (u === 'auto' && f >= 1000) ? `${+(f / 1000).toFixed(3)} kHz` : `${f} Hz`;
