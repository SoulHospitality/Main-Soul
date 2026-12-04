import { customPageAccess } from '../../utils/pageCatalog';
import { NavLink } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../hooks/usePermissions';
import { NAV_SECTIONS } from './Sidebar';
import { dockItems } from '../../utils/navSections';

const ICON_OF = new Map(NAV_SECTIONS.flatMap((s) => s.items).map((i) => [i.path, i.icon]));

export default function MobileDock({ onOpenMenu }) {
  const { user } = useAuth();
  const { canAccess } = usePermissions();
  const pinned = dockItems(canAccess, user?.role, Boolean(customPageAccess(user))).map((item) => ({ ...item, icon: ICON_OF.get(item.path) }));

  return (
    <nav className="pms-dock flex" aria-label="Primary">
      {pinned.map((item) => (
        <NavLink
          key={item.path}
          to={item.path}
          className={({ isActive }) => `pms-dock__item ${isActive ? 'pms-dock__item--active' : ''}`}
        >
          <item.icon className="h-5 w-5" strokeWidth={1.75} />
          <span>{item.shortLabel}</span>
        </NavLink>
      ))}
      <button type="button" className="pms-dock__item" onClick={onOpenMenu}>
        <Menu className="h-5 w-5" strokeWidth={1.75} />
        <span>Menu</span>
      </button>
    </nav>
  );
}
