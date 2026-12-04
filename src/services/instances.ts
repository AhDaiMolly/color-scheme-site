import { GithubError, deleteFile, fetchFileBytes, fetchFileMeta, putFile } from './github-api';

/** 压缩参数：长边上限 / 起始质量 / 单张字节上限（Contents API 单文件 ≤1MB 更稳妥） */
export const INSTANCE_MAX_EDGE = 1600;
export const INSTANCE_QUALITY = 0.8;
export const INSTANCE_MAX_BYTES = 1024 * 1024;

export interface CompressedImage {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * 等比缩放到长边不超过 maxEdge。
 * 纯函数，便于单测。
 */
export function scaleDimensions(
  width: number,
  height: number,
  maxEdge: number = INSTANCE_MAX_EDGE,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** 实例图在数据仓里的相对路径 */
export function instancePath(schemeId: string, index: number): string {
  return `data/instances/${schemeId}/${index}.jpg`;
}

async function loadBitmap(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  const anyGlobal = globalThis as unknown as {
    createImageBitmap?: (b: Blob) => Promise<ImageBitmap>;
  };

  if (typeof anyGlobal.createImageBitmap === 'function') {
    const bitmap = await anyGlobal.createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap as unknown as CanvasImageSource, 0, 0, w, h),
      close: () => bitmap.close?.(),
    };
  }

  // 兜底：<img> + object URL
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('图片解码失败'));
    el.src = url;
  });
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
    close: () => URL.revokeObjectURL(url),
  };
}

/**
 * 客户端压缩：长边 ≤1600px、JPEG 质量从 0.8 起，逐级降到单张 ≤1MB。
 *
 * 透明像素会先铺白底再转 JPEG（否则透明区在部分实现里会变黑）。
 */
export async function compressImage(
  file: File,
  opts: { maxEdge?: number; quality?: number; maxBytes?: number } = {},
): Promise<CompressedImage> {
  const maxEdge = opts.maxEdge ?? INSTANCE_MAX_EDGE;
  const maxBytes = opts.maxBytes ?? INSTANCE_MAX_BYTES;
  let quality = opts.quality ?? INSTANCE_QUALITY;

  const bitmap = await loadBitmap(file);
  try {
    let target = scaleDimensions(bitmap.width, bitmap.height, maxEdge);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前浏览器不支持 Canvas，无法压缩图片');

    for (let attempt = 0; attempt < 8; attempt += 1) {
      canvas.width = target.width;
      canvas.height = target.height;
      // 白底：PNG 透明区转 JPEG 时不能变黑
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, target.width, target.height);
      bitmap.draw(ctx, target.width, target.height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality),
      );
      if (!blob) throw new Error('图片压缩失败（编码器返回空）');
      if (blob.size <= maxBytes) {
        return { blob, width: target.width, height: target.height };
      }
      // 仍超限：先降质量，再整体缩小
      if (quality > 0.5) {
        quality = Math.max(0.5, quality - 0.1);
      } else {
        target = scaleDimensions(target.width, target.height, Math.round(Math.max(320, target.width * 0.8)));
      }
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.5),
    );
    if (!blob) throw new Error('图片压缩失败（编码器返回空）');
    if (blob.size > maxBytes) {
      throw new Error(`图片压缩后仍超过 ${Math.round(maxBytes / 1024)}KB，请换一张更小的图片`);
    }
    return { blob, width: target.width, height: target.height };
  } finally {
    bitmap.close();
  }
}

/** 上传一张实例图，返回远端文件 sha */
export async function uploadInstance(
  token: string,
  repo: string,
  branch: string,
  path: string,
  blob: Blob,
): Promise<{ sha: string }> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return putFile(token, repo, branch, path, bytes, null, `feat: 上传方案实例图 ${path}`);
}

/** 删除一张实例图（先取 sha，再删） */
export async function deleteInstance(
  token: string,
  repo: string,
  branch: string,
  path: string,
): Promise<void> {
  let sha: string;
  try {
    const meta = await fetchFileMeta(token, repo, branch, path);
    sha = meta.sha;
  } catch (err) {
    // 文件已经不存在（404）：视为删除成功
    if (err instanceof GithubError && err.status === 404) return;
    throw err;
  }
  await deleteFile(token, repo, branch, path, sha, `chore: 删除方案实例图 ${path}`);
}

// ===== 实例图读取（私有仓：raw URL 带不上 Authorization，只能走 API 取字节）=====

const objectUrlCache = new Map<string, string>();

function cacheKey(repo: string, branch: string, path: string): string {
  return `${repo}@${branch}#${path}`;
}

/**
 * 取实例图的 object URL。
 * 私有仓的 raw URL 不能直接给 <img> 用（浏览器不会带 Authorization 头），
 * 因此经 Contents API 取回字节后转成 blob URL。
 */
export async function getInstanceObjectUrl(
  token: string,
  repo: string,
  branch: string,
  path: string,
): Promise<string> {
  const key = cacheKey(repo, branch, path);
  const cached = objectUrlCache.get(key);
  if (cached) return cached;

  const { bytes } = await fetchFileBytes(token, repo, branch, path);
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'image/jpeg' });
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(key, url);
  return url;
}

/** 释放所有缓存的 object URL（退出登录 / 清理时用） */
export function clearInstanceUrlCache(): void {
  for (const url of objectUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* 忽略 */
    }
  }
  objectUrlCache.clear();
}
