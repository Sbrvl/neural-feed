/**
 * @neuralfeed/ui: the NeuralFeed 3 design system, shared by the extension dashboard and the Mac
 * app (D44). Import './styles.css' once per page; charts live in './charts' so routes can
 * lazy-load them.
 */
export { Icon, Mark, type IconName } from './icons';
export {
  MODE_INFO,
  MODES,
  isActiveMode,
  modeColor,
  msByMode,
  clipSpans,
  spanMs,
  type DaySpan,
  type Mode,
} from './modes';
export {
  duration,
  durationDelta,
  durationSpoken,
  hourLabel,
  share,
  shareDelta,
  type Delta,
  type Direction,
} from './format';
export { applyTheme, useResolvedTheme, useTheme, type ThemePreference } from './theme';
export { THEME_CACHE_KEY } from './theme-boot';
export {
  DataSourceProvider,
  useData,
  useDataSource,
  type DataSource,
  type CreatorTime,
  type Creators,
  type DataState,
  type DayRange,
  type FeedSession,
  type PlatformAccess,
  type TodayLive,
  type UiSettings,
} from './data';
export { AppTile } from './marks/AppTile';
export {
  chromeFavicons,
  chromePlaceholder,
  imageFingerprint,
  type PlaceholderCheck,
  FaviconProvider,
  PlatformDot,
  PlatformMark,
  PlatformName,
  SiteMark,
  type FaviconResolver,
  type MarkSize,
} from './marks/SiteMark';
export { Badge, PermissionBadge, type BadgeTone, type PermissionState } from './primitives/Badge';
export { Button, IconButton, LinkButton, type ButtonVariant } from './primitives/Button';
export { Card, LockedTile, Tile } from './primitives/Card';
export { Definition } from './primitives/Definition';
export { Dialog } from './primitives/Dialog';
export { DeltaGlyph, DeltaTag, Figure, useTween, type FigureSize } from './primitives/Figure';
export { Menu, type MenuItem } from './primitives/Menu';
export { Segmented, Tabs, type Option } from './primitives/Segmented';
export { EmptyState, Kbd, Notice, Skeleton } from './primitives/States';
export { Switch } from './primitives/Switch';
export { TOAST_MS, ToastProvider, useToast, type ToastInput } from './primitives/Toast';
export { Tooltip, TooltipProvider } from './primitives/Tooltip';
