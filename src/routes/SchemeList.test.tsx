import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from '../hooks/useApp';
import SchemeList from './SchemeList';
import SchemeCompare from './SchemeCompare';
import SchemeEditor from './SchemeEditor';
import colorsRaw from '../data/colors.json';
import type { ColorItem, ColorScheme } from '../types';

/** 探针：把共享 context 里的方案数组渲染出来，便于断言状态变化 */
function StateProbe() {
  const { schemes } = useApp();
  return <div data-testid="state-probe">{JSON.stringify(schemes)}</div>;
}

/** 取预置色卡的 HEX（数据驱动断言，避免色卡重排导致断言失效） */
function hexOf(colorId: string): string {
  const item = (colorsRaw as ColorItem[]).find((c) => c.id === colorId)!;
  return item.hex;
}

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const SCHEMES: ColorScheme[] = [
  {
    schemeId: 'scheme_a',
    name: '方案A',
    styleId: 'polo_sweater',
    assignments: { collar: 'color_001', body: 'color_002', sleeve: 'color_002' },
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt: '2026-11-27T10:00:00.000Z',
    notes: '',
  },
  {
    schemeId: 'scheme_b',
    name: '方案B',
    styleId: 'polo_sweater',
    assignments: { collar: 'color_003', body: 'color_004', sleeve: 'color_005' },
    createdAt: '2026-11-27T11:00:00.000Z',
    updatedAt: '2026-11-27T11:00:00.000Z',
    notes: '',
  },
];

let fetchMock: ReturnType<typeof vi.fn>;

function mockRemote(schemes: ColorScheme[]) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ content: { sha: 'newsha' } }),
      };
    }
    if (String(url).includes('schemes.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sha: 'remotesha',
          content: b64(JSON.stringify(schemes)),
          encoding: 'base64',
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ login: 'alice' }) };
  });
}

beforeEach(() => {
  window.localStorage.clear();
  localStorage.setItem('cs.github.token', 'github_pat_TEST');
  localStorage.setItem('cs.github.repo', 'owner/data');
  localStorage.setItem('cs.github.branch', 'main');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('方案列表（AC-P3 / AC-P4 / AC-P5 / AC-P6 / AC-P7）', () => {
  it('从 GitHub 拉取并展示方案（含缩略图、名称、更新时间）', async () => {
    mockRemote(SCHEMES);
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/schemes']}>
          <Routes>
            <Route path="/schemes" element={<SchemeList />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
    expect(screen.getByText('方案A')).toBeTruthy();
    // 每个方案都显示更新时间
    expect(screen.getAllByText(/更新于/).length).toBe(2);
    // 缩略图是 SVG 预览
    expect(screen.getAllByTestId('polo-sweater-svg').length).toBeGreaterThanOrEqual(2);
  });

  it('勾选两个方案后「并排对比」按钮可用', async () => {
    mockRemote(SCHEMES);
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/schemes']}>
          <Routes>
            <Route path="/schemes" element={<SchemeList />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
    const compareBtn = screen.getByTestId('compare-button') as HTMLButtonElement;
    expect(compareBtn.disabled).toBe(true);
    const boxes = screen.getAllByTestId('scheme-checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    expect(screen.getByTestId('selected-count').textContent).toContain('2');
    expect((screen.getByTestId('compare-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('复制方案生成「副本」且不改动原方案（AC-P5 / AC-P6）', async () => {
    mockRemote(SCHEMES);
    render(
      <AppProvider>
        <StateProbe />
        <MemoryRouter initialEntries={['/schemes']}>
          <Routes>
            <Route path="/schemes" element={<SchemeList />} />
            <Route path="/editor/:schemeId/:styleId" element={<SchemeEditor />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('scheme-copy')[0]);
    // 复制后进入编辑页（PRD §3.2），方案名带「副本」后缀
    await waitFor(() => expect(screen.getByTestId('scheme-editor-page')).toBeTruthy());
    expect((screen.getByTestId('scheme-name-input') as HTMLInputElement).value).toBe('方案A 副本');

    // 副本是新 schemeId；原方案名称与配色均未被改动
    const state = JSON.parse(screen.getByTestId('state-probe').textContent || '[]') as ColorScheme[];
    const origin = state.find((s) => s.schemeId === 'scheme_a')!;
    const copy = state.find((s) => s.name === '方案A 副本')!;
    expect(copy).toBeTruthy();
    expect(copy.schemeId).not.toBe('scheme_a');
    expect(origin.name).toBe('方案A');
    expect(origin.assignments).toEqual(SCHEMES[0].assignments);
  });

  it('删除方案需要二次确认并从列表移除', async () => {
    mockRemote(SCHEMES);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/schemes']}>
          <Routes>
            <Route path="/schemes" element={<SchemeList />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('scheme-delete')[0]);
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));
    expect(confirmSpy).toHaveBeenCalled();
  });

  it('取消确认时不删除', async () => {
    mockRemote(SCHEMES);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/schemes']}>
          <Routes>
            <Route path="/schemes" element={<SchemeList />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('scheme-delete')[0]);
    expect(screen.getAllByTestId('scheme-card')).toHaveLength(2);
  });
});

describe('双方案并排对比（AC-P7 / AC-P8）', () => {
  it('左右并排渲染两个 SVG 预览并列出各色块 HEX', async () => {
    mockRemote(SCHEMES);
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/compare/scheme_a/scheme_b']}>
          {/* 列表页负责拉取远端方案并写入共享 context */}
          <SchemeList />
          <Routes>
            <Route path="/compare/:leftId/:rightId" element={<SchemeCompare />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>,
    );

    // 等待 context 中拿到远端方案后，对比页才会渲染出两侧预览
    await waitFor(() => {
      expect(screen.getByTestId('compare-side-0').querySelector('svg')).not.toBeNull();
    });

    const left = screen.getByTestId('compare-side-0');
    const right = screen.getByTestId('compare-side-1');
    expect(left.querySelector('svg')).not.toBeNull();
    expect(right.querySelector('svg')).not.toBeNull();

    // 两侧用的是各自方案的配色（贴图层用 --c 自定义属性承载底色）
    const leftCollar = left.querySelector('[data-testid="block-polo-collar"]') as HTMLElement;
    const rightCollar = right.querySelector('[data-testid="block-polo-collar"]') as HTMLElement;
    // 方案A collar=color_001（樱花粉 FFB6C1）、方案B collar=color_003（樱桃红 FF0000）
    const leftHex = leftCollar.style.getPropertyValue('--c').toUpperCase();
    const rightHex = rightCollar.style.getPropertyValue('--c').toUpperCase();
    expect(leftHex).toBe('#' + hexOf('color_001'));
    expect(rightHex).toBe('#' + hexOf('color_003'));
    expect(leftHex).not.toBe(rightHex);
  });
});
