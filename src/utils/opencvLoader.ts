import cvModule from '@techstark/opencv-js';

export type OpenCV = typeof cvModule;

let cachedCv: OpenCV | null = null;
let loadPromise: Promise<OpenCV> | null = null;

function isInitialized(candidate: unknown): candidate is OpenCV {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as OpenCV).Mat === 'function' &&
    typeof (candidate as OpenCV).Canny === 'function'
  );
}

/**
 * Initializes the locally bundled OpenCV WebAssembly runtime once and caches it.
 * Zero network fetches are performed; the WASM binary is embedded directly in the bundle.
 */
export async function ensureOpenCV(): Promise<OpenCV> {
  if (cachedCv) return cachedCv;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const rawModule: unknown =
      (cvModule as unknown as { default?: unknown })?.default ?? cvModule;

    let resolved: unknown;
    if (rawModule instanceof Promise || (rawModule && typeof (rawModule as PromiseLike<unknown>).then === 'function')) {
      resolved = await (rawModule as Promise<unknown>);
    } else if (isInitialized(rawModule)) {
      resolved = rawModule;
    } else {
      await new Promise<void>((resolve) => {
        const mod = rawModule as { onRuntimeInitialized?: () => void };
        const prev = mod.onRuntimeInitialized;
        mod.onRuntimeInitialized = () => {
          prev?.();
          resolve();
        };
      });
      resolved = rawModule;
    }

    if (!isInitialized(resolved)) {
      throw new Error('Failed to initialize local OpenCV runtime');
    }

    cachedCv = resolved;
    return cachedCv;
  })();

  return loadPromise;
}

export function getOpenCVSync(): OpenCV | null {
  return cachedCv;
}
