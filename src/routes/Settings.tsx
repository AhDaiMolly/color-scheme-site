import { useEffect, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { verifyToken, GithubError } from '../services/github-api';
import { pullSchemes, pushSchemes } from '../services/sync';
import {
  clearConfig,
  loadConfig,
  saveRepo,
  saveToken,
} from '../services/storage';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { APP_VERSION, APP_VERSION_LABEL } from '../version';
import { getRenderEngine, subscribeRenderEngine, type RenderEngine } from '../components/PoloSweaterSVG';
import styles from './Settings.module.css';

type Msg = { kind: 'ok' | 'error' | 'info'; text: string } | null;

export function Settings() {
  const { setSchemes, setRemoteSha, setSyncStatus, remoteSha, syncStatus } = useApp();
  const online = useOnlineStatus();

  const cfg = loadConfig();
  const [token, setToken] = useState(cfg.token);
  const [repo, setRepo] = useState(cfg.repo);
  const [branch, setBranch] = useState(cfg.branch || 'main');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'test' | 'save' | 'sync'>('idle');
  const [msg, setMsg] = useState<Msg>(null);

  /** 渲染引擎状态（Canvas 2D 自检结果；降级时这里会显示原因） */
  const initialEngine = getRenderEngine();
  const [engine, setEngine] = useState<RenderEngine>(initialEngine.engine);
  const [engineReason, setEngineReason] = useState<string | undefined>(initialEngine.reason);
  useEffect(() => {
    return subscribeRenderEngine((d) => {
      setEngine(d.engine);
      setEngineReason(d.reason);
    });
  }, []);

  /** 保存配置（令牌只落 localStorage） */
  const handleSave = () => {
    const trimmedRepo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
    if (!token.trim()) {
      setMsg({ kind: 'error', text: '请填写 Personal Access Token' });
      return;
    }
    if (!/^[^/\s]+\/[^/\s]+$/.test(trimmedRepo)) {
      setMsg({ kind: 'error', text: '仓库名格式应为 owner/repo' });
      return;
    }
    saveToken(token.trim());
    saveRepo(trimmedRepo, branch.trim() || 'main');
    setMsg({ kind: 'ok', text: '配置已保存到本机浏览器（令牌不会上传到任何服务器）' });
  };

  /** 测试连接：校验令牌 + 确认能读到数据仓 */
  const handleTest = async () => {
    const trimmedRepo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
    if (!token.trim() || !trimmedRepo) {
      setMsg({ kind: 'error', text: '请先填写令牌与仓库名' });
      return;
    }
    setBusy('test');
    setMsg(null);
    try {
      const who = await verifyToken(token.trim());
      await pullSchemes({
        token: token.trim(),
        repo: trimmedRepo,
        branch: branch.trim() || 'main',
      });
      setMsg({
        kind: 'ok',
        text: `连接成功${who.login ? `（账号 ${who.login}）` : ''}，数据仓可读写`,
      });
    } catch (err) {
      const text =
        err instanceof GithubError
          ? err.message
          : err instanceof Error
            ? err.message
            : '连接失败';
      setMsg({ kind: 'error', text: `连接失败：${text}` });
    } finally {
      setBusy('idle');
    }
  };

  /** 立即同步：拉取远端并写回本地 */
  const handleSync = async () => {
    const trimmedRepo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
    if (!token.trim() || !trimmedRepo) {
      setMsg({ kind: 'error', text: '请先填写令牌与仓库名并保存' });
      return;
    }
    setBusy('sync');
    setSyncStatus({ phase: 'loading' });
    const c = { token: token.trim(), repo: trimmedRepo, branch: branch.trim() || 'main' };
    try {
      const pulled = await pullSchemes(c);
      setSchemes(pulled.schemes);

      // 拉取降级（source !== 'remote'）说明这次拿到的不是远端最新数据：
      // source === 'cache' 是本地过期缓存，写回会用过期数据覆盖远端；source === 'empty' 无数据可写。
      // 两种情况都跳过推送，只把本地状态更新为缓存态。
      if (pulled.source !== 'remote') {
        setSyncStatus({ phase: 'ready', version: 'local' });
        setMsg({
          kind: 'info',
          text:
            pulled.source === 'cache'
              ? `未连上远端，已从本地缓存恢复 ${pulled.schemes.length} 个方案；本次未写回远端`
              : '未连上远端且本地没有缓存；本次未写回远端',
        });
        return;
      }

      setRemoteSha(pulled.sha);
      const pushed = await pushSchemes(c, pulled.schemes, pulled.sha);
      setRemoteSha(pushed.sha);
      setSyncStatus({ phase: 'ready', version: 'synced' });
      setMsg({ kind: 'ok', text: `同步完成，共 ${pulled.schemes.length} 个方案` });
    } catch (err) {
      const text = err instanceof Error ? err.message : '同步失败';
      setSyncStatus({ phase: 'error', message: text });
      setMsg({ kind: 'error', text: `同步失败：${text}` });
    } finally {
      setBusy('idle');
    }
  };

  const handleClear = () => {
    const ok = window.confirm('确定清除本机保存的令牌与仓库配置吗？');
    if (!ok) return;
    clearConfig();
    setToken('');
    setRepo('');
    setMsg({ kind: 'info', text: '已清除本机配置' });
  };

  const standalone =
    typeof window !== 'undefined' &&
    ((window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches === true);

  return (
    <div className={styles.page} data-testid="settings-page">
      <header className={styles.header}>
        <h1 className={styles.title}>设置</h1>
      </header>

      {!online && (
        <div className={`${styles.banner} ${styles.banner_error}`}>
          当前处于离线状态，可查看已缓存的方案，但保存需要联网。
        </div>
      )}

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>GitHub 私有数据仓</h2>
        <p className={styles.hint}>
          令牌仅保存在本机浏览器的 localStorage，不会写入代码库、构建产物或任何日志；
          只会被发送到 api.github.com。
        </p>

        <label className={styles.field}>
          <span className={styles.label}>Personal Access Token (fine-grained)</span>
          <div className={styles.tokenRow}>
            <input
              className={styles.input}
              type={showToken ? 'text' : 'password'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="github_pat_…"
              autoComplete="off"
              spellCheck={false}
              data-testid="pat-input"
            />
            <button
              type="button"
              className={styles.eyeBtn}
              onClick={() => setShowToken((v) => !v)}
              aria-label={showToken ? '隐藏令牌' : '显示令牌'}
            >
              {showToken ? '隐藏' : '显示'}
            </button>
          </div>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>仓库（owner/repo，私有仓）</span>
          <input
            className={styles.input}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="例如 myname/color-scheme-data"
            autoComplete="off"
            spellCheck={false}
            data-testid="repo-input"
          />
        </label>

        <label className={styles.field}>
          <span className={styles.label}>分支</span>
          <input
            className={styles.input}
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="main"
            autoComplete="off"
            spellCheck={false}
            data-testid="branch-input"
          />
        </label>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleSave}
            data-testid="settings-save"
          >
            保存配置
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={handleTest}
            disabled={busy !== 'idle'}
            data-testid="settings-test"
          >
            {busy === 'test' ? '测试中…' : '测试连接'}
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={handleSync}
            disabled={busy !== 'idle'}
            data-testid="settings-sync"
          >
            {busy === 'sync' ? '同步中…' : '立即同步'}
          </button>
          <button type="button" className={styles.dangerBtn} onClick={handleClear} data-testid="settings-clear">
            清除配置
          </button>
        </div>

        {msg && (
          <div className={`${styles.banner} ${styles[`banner_${msg.kind}`]}`} data-testid="settings-message">
            {msg.text}
          </div>
        )}

        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>渲染引擎</span>
          <span className={styles.statusValue} data-testid="render-engine">
            {engine === 'canvas'
              ? 'canvas（Canvas 2D 合成，正常）'
              : engine === 'flat'
                ? `降级（纯色填充${engineReason ? `：${engineReason}` : ''}）`
                : 'canvas（初始化中）'}
          </span>
        </div>

        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>当前版本</span>
          <span className={styles.statusValue} data-testid="app-version">
            {APP_VERSION}（{APP_VERSION_LABEL}）
          </span>
        </div>

        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>同步状态</span>
          <span className={styles.statusValue} data-testid="sync-status">
            {syncStatus.phase === 'ready'
              ? `就绪（${syncStatus.version === 'synced' ? '已同步' : syncStatus.version === 'remote' ? '远端' : '本地缓存'}）`
              : syncStatus.phase === 'loading'
                ? '同步中…'
                : syncStatus.phase === 'error'
                  ? `错误：${syncStatus.message}`
                  : syncStatus.phase === 'conflict'
                    ? '存在冲突，待处理'
                    : '未开始'}
          </span>
          {remoteSha && <span className={styles.sha}>sha {remoteSha.slice(0, 7)}</span>}
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>添加到 iPhone 主屏幕</h2>
        <ol className={styles.steps}>
          <li>用 iOS Safari 打开本应用地址</li>
          <li>点击底部「分享」按钮</li>
          <li>选择「添加到主屏幕」</li>
          <li>确认名称为「配色方案」，点击「添加」</li>
        </ol>
        <p className={styles.hint}>
          当前运行模式：{standalone ? 'standalone（已添加到主屏幕）' : '浏览器标签页'}。
          iOS 不支持 beforeinstallprompt，需按上面步骤手动添加。
        </p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>关于</h2>
        <ul className={styles.aboutList}>
          <li>配色方案 v1.0.0 · 个人缝纫配色辅助工具</li>
          <li>数据存放于你自己的 GitHub 私有仓，无服务器、无账号体系</li>
          <li>静态托管于 GitHub Pages，全程零成本</li>
        </ul>
      </section>
    </div>
  );
}

export default Settings;
