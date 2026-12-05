/** shan-shui-inf's chunk loader, run fresh from `seed` over scroll x0..x1 (see gen.js). */
export function paintScroll(
  seed: string,
  x0: number,
  x1: number
): { chunks: { x: number; y: number; tag: string; svg: string }[] }
