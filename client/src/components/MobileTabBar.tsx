import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

/**
 * Phone-only bottom tab bar. Renders nothing on tablet and desktop.
 * Each role gets the screens it already has in the Navbar, and "Menu" opens the Navbar drawer.
 */
const PHONE = '(max-width: 767px)';

type Tab = { to: string; label: string; icon: string; also?: string[] };

const tabsFor = (role?: string, staffType?: string | null): Tab[] => {
  const home: Tab = { to: '/dashboard', label: 'Home', icon: '🏠' };
  const arrivals: Tab = { to: '/arrivals', label: 'Arrivals', icon: '🚚' };

  if (role === 'inventory_staff' || role === 'inventory_head') return [arrivals];
  if (role === 'staff' || role === 'paddy_supervisor') {
    return [
      { to: '/sample-entry', label: 'Sample', icon: '🌾' },
      ...(role === 'staff' ? [{ to: '/cooking-book', label: 'Cooking', icon: '🍚' }] : []),
      ...(staffType === 'location' ? [{ to: '/physical-inspection', label: 'Loading', icon: '📦' }] : []),
      ...(role === 'staff' ? [arrivals] : []),
    ];
  }
  if (role === 'manager' || role === 'ceo' || role === 'admin' || role === 'md') {
    return [home, { to: '/paddy-sample-reports', label: 'Samples', icon: '🌾', also: ['/owner-sample-reports'] }, arrivals];
  }
  return [home];
};

const MobileTabBar: React.FC = () => {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [isPhone, setIsPhone] = useState(() => window.matchMedia(PHONE).matches);

  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const onChange = () => setIsPhone(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (!isPhone || !user) return null;
  const tabs = tabsFor(user.role, (user as any).staffType);
  const onTab = (t: Tab) => pathname === t.to || !!t.also?.includes(pathname);

  return (
    <div className="app-tabbar" role="navigation" aria-label="Quick tabs">
      {tabs.map((t) => (
        <Link key={t.to} to={t.to} className={onTab(t) ? 'app-tab active' : 'app-tab'}>
          <span className="app-tab-icon" aria-hidden="true">{t.icon}</span>
          <span>{t.label}</span>
        </Link>
      ))}
      <button
        type="button"
        className={tabs.some(onTab) ? 'app-tab' : 'app-tab active'}
        onClick={() => window.dispatchEvent(new Event('app:toggle-menu'))}
      >
        <span className="app-tab-icon" aria-hidden="true">☰</span>
        <span>Menu</span>
      </button>
    </div>
  );
};

export default MobileTabBar;
