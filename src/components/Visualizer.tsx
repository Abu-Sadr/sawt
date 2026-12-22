import { useEffect, useRef, useState } from 'react';
import { analyser, reduction } from '../audio/engine';
export default function Visualizer() {
  const ref = useRef<HTMLCanvasElement>(null), mode = useRef(0);
  const [gr, setGr] = useState(0);
  useEffect(() => {
    let id = 0, n = 0;
    const data = new Uint8Array(256);
    const draw = () => {
      id = requestAnimationFrame(draw);
      const c = ref.current!.getContext('2d')!, m = mode.current;
      c.clearRect(0, 0, 320, 100); c.fillStyle = '#e3b65c';
      if (!analyser) return;
      if (m === 2) analyser.getByteTimeDomainData(data); else analyser.getByteFrequencyData(data);
      for (let i = 0; i < 64; i++) {
        const v = data[m === 2 ? i * 4 : i] / 255 * 100;
        if (m === 0) c.fillRect(i * 5, 100 - v, 4, v);
        else if (m === 1) { const h = v / 2; c.fillRect(160 + i * 2.5, 50 - h, 2, h * 2); c.fillRect(160 - i * 2.5, 50 - h, 2, h * 2); }
        else c.fillRect(i * 5, 100 - v, 4, 3);
      }
      if (++n % 10 === 0) setGr(reduction());
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, []);
  return <div>
    <canvas ref={ref} width={320} height={100} className="w-full" onClick={() => mode.current = (mode.current + 1) % 3} />
    <small>Нажмите на спектр, чтобы сменить вид. Подавление пиков: {gr.toFixed(1)} dB</small>
  </div>;
}
