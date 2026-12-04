import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from './hooks/useApp';
import BottomNav from './components/BottomNav';
import ColorLibrary from './routes/ColorLibrary';
import SchemeList from './routes/SchemeList';
import SchemeEditor from './routes/SchemeEditor';
import SchemeCompare from './routes/SchemeCompare';
import Settings from './routes/Settings';
import './index.css';

/**
 * 使用 HashRouter：GitHub Pages 对 SPA 的 history fallback 不友好，
 * hash 路由不会出现刷新 404。
 */
export function App() {
  return (
    <AppProvider>
      <HashRouter>
        <div className="app-root">
          <main className="app-main">
            <Routes>
              <Route path="/" element={<ColorLibrary />} />
              <Route path="/schemes" element={<SchemeList />} />
              <Route path="/editor/:schemeId" element={<SchemeEditor />} />
              {/* 兼容旧版带样式 id 的链接 */}
              <Route path="/editor/:schemeId/:legacyStyleId" element={<SchemeEditor />} />
              <Route path="/compare/:leftId/:rightId" element={<SchemeCompare />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<ColorLibrary />} />
            </Routes>
          </main>
          <BottomNav />
        </div>
      </HashRouter>
    </AppProvider>
  );
}

export default App;
