import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';
import type { ColorItem, ColorScheme, StyleDefinition, SyncStatus } from '../types';
import { useColors, useStyles } from './useColors';

/** reducer 内部状态（不含派发给组件的方法） */
interface AppReducerState {
  schemes: ColorScheme[];
  syncStatus: SyncStatus;
  remoteSha: string | null;
}

export interface AppContextValue extends AppReducerState {
  colors: ColorItem[];
  styles: StyleDefinition[];
  setSchemes: (schemes: ColorScheme[]) => void;
  upsertScheme: (scheme: ColorScheme) => void;
  removeScheme: (schemeId: string) => void;
  setSyncStatus: (status: SyncStatus) => void;
  setRemoteSha: (sha: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

type Action =
  | { type: 'set_schemes'; schemes: ColorScheme[] }
  | { type: 'upsert_scheme'; scheme: ColorScheme }
  | { type: 'remove_scheme'; schemeId: string }
  | { type: 'set_sync_status'; status: SyncStatus }
  | { type: 'set_remote_sha'; sha: string | null };

function reducer(state: AppReducerState, action: Action): AppReducerState {
  switch (action.type) {
    case 'set_schemes':
      return { ...state, schemes: action.schemes };
    case 'upsert_scheme': {
      const idx = state.schemes.findIndex((s) => s.schemeId === action.scheme.schemeId);
      const schemes = [...state.schemes];
      if (idx >= 0) schemes[idx] = action.scheme;
      else schemes.unshift(action.scheme);
      return { ...state, schemes };
    }
    case 'remove_scheme':
      return { ...state, schemes: state.schemes.filter((s) => s.schemeId !== action.schemeId) };
    case 'set_sync_status':
      return { ...state, syncStatus: action.status };
    case 'set_remote_sha':
      return { ...state, remoteSha: action.sha };
    default:
      return state;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const colors = useColors();
  const styles = useStyles();

  const [state, dispatch] = useReducer(reducer, {
    schemes: [],
    syncStatus: { phase: 'idle' } as SyncStatus,
    remoteSha: null,
  });

  const value = useMemo<AppContextValue>(
    () => ({
      colors,
      styles,
      schemes: state.schemes,
      syncStatus: state.syncStatus,
      remoteSha: state.remoteSha,
      setSchemes: (schemes) => dispatch({ type: 'set_schemes', schemes }),
      upsertScheme: (scheme) => dispatch({ type: 'upsert_scheme', scheme }),
      removeScheme: (schemeId) => dispatch({ type: 'remove_scheme', schemeId }),
      setSyncStatus: (status) => dispatch({ type: 'set_sync_status', status }),
      setRemoteSha: (sha) => dispatch({ type: 'set_remote_sha', sha }),
    }),
    [colors, styles, state.schemes, state.syncStatus, state.remoteSha],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
