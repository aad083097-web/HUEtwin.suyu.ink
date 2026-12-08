// GLB 压缩跑在 Worker 里，别把主线程卡住
import { compressGlb } from './glb-compress.js';

self.onmessage = async event => {
  const { id, buffer, options } = event.data ?? {};
  try {
    const { data, report } = await compressGlb(buffer, options);
    self.postMessage({ id, ok: true, data, report }, [data.buffer]);
  } catch (error) {
    self.postMessage({ id, ok: false, error: error?.message || String(error) });
  }
};
