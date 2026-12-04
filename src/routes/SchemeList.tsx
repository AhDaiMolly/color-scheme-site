import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import { resolveColorItems } from '../utils/color';
import { generateDefaultSchemeName, generateSchemeId, nowIso } from '../utils/id';
import { pullSchemes, pushSchemes } from '../services/sync';
import { deleteInstance } from '../services/instances';
import { loadConfig } from '../services/storage';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import SchemeThumb from '../components/SchemeThumb';
import SchemePreview from '../components/SchemePreview';
import SchemeCard from '../components/SchemeCard';
import ImageViewer from '../components/ImageViewer';
import styles from './SchemeList.module.css';

export function SchemeList() {
  const {
    colors,
    schemes,
    setSchemes,
    setRemoteSha,
    setSyncStatus,
  } = useApp();
  const navigate = useNavigate();
  const online = useOnlineStatus();

  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [viewerSchemeId, setViewerSchemeId] = useState<string | null>(null);

  /** 启动时拉取远端方案 */
  const load = async () => {
    const cfg = loadConfig();
    if (!cfg.token || !cfg.repo) {
      setMessage({ kind: 'info', text: '尚未配置 GitHub 数据仓，请先到「设置」页完成配置' });
      return;
    }
    setLoading(true);
    setSyncStatus({ phase: 'loading' });
    try {
      const result = await pullSchemes(cfg);
      setSchemes(result.schemes);
      setRemoteSha(result.sha);
      setSyncStatus({
        phase: 'ready',
        version: result.source === 'remote' ? 'remote' : 'local',
      });
      setMessage({
        kind: 'ok',
        text:
          result.source === 'remote'
            ? `已从 GitHub 同步 ${result.schemes.length} 个方案`
            : result.source === 'cache'
              ? '离线：显示本地缓存的方案'
              : '远端暂无方案',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '同步失败';
      setSyncStatus({ phase: 'error', message: msg });
      setMessage({ kind: 'error', text: `同步失败：${msg}` });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // 仅在首次挂载时拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleSelect = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  /** 复制方案 → 生成副本并进入编辑页（不影响原方案） */
  const copyScheme = (schemeId: string) => {
    const src = schemes.find((s) => s.schemeId === schemeId);
    if (!src) return;
    const now = nowIso();
    const copy = {
      ...src,
      schemeId: generateSchemeId(),
      name: `${src.name} 副本`,
      colors: [...src.colors],
      instances: [...src.instances],
      createdAt: now,
      updatedAt: now,
    };
    setSchemes([copy, ...schemes]);
    navigate(`/editor/${copy.schemeId}`);
  };

  /** 删除方案（二次确认） */
  const deleteScheme = async (schemeId: string) => {
    const target = schemes.find((s) => s.schemeId === schemeId);
    if (!target) return;
    const ok = window.confirm(`确定删除方案「${target.name}」吗？此操作不可撤销。`);
    if (!ok) return;
    // 远端同步 + 实例图清理要几秒，先给即时反馈，别让用户以为没点上
    setMessage({ kind: 'info', text: '正在删除并同步到 GitHub…' });
    const next = schemes.filter((s) => s.schemeId !== schemeId);
    setSchemes(next);
    setSelected((prev) => prev.filter((x) => x !== schemeId));

    const cfg = loadConfig();
    if (!cfg.token || !cfg.repo || !online) return;
    try {
      const fresh = await pullSchemes(cfg);
      const result = await pushSchemes(cfg, next, fresh.sha);
      setRemoteSha(result.sha);
      // schemes.json 已更新后再清理实例图：顺序反了会出现「方案还在、图已删」
      const orphans = target.instances.map((i) => i.path).filter(Boolean);
      const failed: string[] = [];
      for (const p of orphans) {
        try {
          await deleteInstance(cfg.token, cfg.repo, cfg.branch, p);
        } catch {
          failed.push(p);
        }
      }
      setMessage({
        kind: failed.length ? 'info' : 'ok',
        text: failed.length
          ? `已删除并同步到 GitHub（${failed.length} 张实例图清理失败，可在数据仓手动删除）`
          : '已删除并同步到 GitHub',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '同步失败';
      setMessage({ kind: 'error', text: `本地已删除，但同步失败：${msg}` });
    }
  };

  /** 并排对比两个方案 */
  const compare = () => {
    if (selected.length !== 2) return;
    const [a, b] = selected;
    navigate(`/compare/${a}/${b}`);
  };

  /** 缩略图 = 所选色块按顺序排列的色条 */
  const renderThumb = (schemeId: string) => {
    const scheme = schemes.find((s) => s.schemeId === schemeId);
    if (!scheme) return null;
    return <SchemeThumb colors={resolveColorItems(colors, scheme.colors)} />;
  };

  /** 大图浏览对应的方案预览 */
  const viewerScheme = viewerSchemeId ? schemes.find((s) => s.schemeId === viewerSchemeId) : null;
  const viewerColors = useMemo(
    () => (viewerScheme ? resolveColorItems(colors, viewerScheme.colors) : []),
    [viewerScheme, colors],
  );

  return (
    <div className={styles.page} data-testid="scheme-list-page">
      <header className={styles.header}>
        <h1 className={styles.title}>我的方案</h1>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.refresh}
            onClick={load}
            disabled={loading}
            data-testid="scheme-refresh"
          >
            {loading ? '同步中…' : '同步'}
          </button>
          <button
            type="button"
            className={styles.createBtn}
            onClick={() => navigate('/editor/new')}
            data-testid="create-scheme-button"
          >
            ＋ 新增方案
          </button>
        </div>
      </header>

      {message && (
        <div className={`${styles.banner} ${styles[`banner_${message.kind}`]}`} data-testid="scheme-list-message">
          {message.text}
        </div>
      )}

      <div className={styles.toolbar}>
        <span className={styles.selectedCount} data-testid="selected-count">
          已选 {selected.length} / 2
        </span>
        <button
          type="button"
          className={styles.compareBtn}
          disabled={selected.length !== 2}
          onClick={compare}
          data-testid="compare-button"
        >
          并排对比
        </button>
      </div>

      {schemes.length === 0 ? (
        <div className={styles.empty} data-testid="scheme-list-empty">
          <p>还没有配色方案</p>
          <button
            type="button"
            className={styles.createBtn}
            onClick={() => navigate('/editor/new')}
            data-testid="create-first-scheme"
          >
            新增第一个方案
          </button>
        </div>
      ) : (
        <div className={styles.list}>
          {schemes.map((s) => (
            <SchemeCard
              key={s.schemeId}
              name={s.name}
              updatedAt={s.updatedAt}
              thumbnail={renderThumb(s.schemeId)}
              badge={s.instances.length > 0 ? `${s.instances.length} 张实例图` : undefined}
              selected={selected.includes(s.schemeId)}
              showCheckbox
              onToggleSelect={() => toggleSelect(s.schemeId)}
              onOpen={() => navigate(`/editor/${s.schemeId}`)}
              onEdit={() => navigate(`/editor/${s.schemeId}`)}
              onCopy={() => copyScheme(s.schemeId)}
              onDelete={() => deleteScheme(s.schemeId)}
              onThumbClick={() => setViewerSchemeId(s.schemeId)}
            />
          ))}
        </div>
      )}

      <ImageViewer open={viewerSchemeId !== null} onClose={() => setViewerSchemeId(null)}>
        {viewerScheme && (
          <SchemePreview
            colors={viewerColors}
            testId="scheme-preview-large"
          />
        )}
      </ImageViewer>
    </div>
  );
}

export default SchemeList;
