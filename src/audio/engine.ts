import type { Band } from './presets';
export type Dsp = { bands: Band[]; bass: number; cut: number; guard: boolean; bypass: boolean };
let ctx: AudioContext | undefined, comp: DynamicsCompressorNode | undefined;
let nodes: BiquadFilterNode[] = [];
const mediaSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
const sources = new Set<MediaElementAudioSourceNode>();
const stateListeners = new Set<(state: AudioContextState) => void>();
export let analyser: AnalyserNode | undefined;
let bypass = false;
export const resume = () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); };
export const audioContextState = () => ctx?.state ?? 'unavailable';
export const subscribeToAudioContextState = (listener: (state: AudioContextState) => void) => {
  stateListeners.add(listener);
  if (ctx) listener(ctx.state);
  return () => stateListeners.delete(listener);
};
export const reduction = () => comp?.reduction ?? 0;
export function init(el: HTMLMediaElement, d: Dsp): boolean {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      analyser = ctx.createAnalyser(); analyser.fftSize = 256;
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -3; comp.knee.value = 0; comp.ratio.value = 20; comp.attack.value = 0.003;
      ctx.onstatechange = () => {
        stateListeners.forEach(listener => listener(ctx!.state));
        if ([...sources].some(source => !(source.mediaElement as HTMLMediaElement).paused)) resume();
      };
    }
    if (!mediaSources.has(el)) {
      const source = ctx.createMediaElementSource(el);
      mediaSources.set(el, source);
      sources.add(source);
    }
    apply(d); resume();
    return true;
  } catch {
    return false;
  }
}
export function apply(d: Dsp) {
  bypass = d.bypass;
  if (!ctx || !analyser || !comp) return;
  [...sources, comp, analyser, ...nodes].forEach(n => n.disconnect());
  nodes = [...d.bands, { type: 'lowshelf' as const, f: d.cut, q: 1, g: d.bass * 0.12 }].map(b => {
    const n = ctx!.createBiquadFilter();
    n.type = b.type; n.frequency.value = b.f; n.Q.value = b.q; n.gain.value = b.g;
    return n;
  });
  const chain: AudioNode[] = [...(d.bypass ? [] : nodes), ...(d.bypass || !d.guard ? [] : [comp]), analyser, ctx.destination];
  sources.forEach(source => {
    let previous: AudioNode = source;
    chain.forEach(next => { previous.connect(next); previous = next; });
  });
}
/** Кривая АЧХ в dB, 20 Гц – 20 кГц */
export function response(): number[] {
  if (bypass) return Array<number>(120).fill(0);
  const hz = new Float32Array(120).map((_, i) => 20 * 1000 ** (i / 119));
  const sum = Array<number>(120).fill(0), mag = new Float32Array(120), ph = new Float32Array(120);
  nodes.forEach(n => { n.getFrequencyResponse(hz, mag, ph); mag.forEach((m, i) => sum[i] += 20 * Math.log10(m)); });
  return sum;
}
