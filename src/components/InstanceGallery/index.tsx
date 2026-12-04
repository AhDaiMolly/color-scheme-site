import { useEffect, useState } from 'react';
import type { SchemeInstance } from '../../types';
import { loadConfig } from '../../services/storage';
import { getInstanceObjectUrl } from '../../services/instances';
import ImageViewer from '../ImageViewer';
import styles from './InstanceGallery.module.css';

export interface InstanceGalleryProps {
  instances: SchemeInstance[];
  /** 刚上传、尚未落库时的本地预览 URL（path → objectURL） */
  localUrls?: Record<string, string>;
  onDelete?: (instance: SchemeInstance) => void;
  emptyText?: string;
}

/**
 * 取实例图可显示的 URL。
 * 私有仓的 raw URL 不能直接给 <img>（浏览器不会带 Authorization），
 * 因此经 Contents API 取回字节后转 blob URL；刚上传的用本地 objectURL 兜底。
 */
function useInstanceUrl(path: string, localUrls: Record<string, string>): string | null {
  const local = localUrls[path];
  const [url, setUrl] = useState<string | null>(local ?? null);

  useEffect(() => {
    if (local) {
      setUrl(local);
      return;
    }
    let cancelled = false;
    const cfg = loadConfig();
    if (!cfg.token || !cfg.repo) return;
    getInstanceObjectUrl(cfg.token, cfg.repo, cfg.branch, path)
      .then((u) => {
        if (!cancelled) setUrl(u);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [path, local]);

  return url;
}

interface ThumbProps {
  index: number;
  instance: SchemeInstance;
  localUrls: Record<string, string>;
  onOpen: (url: string, index: number) => void;
  onDelete?: (instance: SchemeInstance) => void;
}

function InstanceThumb({ index, instance, localUrls, onOpen, onDelete }: ThumbProps) {
  const url = useInstanceUrl(instance.path, localUrls);

  return (
    <div className={styles.item} data-testid={`instance-item-${index}`}>
      <button
        type="button"
        className={styles.thumbBtn}
        onClick={() => {
          if (url) onOpen(url, index);
        }}
        aria-label={`查看第 ${index + 1} 张实例图`}
        data-testid={`instance-open-${index}`}
      >
        {url ? (
          <img
            className={styles.image}
            src={url}
            alt={instance.name ?? `方案实例图 ${index + 1}`}
            data-testid={`instance-image-${index}`}
          />
        ) : (
          <span className={styles.placeholder}>加载中…</span>
        )}
      </button>
      {onDelete && (
        <button
          type="button"
          className={styles.deleteBtn}
          onClick={() => onDelete(instance)}
          aria-label={`删除第 ${index + 1} 张实例图`}
          data-testid={`instance-delete-${index}`}
        >
          ✕
        </button>
      )}
    </div>
  );
}

export function InstanceGallery({
  instances,
  localUrls = {},
  onDelete,
  emptyText = '还没有实例图，点下面按钮从相册上传',
}: InstanceGalleryProps) {
  const [openUrl, setOpenUrl] = useState<string | null>(null);

  if (!instances || instances.length === 0) {
    return (
      <p className={styles.empty} data-testid="instance-gallery-empty">
        {emptyText}
      </p>
    );
  }

  return (
    <>
      <div className={styles.grid} data-testid="instance-gallery">
        {instances.map((inst, i) => (
          <InstanceThumb
            key={inst.path}
            index={i}
            instance={inst}
            localUrls={localUrls}
            onOpen={(url) => setOpenUrl(url)}
            onDelete={onDelete}
          />
        ))}
      </div>

      <ImageViewer open={openUrl !== null} onClose={() => setOpenUrl(null)}>
        {openUrl && (
          <img
            className={styles.fullImage}
            src={openUrl}
            alt="方案实例图大图"
            data-testid="instance-image-large"
          />
        )}
      </ImageViewer>
    </>
  );
}

export default InstanceGallery;
