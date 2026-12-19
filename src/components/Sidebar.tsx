import type { ComponentType } from 'react';
import type { Screen } from './model';
import {
  BrandMark,
  IconAi,
  IconEditor,
  IconGitHub,
  IconMedia,
  IconSettings,
  IconSites,
} from './icons';

const NAV: Array<{ screen: Screen; label: string; Icon: ComponentType<{ size?: number }> }> = [
  { screen: 'editor', label: 'Editor', Icon: IconEditor },
  { screen: 'sites', label: 'Sites', Icon: IconSites },
  { screen: 'github', label: 'GitHub', Icon: IconGitHub },
  { screen: 'media', label: 'Media', Icon: IconMedia },
  { screen: 'ai', label: 'AI assistant', Icon: IconAi },
  { screen: 'settings', label: 'Settings', Icon: IconSettings },
];

export function Sidebar({
  screen,
  onNavigate,
  dirtyCount,
}: {
  screen: Screen;
  onNavigate: (screen: Screen) => void;
  dirtyCount: number;
}) {
  return (
    <nav className="sidebar" aria-label="Main">
      <ul className="sidebar-list">
        {NAV.map(({ screen: target, label, Icon }) => (
          <li key={target}>
            <button
              type="button"
              className={screen === target ? 'nav-item active' : 'nav-item'}
              aria-current={screen === target ? 'page' : undefined}
              onClick={() => onNavigate(target)}
            >
              <Icon size={19} />
              <span className="nav-label">{label}</span>
              {target === 'editor' && dirtyCount > 0 ? (
                <span className="nav-badge" aria-label={`${dirtyCount} unsaved changes`}>
                  {dirtyCount}
                </span>
              ) : null}
              {target === 'media' ? <span className="nav-sub">Internet Archive</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <p className="sidebar-foot">
        <span className="sidebar-brand">
          <BrandMark size={22} />
          <span>StanPress Beyond</span>
        </span>
        1 Open a site · 2 Edit · 3 Export or publish.
        <br />
        Local folders need no account.
      </p>
    </nav>
  );
}
