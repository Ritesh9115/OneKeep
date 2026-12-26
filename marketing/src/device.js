// Decides whether this device gets the light version of the two animations:
// simpler shapes and lighting, fewer pixels, and a steady 30 frames a second.
const KEY = 'wynkie-light-mode';
const phone = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
// Only phones known to be quick get the full version; anything unknown starts light.
const QUICK_PHONE = /Apple|Adreno \(TM\) (6[4-9]\d|7[2-9]\d|8\d\d)|Mali-G(7[7-9]|[67][12]\d|9\d\d)|Immortalis|Xclipse/i;
const SLOW_COMPUTER = /SwiftShader|llvmpipe|Basic Render|HD Graphics|Mali|PowerVR|Adreno/i;
export const isLow = (gpu, { onPhone, memory = 8, cores = 8 }) =>
  memory <= 3 || cores <= 2 || (onPhone ? !QUICK_PHONE.test(gpu) : SLOW_COMPUTER.test(gpu));

const listeners = [];
let low = navigator.connection?.saveData === true;
const mark = () => document.documentElement.classList.toggle('easy', low);
try { low ||= sessionStorage.getItem(KEY) === '1'; } catch { /* Judged again on the next page. */ }
mark();

export const light = () => low;
export const onLight = (call) => listeners.push(call);
export function goLight() {
  if (low) return;
  low = true;
  mark();
  try { sessionStorage.setItem(KEY, '1'); } catch { /* Still applies to this page. */ }
  listeners.forEach((call) => call());
}
export function judge(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (isLow(gpu, { onPhone: phone, memory: navigator.deviceMemory, cores: navigator.hardwareConcurrency })) goLight();
}
// A steady 30 looks smoother than a rate that jumps between 25 and 60.
export const due = (now, last) => !low || !last || now - last > 29;

// Watches real frame times and calls `ease` when the device cannot keep up.
export function pace(ease) {
  let late = 0;
  return (gap) => {
    const limit = low ? 42 : 24;
    late = gap > limit ? late + (gap > limit * 1.8 ? 3 : 1) : Math.max(0, late - .4);
    if (late > 6) { late = 0; ease(); }
  };
}
