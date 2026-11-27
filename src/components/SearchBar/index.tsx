import styles from './SearchBar.module.css';

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function SearchBar({ value, onChange, placeholder }: SearchBarProps) {
  return (
    <div className={styles.wrap}>
      <span className={styles.icon} aria-hidden="true">
        🔍
      </span>
      <input
        type="search"
        className={styles.input}
        value={value}
        placeholder={placeholder ?? '搜索名称或 HEX（如 FFB / 樱）'}
        onChange={(e) => onChange(e.target.value)}
        data-testid="color-search-input"
        aria-label="搜索色卡"
      />
      {value && (
        <button
          type="button"
          className={styles.clear}
          onClick={() => onChange('')}
          aria-label="清空搜索"
        >
          ✕
        </button>
      )}
    </div>
  );
}

export default SearchBar;
