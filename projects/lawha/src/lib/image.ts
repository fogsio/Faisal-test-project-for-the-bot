/** Browser-only image helpers: real size, PNG conversion and download. */

export interface ImageSize {
  width: number;
  height: number;
}

/** File name used for every downloaded PNG. */
export function pngFilename(seed: number, width: number, height: number): string {
  return `lawha-${Math.max(0, Math.trunc(seed))}-${Math.max(0, Math.trunc(width))}x${Math.max(0, Math.trunc(height))}.png`;
}

function loadWithImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the image'));
    };
    img.src = url;
  });
}

/** Reads the real pixel size of an image blob (after download or from history). */
export async function readImageSize(blob: Blob): Promise<ImageSize> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close?.();
      return size;
    } catch {
      // fall back to <img>
    }
  }
  const img = await loadWithImageElement(blob);
  return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
}

/** Converts any browser-readable image (JPEG, WebP, PNG) into a PNG blob. */
export async function toPngBlob(blob: Blob): Promise<Blob> {
  let source: CanvasImageSource;
  let width: number;
  let height: number;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } catch {
      const img = await loadWithImageElement(blob);
      source = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }
  } else {
    const img = await loadWithImageElement(blob);
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');
  context.drawImage(source, 0, 0, width, height);
  if ('close' in source && typeof (source as ImageBitmap).close === 'function') (source as ImageBitmap).close();

  return new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Could not convert the image to PNG'));
    }, 'image/png');
  });
}

/** Triggers a browser download for a blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}
