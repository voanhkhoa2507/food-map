const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const isCloudinaryConfigured = Boolean(
  import.meta.env.VITE_CLOUDINARY_CLOUD_NAME &&
    import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET,
);

/**
 * Inspect file header magic bytes to reject spoofed non-image files (e.g. .exe renamed to .jpg).
 */
export function hasValidImageMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return true;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true;
  }

  // GIF87a / GIF89a: 47 49 46 38
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return true;
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }

  return false;
}

export async function validateImageFile(file: File): Promise<void> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error(
      'Định dạng ảnh không hợp lệ. Chỉ chấp nhận JPEG, PNG, WebP hoặc GIF.',
    );
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Dung lượng ảnh phải lớn hơn 0 và nhỏ hơn 10 MB.');
  }

  const headBuffer = await file.slice(0, 16).arrayBuffer();
  const bytes = new Uint8Array(headBuffer);
  if (!hasValidImageMagicBytes(bytes)) {
    throw new Error(
      'Nội dung tệp không phải ảnh hợp lệ (header magic bytes bị từ chối).',
    );
  }
}

async function fileToImageBitmapOrElement(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể giải mã tệp ảnh.'));
      el.src = url;
    });
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Resize and re-encode image on canvas to WebP (strips personal EXIF GPS metadata).
 */
export async function compressImageToWebP(
  file: File,
  maxDimension: number,
  quality: number,
): Promise<{ blob: Blob; dataUrl: string }> {
  const decoded = await fileToImageBitmapOrElement(file);
  try {
    const scale = Math.min(
      1,
      maxDimension / Math.max(decoded.width, decoded.height),
    );
    const targetW = Math.max(1, Math.round(decoded.width * scale));
    const targetH = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Canvas 2D để nén ảnh.');
    }
    decoded.draw(ctx, targetW, targetH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Nén ảnh sang WebP thất bại.'));
        },
        'image/webp',
        quality,
      );
    });

    const dataUrl = canvas.toDataURL('image/webp', quality);
    return { blob, dataUrl };
  } finally {
    decoded.cleanup();
  }
}

export interface UploadedPhotoResult {
  url: string;
  thumbUrl: string;
  storageMode: 'cloudinary' | 'local';
}

function buildCloudinaryThumbUrl(secureUrl: string): string {
  // Insert Cloudinary auto-format thumbnail preserving original portrait/landscape aspect ratio
  const marker = '/upload/';
  const idx = secureUrl.indexOf(marker);
  if (idx === -1) return secureUrl;
  return `${secureUrl.slice(0, idx + marker.length)}c_limit,w_480,h_480,q_auto,f_auto/${secureUrl.slice(
    idx + marker.length,
  )}`;
}

export async function uploadPlacePhoto(file: File): Promise<UploadedPhotoResult> {
  await validateImageFile(file);

  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  if (cloudName && uploadPreset) {
    const { blob } = await compressImageToWebP(file, 1600, 0.82);
    const form = new FormData();
    form.append('file', blob, `${file.name.replace(/\.[^.]+$/, '')}.webp`);
    form.append('upload_preset', uploadPreset);
    form.append('folder', 'food-map');

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
      { method: 'POST', body: form },
    );
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Tải ảnh lên Cloudinary thất bại (${res.status}): ${errText}`);
    }
    const payload = (await res.json()) as { secure_url: string };
    return {
      url: payload.secure_url,
      thumbUrl: buildCloudinaryThumbUrl(payload.secure_url),
      storageMode: 'cloudinary',
    };
  }

  // Local fallback (no cloud configured): compress aggressively to fit localStorage cleanly
  const main = await compressImageToWebP(file, 960, 0.78);
  const thumb = await compressImageToWebP(file, 360, 0.7);
  return {
    url: main.dataUrl,
    thumbUrl: thumb.dataUrl,
    storageMode: 'local',
  };
}
