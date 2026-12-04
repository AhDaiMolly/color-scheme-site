import { NavLink } from 'react-router-dom';
import styles from './BottomNav.module.css';

/** v11：页签改为纯文字，不再带 emoji / 图标 */
const ITEMS = [
  { to: '/', label: '色彩库' },
  { to: '/schemes', label: '我的方案' },
  { to: '/settings', label: '设置' },
];

export function BottomNav() {
  return (
    <nav className={`${styles.nav} app-bottom-nav`} data-testid="bottom-nav">
      {ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) =>
            `${styles.item} ${isActive ? styles.active : ''}`
          }
          data-testid={`bottom-nav-${item.to === '/' ? 'library' : item.to.slice(1)}`}
        >
          <span className={styles.label}>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default BottomNav;
