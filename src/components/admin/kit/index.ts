/**
 * The admin kit — read ADMIN_DESIGN.md (same folder) before building a page.
 *
 * import { AdminPage, DataList, Toolbar, Sheet, … } from "@/components/admin/kit";
 */
import "./admin.css";

export { AdminPage, type PageAction } from "./AdminPage";
export {
  Button,
  IconButton,
  type ButtonProps,
  type ButtonVariant,
  type IconButtonProps,
} from "./Button";
export { ConfirmDialog, type ConfirmOptions } from "./ConfirmDialog";
export { useConfirm } from "./useConfirm";
export {
  DataList,
  type DataCard,
  type DataColumn,
  type DataListProps,
  type DataSort,
} from "./DataList";
export { EmptyState } from "./EmptyState";
export {
  Checkbox,
  Field,
  FormSection,
  SelectInput,
  Switch,
  TextArea,
  TextInput,
  type TextInputProps,
} from "./Form";
export { CONTROL, useFieldControl } from "./fieldControl";
export {
  formatCompact,
  formatCount,
  formatDate,
  formatMoney,
  formatRelative,
  type Currency,
} from "./format";
export { Count, Money } from "./Money";
export { KeyValue, type KeyValueItem } from "./KeyValue";
export { MENU_ITEM, MENU_SURFACE, OverflowMenu, type MenuAction } from "./OverflowMenu";
export { SaveBar } from "./SaveBar";
export { Panel, Section } from "./Section";
export { tabPanelId } from "./a11y";
export { Segmented, Tabs, type SegmentOption, type TabItem } from "./Segmented";
export { Sheet, type SheetSize } from "./Sheet";
export { LoadingLabel, Skeleton, SkeletonText } from "./Skeleton";
export { StatRow, StatTile, type StatTrend } from "./Stat";
export { StatusBadge } from "./StatusBadge";
export { ORDER_STATUS, orderStatus, TONE_CLASS, TONE_DOT, type Tone } from "./tones";
export { StickyFooter, StickyFooterSpacer } from "./StickyFooter";
export {
  FilterChip,
  Toolbar,
  type FilterOption,
  type ToolbarFilters,
  type ToolbarSort,
  type ViewMode,
} from "./Toolbar";
export { pushAdminUrl, useAdminPopState, useBackToClose } from "./useBackToClose";
export {
  MEDIA_DESK,
  MEDIA_TABLE,
  useIsDesk,
  useIsTableWidth,
  useMediaQuery,
} from "./useMediaQuery";
export { CREATE_EVENT, useCreateIntent } from "./useCreateIntent";
export { LinkList, type LinkListItem } from "./LinkList";
