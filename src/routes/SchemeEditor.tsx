import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Assignments, ColorItem, ColorScheme } from '../types';
import { useApp } from '../hooks/useApp';
import { buildColorMap, resolveBlockColorId } from '../utils/color';
import { generateDefaultSchemeName, generateSchemeId, nowIso } from '../utils/id';
import { GithubError } from '../services/github-api';
import { mergeSchemes, pullSchemes, pushSchemes } from '../services/sync';
import {
  exportSchemesToFile,
  loadConfig,
} from '../services/storage';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import PoloSweaterSVG from '../components/PoloSweaterSVG';
import ColorPicker from '../components/ColorPicker';
import ImageViewer from '../components/ImageViewer';
import styles from './SchemeEditor.module.css';

type Toast = { kind: 'ok' | 'error' | 'info'; text: string } | null;

export function SchemeEditor() {
  const { schemeId, styleId } = useParams();
  const navigate = useNavigate();
  const { colors, styles: styleDefs, schemes, setSchemes, upsertScheme, setSyncStatus, remoteSha, setRemoteSha } =
    useApp();
  const online = useOnlineStatus();

  const isNew = schemeId === 'new';
  const targetStyleId = styleId ?? 'polo_sweater';
  const styleDef = styleDefs.find((s) => s.styleId === targetStyleId) ?? styleDefs[0];

  const existing = useMemo(
    () => (isNew ? undefined : schemes.find((s) => s.schemeId === schemeId)),
    [isNew, schemeId, schemes],
  );

  const [name, setName] = useState<string>(() => existing?.name ?? generateDefaultSchemeName());
  const [assignments, setAssignments] = useState<Assignments>(
    () => existing?.assignments ?? {},
  );
  const [notes, setNotes] = useState<string>(existing?.notes ?? '');
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<{ local: ColorScheme[]; remote: ColorScheme[] } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const colorMap = useMemo(() => buildColorMap(colors), [colors]);

  const showToast = useCallback((t: Toast) => {
    setToast(t);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  /** 进入编辑已有方案时同步一次（首次从列表跳转时 schemes 可能尚未填充） */
  useEffect(() => {
    if (isNew || existing) return;
    if (schemes.length === 0) return;
    // schemes 到达后如果仍找不到，说明方案不存在 → 返回列表
    if (!schemes.find((s) => s.schemeId === schemeId)) {
      navigate('/schemes', { replace: true });
    }
  }, [isNew, existing, schemes, schemeId, navigate]);

  /** 逻辑色块列表（去重，保留插入顺序） */
  const logicalBlocks = useMemo(() => {
    const seen = new Set<string>();
    const list: { blockId: string; blockName: string; required: boolean }[] = [];
    for (const b of styleDef?.blocks ?? []) {
      if (seen.has(b.blockId)) continue;
      seen.add(b.blockId);
      list.push({ blockId: b.blockId, blockName: b.blockName, required: b.required });
    }
    return list;
  }, [styleDef]);

  if (!styleDef) {
    return <div className={styles.page}>样式数据缺失</div>;
  }

  const missingRequired = logicalBlocks.filter(
    (b) => b.required && !assignments[b.blockId],
  );

  const pickColor = (color: ColorItem) => {
    if (!activeBlockId) return;
    setAssignments((prev) => ({ ...prev, [activeBlockId]: color.id }));
    setPickerOpen(false);
  };

  const clearColor = (blockId: string) => {
    setAssignments((prev) => ({ ...prev, [blockId]: null }));
  };

  /** 组装最终方案对象 */
  const buildScheme = (): ColorScheme => {
    const now = nowIso();
    const base = existing;
    return {
      // 编辑已有方案时沿用 URL 里的 schemeId：即使刷新页面导致本地列表为空，
      // 也不会因「找不到旧记录」而新建出重复方案。
      schemeId: base?.schemeId ?? (isNew ? generateSchemeId() : (schemeId ?? generateSchemeId())),
      name: name.trim() || generateDefaultSchemeName(),
      styleId: styleDef.styleId,
      assignments: { ...assignments },
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
      notes,
    };
  };

  /** 保存：先写内存（保留编辑态），再推送远端 */
  const handleSave = async () => {
    if (missingRequired.length > 0) {
      showToast({
        kind: 'error',
        text: `请先为所有必选色块选择颜色（${missingRequired.map((b) => b.blockName).join('、')}）`,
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
    // 冲突分支要用到提交内容，故提到 try 外声明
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
      // 远端已有同 id 方案 → 按「编辑该方案」合并；否则作为新方案插到最前
      nextSchemes = baseSchemes.some((s) => s.schemeId === scheme.schemeId)
        ? baseSchemes.map((s) => (s.schemeId === scheme.schemeId ? scheme : s))
        : [scheme, ...baseSchemes];

      const result = await pushSchemes(cfg, nextSchemes, baseSha);
      setRemoteSha(result.sha);
      setSyncStatus({ phase: 'ready', version: 'synced' });
      showToast({ kind: 'ok', text: '已保存到 GitHub 数据仓' });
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

  const currentBlock = logicalBlocks.find((b) => b.blockId === activeBlockId) ?? null;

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
          placeholder="方案名称"
          data-testid="scheme-name-input"
          aria-label="方案名称"
        />
      </header>

      <div
        className={styles.previewWrap}
        onClick={(e) => {
          // 点在色块热区上 = 选色，不触发大图；点空白处 = 看大图
          const target = e.target as HTMLElement | null;
          if (target?.closest?.('[data-testid^="hit-polo-"]')) return;
          setPreviewOpen(true);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') setPreviewOpen(true); }}
        title="点击看大图"
      >
        <PoloSweaterSVG
          style={styleDef}
          assignments={assignments}
          colorMap={colorMap}
          selectedBlockId={activeBlockId}
          onBlockClick={(blockId) => {
            setActiveBlockId(blockId);
            setPickerOpen(true);
          }}
          interactive
        />
        <button
          type="button"
          className={styles.expandBtn}
          onClick={(e) => {
            e.stopPropagation();
            setPreviewOpen(true);
          }}
          data-testid="editor-expand-preview"
          aria-label="看大图"
          title="看大图"
        >
          ⤢
        </button>
      </div>

      <p className={styles.hint}>点击图中的色块即可选择颜色</p>

      <div className={styles.blockList}>
        {logicalBlocks.map((b) => {
          const colorId = assignments[b.blockId];
          const color = colorId ? colors.find((c) => c.id === colorId) : null;
          const effectiveId = resolveBlockColorId(
            { ...b, svgPathId: '' },
            assignments,
          );
          const effectiveColor = effectiveId ? colors.find((c) => c.id === effectiveId) : null;
          const isActive = activeBlockId === b.blockId;
          return (
            <div
              key={b.blockId}
              className={`${styles.blockRow} ${isActive ? styles.activeRow : ''}`}
              data-testid={`block-row-${b.blockId}`}
            >
              <button
                type="button"
                className={styles.blockBtn}
                onClick={() => {
                  setActiveBlockId(b.blockId);
                  setPickerOpen(true);
                }}
              >
                <span
                  className={styles.blockSwatch}
                  style={{
                    backgroundColor: effectiveColor ? `#${effectiveColor.hex}` : '#EFEFEF',
                  }}
                />
                <span className={styles.blockName}>
                  {b.blockName}
                  {b.required ? <em className={styles.required}>必选</em> : null}
                </span>
                <span className={styles.blockHex}>
                  {effectiveColor ? `#${effectiveColor.hex}` : '未选择'}
                </span>
              </button>
              {color && (
                <button
                  type="button"
                  className={styles.clearBtn}
                  onClick={() => clearColor(b.blockId)}
                  aria-label={`清除${b.blockName}颜色`}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </div>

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
        title={currentBlock ? `为「${currentBlock.blockName}」选择颜色` : '选择颜色'}
        colors={colors}
        currentColorId={activeBlockId ? assignments[activeBlockId] ?? null : null}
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

      <ImageViewer open={previewOpen} onClose={() => setPreviewOpen(false)}>
        <PoloSweaterSVG
          style={styleDef}
          assignments={assignments}
          colorMap={colorMap}
          showBadges={false}
          testId="polo-sweater-svg-large"
        />
      </ImageViewer>
    </div>
  );
}

export default SchemeEditor;
