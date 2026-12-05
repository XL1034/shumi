export const settingsCategories = [
  { id: 'library', labelKey: 'layout.library', icon: 'folder_open' },
  { id: 'interface', labelKey: 'layout.interface', icon: 'palette' },
  { id: 'playback', labelKey: 'layout.playbackMode', icon: 'equalizer' },
  { id: 'security', labelKey: 'layout.security', icon: 'shield' },
  { id: 'admin', labelKey: 'layout.admin', icon: 'admin_panel_settings' },
  { id: 'about', labelKey: 'layout.about', icon: 'info' },
] as const;

export type SettingsCategoryId = (typeof settingsCategories)[number]['id'];

export function isSettingsCategoryId(value: string): value is SettingsCategoryId {
  return settingsCategories.some((category) => category.id === value);
}
