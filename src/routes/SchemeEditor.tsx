import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { ColorItem, ColorScheme, SchemeInstance } from '../types';
import { MAX_SCHEME_COLORS, MIN_SCHEME_COLORS, SCHEMA_VERSION } from '../types';
import { useApp } from '../hooks/useApp';
import { resolveColorItems } from '../utils/color';
import { generateSchemeId, nowIso } from '../utils/id';
import { GithubError } from '../services/github-api';
import { mergeSchemes, pullSchemes, pushSchemes } from '../services/sync';
import { exportSchemesToFile, loadConfig } from '../services/storage';
import {
  compressImage,
  deleteInstance,
  instancePath,
  uploadInstance,
} from '../services/instances';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import SchemePreview from '../components/SchemePreview';
import ColorPicker from '../components/ColorPicker';
import ImageViewer from '../components/ImageViewer';
import InstanceGallery from '../components/InstanceGallery';
import styles from './SchemeEditor.module.css';

type Toast = { kind: 'ok' | 'error' | 'info'; text: string } | null;

export function SchemeEditor() {
  const { schemeId } = useParams();
  const navigate = useNavigate();
  const { colors, schemes, setSchemes, upsertScheme, setSyncStatus, remoteSha, setRemoteSha } =
    useApp();
  const online = useOnlineStatus();

  const isNew = schemeId === 'new';

  const existing = useMemo(
    () => (isNew ? undefined : schemes.find((s) => s.schemeId === schemeId)),
    [isNew, schemeId, schemes],
  );

  /** 新方案在进入编辑器时就固定 id，实例图路径（data/instances/<id>/…）依赖它 */
  const generatedIdRef = useRef<string>(generateSchemeId());
  const targetId = existing?.schemeId ?? generatedIdRef.current;

  // v11：新增方案时名称**默认置空**（不再预填「未命名方案+日期」）；
  // 保存时若仍为空就存空串，界面上用「未命名方案」兜底显示。
  const [name, setName] = useState<string>(() => existing?.name ?? '');
  const [selected, setSelected] = useState<string[]>(() => existing?.colors ?? []);
  const [instances, setInstances] = useState<SchemeInstance[]>(() => existing?.instances ?? []);
  const [notes, setNotes] = useState<string>(existing?.notes ?? '');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [conflict, setConflict] = useState<{ local: ColorScheme[]; remote: ColorScheme[] } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({});
  const [hydrated, setHydrated] = useState<boolean>(isNew);
  const toastTimer = useRef<number | undefined>(undefined);
  /** v12：拖拽调序状态 */
  const listRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; index: number } | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  /** v12：保存成功后自动退出编辑器 */
  const exitTimer = useRef<number | undefined>(undefined);

  /** 当前色块行（按显示顺序），拖拽时用来判断落点 */
  const colorRowEls = (): HTMLElement[] => {
    const root = listRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>('[data-color-index]'));
  };

  const showToast = useCallback((t: Toast) => {
    setToast(t);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (exitTimer.current) window.clearTimeout(exitTimer.current);
    };
  }, []);

  /** 已有方案：等 schemes 到位后把表单灌上（刷新页面直进编辑器时 schemes 可能还没填充） */
  useEffect(() => {
    if (isNew || hydrated) return;
    if (!existing) {
      if (schemes.length > 0) navigate('/schemes', { replace: true });
      return;
    }
    setName(existing.name);
    setSelected(existing.colors);
    setInstances(existing.instances);
    setNotes(existing.notes);
    setHydrated(true);
  }, [isNew, hydrated, existing, schemes.length, navigate]);

  const selectedItems = useMemo(
    () => resolveColorItems(colors, selected),
    [colors, selected],
  );

  /**
   * v11 多选：点选即加入方案（按点选顺序），再点一次取消。
   * 面板不再自动关闭，用户可以连续点多个色块。
   */
  const pickColor = (color: ColorItem) => {
    const idx = selected.indexOf(color.id);
    if (idx >= 0) {
      setSelected(selected.filter((x) => x !== color.id));
      showToast({ kind: 'info', text: `已取消 ${color.name}` });
      return;
    }
    if (selected.length >= MAX_SCHEME_COLORS) {
      showToast({ kind: 'error', text: `一个方案最多 ${MAX_SCHEME_COLORS} 个色块` });
      return;
    }
    setSelected([...selected, color.id]);
    showToast({
      kind: 'info',
      text: `已加入 ${color.name}（第 ${selected.length + 1} 个）`,
    });
  };

  /** 把第 from 个色块移动到第 to 个位置（第一个永远是主色） */
  const moveColor = (from: number, to: number) => {
    if (from === to) return;
    setSelected((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  /**
   * v12：拖拽调序。
   * 用 Pointer Events（而不是 HTML5 drag&drop）——iOS Safari 的触屏上
   * drag&drop 不可靠；指针事件 + touch-action:none 在 iPhone 上也能真正拖动。
   * 拖动过程中实时换位，松手即生效；被拖的行用 data-dragging="true" 标记。
   */
  const startDrag = (index: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    // 只响应主键 / 触摸 / 触控笔
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 某些浏览器不支持指针捕获，忽略 */
    }
    dragRef.current = { pointerId: e.pointerId, index };
    setDragIndex(index);
  };

  const onDragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    e.preventDefault();
    const rows = colorRowEls();
    if (rows.length === 0) return;
    const y = e.clientY;
    // 找到指针落在哪一行（取各行中线比较）
    let target = rows.length - 1;
    for (let i = 0; i < rows.length; i += 1) {
      const rect = rows[i].getBoundingClientRect();
      if (y < rect.top + rect.height / 2) {
        target = i;
        break;
      }
    }
    if (target !== st.index) {
      moveColor(st.index, target);
      st.index = target;
      setDragIndex(target);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragIndex(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }
  };

  /** 移除色块：移除后下一个色块自动成为主色 */
  const removeColor = (index: number) => {
    setSelected(selected.filter((_, i) => i !== index));
  };

  /** 组装最终方案对象（名称为空就存空串） */
  const buildScheme = (): ColorScheme => {
    const now = nowIso();
    const base = existing;
    return {
      schemeId: base?.schemeId ?? targetId,
      name: name.trim(),
      colors: selected,
      instances,
      notes,
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
      schemaVersion: SCHEMA_VERSION,
    };
  };

  /** 保存：先写内存（保留编辑态），再推送远端 */
  const handleSave = async () => {
    const count = selected.length;
    if (count < MIN_SCHEME_COLORS || count > MAX_SCHEME_COLORS) {
      showToast({
        kind: 'error',
        text: `请选择 ${MIN_SCHEME_COLORS}~${MAX_SCHEME_COLORS} 个色块（当前 ${count} 个）`,
      });
      return;
    }
    if (!online) {
      showToast({ kind: 'error', text: '当前离线，保存需要联网' });
      return;
    }

    const cfg = loadConfig();
    if (!cfg.token || !cfg.repo) {
      showToast({ kind: 'error', text: '尚未配置 GitHub 数据仓，请到设置页完成配置' });
      return;
    }

    const scheme = buildScheme();
    // 先更新内存，失败也不丢用户输入
    upsertScheme(scheme);

    setSaving(true);
    setSyncStatus({ phase: 'loading' });
    let nextSchemes: ColorScheme[] = schemes;
    try {
      // 合并基线：本次会话还没有远端状态时（例如刷新页面后直接进编辑器），
      // 先拉一次最新远端。否则提交的数组里只有当前这一个方案，
      // 会把远端其它方案整体覆盖掉。
      let baseSchemes = schemes;
      let baseSha = remoteSha;
      if (!baseSha) {
        const fresh = await pullSchemes(cfg);
        baseSchemes = fresh.schemes;
        baseSha = fresh.sha;
        setSchemes(fresh.schemes);
        setRemoteSha(fresh.sha);
      }
      nextSchemes = baseSchemes.some((s) => s.schemeId === scheme.schemeId)
        ? baseSchemes.map((s) => (s.schemeId === scheme.schemeId ? scheme : s))
        : [scheme, ...baseSchemes];

      const result = await pushSchemes(cfg, nextSchemes, baseSha);
      setRemoteSha(result.sha);
      setSyncStatus({ phase: 'ready', version: 'synced' });
      showToast({ kind: 'ok', text: '已保存到 GitHub 数据仓' });
      // v12：保存成功后自动退出编辑器，回到「我的方案」列表（列表页给出保存成功提示）
      if (exitTimer.current) window.clearTimeout(exitTimer.current);
      exitTimer.current = window.setTimeout(() => {
        navigate('/schemes', { state: { justSaved: true } });
      }, 600);
    } catch (err) {
      if (err instanceof GithubError && err.status === 409) {
        // 冲突：先自动导出本地 JSON 备份，再进入三选一裁决
        exportSchemesToFile(nextSchemes);
        try {
          const fresh = await pullSchemes(cfg);
          setConflict({ local: nextSchemes, remote: fresh.schemes });
          setSyncStatus({
            phase: 'conflict',
            localData: nextSchemes,
            remoteData: fresh.schemes,
          });
        } catch {
          setConflict({ local: nextSchemes, remote: [] });
        }
        showToast({ kind: 'error', text: '保存冲突：远端已被修改，已自动导出本地备份' });
      } else {
        const msg =
          err instanceof Error ? err.message : '保存失败，请检查网络与仓库配置后重试';
        setSyncStatus({ phase: 'error', message: msg });
        showToast({ kind: 'error', text: `保存失败：${msg}` });
      }
    } finally {
      setSaving(false);
    }
  };

  /** 冲突裁决后重新推送 */
  const resolveConflict = async (choice: 'local' | 'remote' | 'merge') => {
    if (!conflict) return;
    const cfg = loadConfig();
    let payload: ColorScheme[];
    if (choice === 'local') payload = conflict.local;
    else if (choice === 'remote') payload = conflict.remote;
    else payload = mergeSchemes(conflict.local, conflict.remote);

    setSaving(true);
    try {
      const fresh = await pullSchemes(cfg);
      const result = await pushSchemes(cfg, payload, fresh.sha);
      setRemoteSha(result.sha);
      setSchemes(payload);
      setConflict(null);
      setSyncStatus({ phase: 'ready', version: 'synced' });
      showToast({ kind: 'ok', text: '冲突已解决并保存' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '冲突处理失败';
      showToast({ kind: 'error', text: msg });
    } finally {
      setSaving(false);
    }
  };

  /** 上传实例图：先压缩 → 先传图片文件 → 再把路径写进方案记录 */
  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const cfg = loadConfig();
    if (!cfg.token || !cfg.repo) {
      showToast({ kind: 'error', text: '请先到设置页配置 GitHub 数据仓再上传实例图' });
      return;
    }
    setUploading(true);
    try {
      const added: SchemeInstance[] = [];
      const urls: Record<string, string> = {};
      let index =
        instances.reduce((max, inst) => {
          const m = /(\d+)\.jpg$/.exec(inst.path);
          return Math.max(max, m ? Number(m[1]) : 0);
        }, 0) + 1;

      for (const file of Array.from(files)) {
        const compressed = await compressImage(file);
        const path = instancePath(targetId, index);
        await uploadInstance(cfg.token, cfg.repo, cfg.branch, path, compressed.blob);
        added.push({ path, uploadedAt: nowIso(), name: file.name });
        urls[path] = URL.createObjectURL(compressed.blob);
        index += 1;
      }

      setInstances((prev) => [...prev, ...added]);
      setLocalUrls((prev) => ({ ...prev, ...urls }));
      showToast({ kind: 'ok', text: `已上传 ${added.length} 张实例图，保存方案后写入数据仓` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '上传失败';
      showToast({ kind: 'error', text: `实例图上传失败：${msg}` });
    } finally {
      setUploading(false);
    }
  };

  /** 删除实例图：同步删掉数据仓里的文件 */
  const handleDeleteInstance = async (inst: SchemeInstance) => {
    const cfg = loadConfig();
    if (cfg.token && cfg.repo) {
      try {
        await deleteInstance(cfg.token, cfg.repo, cfg.branch, inst.path);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '删除失败';
        showToast({ kind: 'error', text: `实例图删除失败：${msg}` });
        return;
      }
    }
    setInstances((prev) => prev.filter((i) => i.path !== inst.path));
    showToast({ kind: 'info', text: '实例图已删除，请保存方案同步记录' });
  };

  return (
    <div className={styles.page} data-testid="scheme-editor-page">
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          onClick={() => navigate(-1)}
          aria-label="返回"
        >
          ‹
        </button>
        <input
          className={styles.nameInput}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="方案名称（留空则显示「未命名方案」）"
          data-testid="scheme-name-input"
          aria-label="方案名称"
        />
      </header>

      {/* 预览：整幅铺满页面宽度（无卡片边框 / 圆角 / 留白），点击进入全屏预览 */}
      <div
        className={styles.previewBleed}
        onClick={() => setPreviewOpen(true)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') setPreviewOpen(true); }}
        title="点击看全屏预览"
        data-testid="editor-preview-wrap"
      >
        <SchemePreview colors={selectedItems} testId="editor-preview" />
        <button
          type="button"
          className={styles.expandBtn}
          onClick={(e) => {
            e.stopPropagation();
            setPreviewOpen(true);
          }}
          data-testid="editor-expand-preview"
          aria-label="看全屏预览"
          title="看全屏预览"
        >
          ⤢
        </button>
      </div>

      <p className={styles.hint}>
        主色全屏铺底，第 2 个色块作英文主视觉，其余色块以圆圈／圆环点缀；第 1 个色块即主色
      </p>

      {selected.length > 1 && (
        <p className={styles.hint} data-testid="drag-hint">
          长按 ≡ 拖动手柄可调整色块顺序，松手即生效
        </p>
      )}

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>
            色块（{selected.length}/{MAX_SCHEME_COLORS}）
          </h2>
          <button
            type="button"
            className={styles.addColorBtn}
            onClick={() => setPickerOpen(true)}
            data-testid="add-color-button"
          >
            ＋ 添加色块
          </button>
        </div>

        {selected.length === 0 ? (
          <p className={styles.emptyHint} data-testid="color-list-empty">
            还没有选择颜色，点「添加色块」从色彩库挑选（可多选）
          </p>
        ) : (
          <div className={styles.colorList} data-testid="color-list" ref={listRef}>
            {selected.map((colorId, index) => {
              const item = colors.find((c) => c.id === colorId);
              const hex = item ? `#${item.hex}` : '未知';
              return (
                <div
                  /* v12：key 用 colorId（稳定身份）。拖拽过程中实时换序时 React 会移动 DOM 节点而不是重建，
                     这样 pointer capture 不会在换序瞬间丢失 —— 这是 iPhone 上能连续拖的前提。 */
                  key={colorId}
                  className={`${styles.colorRow} ${index === 0 ? styles.primaryRow : ''} ${
                    dragIndex === index ? styles.draggingRow : ''
                  }`}
                  data-testid={`color-row-${index}`}
                  data-color-id={colorId}
                  data-color-index={index}
                  data-dragging={dragIndex === index ? 'true' : 'false'}
                >
                  <span
                    className={styles.colorSwatch}
                    style={{ backgroundColor: item ? `#${item.hex}` : '#EFEFEF' }}
                  />
                  <span className={styles.colorInfo}>
                    <span className={styles.colorName}>
                      {index === 0 && <em className={styles.primaryBadge}>主色</em>}
                      <span className={styles.colorNameText}>{item ? item.name : colorId}</span>
                    </span>
                    <span className={styles.colorHex}>{hex}</span>
                  </span>
                  <span className={styles.rowActions}>
                    {/* v12：调序改为拖拽（替换 ↑↓ 按钮）。用 Pointer Events 实现，
                        iOS Safari 触屏上 HTML5 drag&drop 不可靠，这里 touch-action:none + 指针捕获，
                        长按手柄即可拖动换序。 */}
                    <button
                      type="button"
                      className={styles.dragHandle}
                      onPointerDown={startDrag(index)}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onLostPointerCapture={endDrag}
                      onContextMenu={(e) => e.preventDefault()}
                      aria-label={`拖动调整第 ${index + 1} 个色块的顺序`}
                      data-testid={`color-drag-${index}`}
                    >
                      ≡
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={() => removeColor(index)}
                      aria-label={`移除第 ${index + 1} 个色块`}
                      data-testid={`color-remove-${index}`}
                    >
                      ✕
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>方案实例图（{instances.length}）</h2>
          <label className={styles.uploadBtn} data-testid="instance-upload-label">
            {uploading ? '上传中…' : '＋ 上传图片'}
            <input
              type="file"
              accept="image/*"
              multiple
              className={styles.hiddenFile}
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
              data-testid="instance-file-input"
            />
          </label>
        </div>
        <InstanceGallery
          instances={instances}
          localUrls={localUrls}
          onDelete={(inst) => {
            void handleDeleteInstance(inst);
          }}
        />
      </section>

      <label className={styles.notesWrap}>
        <span className={styles.notesLabel}>备注</span>
        <textarea
          className={styles.notes}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="记录面料、工艺等备注（可选）"
          data-testid="scheme-notes-input"
        />
      </label>

      <button
        type="button"
        className={styles.saveBtn}
        onClick={handleSave}
        disabled={saving}
        data-testid="scheme-save"
      >
        {saving ? '保存中…' : '保存到 GitHub 数据仓'}
      </button>

      {toast && (
        <div className={`${styles.toast} ${styles[`toast_${toast.kind}`]}`} data-testid="editor-toast">
          {toast.text}
        </div>
      )}

      <ColorPicker
        open={pickerOpen}
        title="选择颜色（可多选）"
        colors={colors}
        currentColorId={null}
        selectedColorIds={selected}
        footerHint={`已选 ${selected.length} / ${MAX_SCHEME_COLORS} 个色块，第 1 个为主色`}
        onPick={pickColor}
        onClose={() => setPickerOpen(false)}
      />

      {conflict && (
        <div className={styles.overlay} data-testid="conflict-overlay">
          <div className={styles.conflictPanel}>
            <h2 className={styles.conflictTitle}>保存冲突</h2>
            <p className={styles.conflictText}>
              远端文件在你编辑期间被改动了。本地版本已自动导出为 JSON 备份文件，
              请选择保留方式：
            </p>
            <button
              type="button"
              className={styles.conflictBtn}
              onClick={() => resolveConflict('local')}
              data-testid="conflict-local"
            >
              本地覆盖远端（推荐，最后保存者胜）
            </button>
            <button
              type="button"
              className={styles.conflictBtn}
              onClick={() => resolveConflict('remote')}
              data-testid="conflict-remote"
            >
              远端覆盖本地
            </button>
            <button
              type="button"
              className={styles.conflictBtn}
              onClick={() => resolveConflict('merge')}
              data-testid="conflict-merge"
            >
              合并两端方案
            </button>
            <button
              type="button"
              className={styles.conflictCancel}
              onClick={() => setConflict(null)}
            >
              稍后处理
            </button>
          </div>
        </div>
      )}

      {/* 全屏预览：与「我的方案」详情页预览完全一致（同一个全屏容器） */}
      <ImageViewer open={previewOpen} onClose={() => setPreviewOpen(false)} fullBleed>
        <SchemePreview colors={selectedItems} testId="editor-preview-large" />
      </ImageViewer>
    </div>
  );
}

export default SchemeEditor;
