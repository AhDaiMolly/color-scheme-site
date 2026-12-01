import { NavLink } from 'react-router-dom';
import styles from './BottomNav.module.css';

const ITEMS = [
  { to: '/', label: '色彩库', icon: '🎨' },
  { to: '/styles', label: '样式库', icon: '👕' },
  { to: '/schemes', label: '我的方案', icon: '📁' },
  { to: '/settings', label: '设置', icon: '⚙️' },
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
        >
          <span className={styles.icon}>{item.icon}</span>
          <span className={styles.label}>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default BottomNav;
