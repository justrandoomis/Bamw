# Admin design — the kit and its rules

The admin is a **clean work tool**: flat, calm, dense, readable. It is used
mostly on a **phone**. It is _not_ the shop's soft clay look (DESIGN.md at the
repo root is the shop's system; this file is the admin's).

Every admin screen is built from `@/components/admin/kit`. If a screen needs
something the kit does not have, add it to the kit (typed, documented here)
rather than styling it inline in the page.

```ts
import {
  AdminPage,
  DataList,
  Toolbar,
  Sheet,
  Field,
  TextInput /* … */,
} from "@/components/admin/kit";
```

The reference page is `src/components/admin/AdminHome.tsx` — copy its shape.

---

## 1. The material (how flat works)

- `kit/admin.css` defines the scope `.admin-flat`. The shell puts it on its
  root and on `<html>` while the admin is mounted (so Radix portals are flat
  too) and removes it when the admin unmounts. The storefront never sees it.
- Inside the scope the shop's clay variables (`--clay-1/2/3`, `--clay-btn`,
  `--clay-pressed`, `--clay-well`, `--clay-rim`) are flat: no shadow on cards,
  a hairline `--border` edge, no well in fields, no squash on press. Only
  floating layers (sheets, menus, dialogs) get a faint shadow: `--adm-float`.
- The admin has its own **neutral surfaces**: only light or dark carries over
  from a member's theme pack (cream/banana → light; midnight/space/cyber/`.dark`
  → dark). `--background`, `--card`, `--muted`, `--border`, `--foreground` and
  the shop's screen tokens (`--page`, `--surface*`, `--line*`, `--ink*`) are
  all re-pointed, so old screens read calmly too.
- Use tokens, never raw colours: `bg-card`, `bg-background`, `bg-muted`,
  `border-border`, `text-foreground`, `text-muted-foreground`,
  `bg-[var(--adm-hover)]` (hover), `bg-[var(--adm-selected)]` (current/selected).
  Never `bg-white`, `text-black`, `bg-banana/…` in the admin.

## 2. Colour

| Use                             | Token                                                     |
| ------------------------------- | --------------------------------------------------------- |
| The ONE main action of a screen | `Button variant="primary"` (brand red, `--adm-accent`)    |
| Waiting/unread count badges     | `--adm-accent` (the shell's badges)                       |
| States                          | `StatusBadge tone=…` (see §6) — never hand-picked colours |
| Destructive confirm             | `Button variant="danger"` inside `ConfirmDialog`          |
| Everything else                 | neutral: `secondary` / `ghost` buttons, foreground text   |

Brand red appears **at most once per screen** (plus badges). Charts and
selected states use `foreground`, not red.

## 3. Spacing and size

- 4px grid. Page gutters: `px-4` phone, `px-8` desk (the shell does this).
- Between sections: `space-y-8`. Inside a section: `space-y-3`. Inside a panel:
  `p-4`. Between fields: `space-y-4` (FormSection does it).
- Radius: `rounded-lg` controls, `rounded-xl` panels/lists, `rounded-2xl`
  sheets/dialogs, `rounded-full` badges/chips. One radius per element.
- **Touch targets ≥ 44px on a phone.** Kit controls are `h-11` (44px) and
  shrink to 40/36px only from `lg`. Rows in lists are ≥ 52px.
- Widths: `AdminPage width="narrow"` (760px) for forms and one record,
  `default` (1200px), `wide` for big tables. Nothing may scroll sideways at
  360px — long rows truncate, wide tables drop columns (`hideBelow`).

## 4. Type

Cairo (the site font). The admin base is **15px phone / 14px desk**, line
height 1.6.

| Role               | Class                                       |
| ------------------ | ------------------------------------------- |
| Page title (h1)    | AdminPage does it: 20px / 24px, extrabold   |
| Section title (h2) | Section does it: 16px extrabold             |
| Panel title (h3)   | Panel does it: 15px bold                    |
| Body / row title   | 15px (14px desk), semibold for a row's name |
| Secondary / meta   | 13–13.5px `text-muted-foreground`           |
| Big number         | StatTile does it: 24–26px extrabold tabular |

Numbers: always `<Money>` / `<Count>` / `formatMoney` / `formatCount` —
Latin digits with commas, tabular, isolated from the Arabic around them
(`adm-num`). IQD is written `12,500 د.ع`. Codes, phones and IDs:
`dir="ltr"`.

## 5. Copy

Short, plain Iraqi-friendly Arabic. A label says what it is («أكواد الخصم»),
a button says what it does («حفظ», «حذف الكوبون»), never «نعم/موافق». Empty
states state the fact («لا طلبات بعد.») and, if useful, one next step. Errors
say what went wrong and what to do («تعذّر الحفظ. حاول مرة أخرى.»). No
exclamation marks, no emoji, no English unless it is a product/brand name.

## 6. Status tones

`StatusBadge tone=` — pick by **meaning**:

| Tone      | Meaning                              | Example                   |
| --------- | ------------------------------------ | ------------------------- |
| `neutral` | nothing to do: draft, hidden, closed | ملغي، مخفي                |
| `info`    | moving along on its own              | قيد التنفيذ، قيد التسليم  |
| `success` | done, live, paid                     | مكتمل، مفعّل              |
| `warning` | waits for someone                    | بانتظار التنفيذ، للمراجعة |
| `danger`  | failed, refused, a problem           | مرفوض، مشكلة تسليم        |
| `brand`   | the shop's own highlight (rare)      | مميز                      |

Order statuses already have a map: `orderStatus(order.status)` → `{label, tone}`.

## 7. Phone patterns

- **The shell owns the frame.** Top bar = the screen's name + search + «إضافة».
  Bottom bar = الرئيسية، الطلبات، المحادثات، المنتجات، المزيد. Do not add your
  own top bars or back-to-dashboard buttons.
- **One primary action** → `AdminPage primaryAction`. On a phone it becomes a
  full-width bar above the bottom navigation; on a desk it sits in the header.
- **Secondary actions** (export, import, bulk tools, screen settings) →
  `secondaryActions` (the ⋯ menu). Never a row of five buttons.
- **Filters** → `Toolbar`. On a phone it collapses to search + a «تصفية»
  button that opens a bottom sheet.
- **Editing a record** → `Sheet` (bottom sheet on a phone, side drawer on a
  desk). Use a full page (an `AdminPage` with `back`) only when the record has
  many sections/tabs or its own sub-lists (an order with chat and payments, a
  product editor).
- **Unsaved changes** on a settings page → `SaveBar`, not a save button at the
  end of a long form.
- **Anything destructive** → `ConfirmDialog` / `useConfirm`.
- Bottom bars share one slot above the navigation. Priority: bulk-selection
  bar (z-50) > SaveBar (z-45) > primary action (z-40). Show one at a time.
- Lists use `DataList`: a real table from `md` up, cards on a phone.

### Back (Android gesture, phone back button)

Back never leaves the admin while there is somewhere to go back to inside it:

- Moving to another screen pushes a history entry (`openSection` →
  `pushAdminUrl`); back returns to the previous screen (`useAdminPopState`).
  Changes within one screen replace the address.
- Every layer pushes an entry while open, and back closes the top layer first:
  `Sheet`, `ConfirmDialog`, «المزيد». Any other overlay calls
  `useBackToClose(open, close)` itself.
- **Inbox contract** (for `inbox/**`, owned by the chat work): while a
  conversation is open full-screen on a phone, call

  ```ts
  import { useBackToClose } from "@/components/admin/kit";
  useBackToClose(isPhone && selectedThreadId !== null, () => setSelectedThreadId(null));
  ```

  and set `data-admin-chat-open="1"` on `<html>`; the shell then hides its
  top bar and bottom bar below `lg` (`.adm-phone-chrome`) and sets
  `--adm-dock-h` to 0.

### Keys

The shell binds only Ctrl/⌘ K (command palette). Single letters, «/», «?»
and the like belong to screens (the inbox uses J/K/N/R/«/»/?); a screen binds
them only when no field is focused and no dialog is open.

## 8. The `new=1` intent

The top bar's «إضافة» menu opens a screen with `new=1` in the address. A
screen with a «new» form opens it:

```ts
useCreateIntent(() => setEditing(EMPTY_COUPON), ["coupons"]);
```

Screens wired today: none (stage 0). The menu lists: منتج (`listings_all`),
كود خصم (`coupons`), تخفيض مناسبة (`deals`), بنر (`banners`), إشعار
(`notifications`), مسابقة (`contests`), استيراد ألعاب (`/admin/import`).

---

## 9. Primitives — API and a usage example each

### AdminPage

```tsx
<AdminPage
  title="أكواد الخصم"
  count={coupons.length}
  subtitle="أكواد يكتبها الزبون عند الدفع."
  primaryAction={{ label: "كود جديد", icon: Plus, onClick: () => setEditing(EMPTY) }}
  secondaryActions={[{ label: "تصدير", icon: Download, onSelect: exportCsv }]}
  toolbar={<Toolbar … />}
>
  <DataList … />
</AdminPage>
```

Props: `title`, `subtitle?`, `count?`, `back?: {label?, onClick}`,
`primaryAction?: {label, icon?, onClick, disabled?, loading?}`,
`secondaryActions?: MenuAction[]`, `actions?` (extra header nodes),
`toolbar?`, `width?: "narrow" | "default" | "wide"`.
On a phone the h1 is screen-reader only (the top bar already shows the
screen's name) unless `back` is set.

### Section / Panel

```tsx
<Section title="المبيعات" description="آخر 30 يوماً" actions={<Button variant="ghost" size="sm">الكل</Button>}>
  <Panel title="آخر الطلبات" flush footer={…}>…</Panel>
</Section>
```

`Section` = a heading for a group (no box). `Panel` = the one surface (card
with a hairline); `flush` removes the body padding for lists.

### Toolbar

```tsx
<Toolbar
  search={{ value: q, onChange: setQ, placeholder: "ابحث بالاسم أو الكود" }}
  filters={{ label: "الحالة", value: status, onChange: setStatus, single: true,
             options: [{ id: "active", label: "فعّال", count: 12 }, …] }}
  sort={{ value: sort, onChange: setSort, options: [{ id: "new", label: "الأحدث" }] }}
  view={{ value: view, onChange: setView }}
  extra={<SelectInput …/>}
  summary={`${total} نتيجة`}
/>
```

Counts on chips come from the server, over everything — not from the page in
memory.

### DataList

```tsx
<DataList<Coupon>
  label="أكواد الخصم"
  rows={rows}
  rowKey={(c) => c.id}
  onRowClick={(c) => setEditing(c)}
  activeKey={editing?.id}
  loading={isLoading}
  columns={[
    { key: "code", header: "الكود", cell: (c) => <b dir="ltr">{c.code}</b> },
    {
      key: "uses",
      header: "الاستخدام",
      numeric: true,
      sortKey: "uses",
      cell: (c) => <Count value={c.uses} />,
    },
    { key: "ends", header: "ينتهي", hideBelow: "lg", cell: (c) => formatDate(c.endsAt) },
  ]}
  card={(c) => ({
    title: <span dir="ltr">{c.code}</span>,
    meta: `${c.uses} استخدام`,
    badge: <StatusBadge tone="success">فعّال</StatusBadge>,
  })}
  sort={{ key: sortKey, direction }}
  onSortChange={toggleSort}
  selection={{
    selected,
    onChange: setSelected,
    actions: (ids) => (
      <Button size="sm" onClick={() => disable(ids)}>
        إيقاف
      </Button>
    ),
  }}
  loadMore={{ hasMore, loading: fetchingMore, onLoadMore }} // or pagination={{ page, pageCount, onPageChange }}
  empty={<EmptyState title="لا أكواد بعد" action={<Button variant="primary">كود جديد</Button>} />}
/>
```

The page owns data, order and selection; DataList only draws. Table from
`md` up (sticky header, sortable headers, keyboard: Tab to a row, Enter
opens), cards below. First load → skeleton rows; refresh with rows on screen
→ a thin progress line (rows stay).

### StatTile / StatRow

```tsx
<StatRow columns={4}>
  <StatTile label="صافي المبيعات" value={<Money value={net} />} hint="دون التوصيل" />
  <StatTile
    label="طلبات تنتظر"
    value={<Count value={n} />}
    tone={n ? "warning" : undefined}
    onClick={() => go("orders")}
  />
  <StatTile
    label="الزيارات"
    value={<Count value={v} compact />}
    trend={{ label: "+12%", direction: "up" }}
  />
</StatRow>
```

Two across on a phone (an odd last tile spans the row), up to four on a desk.

### StatusBadge

```tsx
<StatusBadge tone="warning">بانتظار التنفيذ</StatusBadge>
<StatusBadge tone="success" dot>مفعّل</StatusBadge>
```

### EmptyState / Skeleton

```tsx
<EmptyState icon={Tag} title="لا أكواد بعد" description="أنشئ كوداً لحملة." action={<Button>كود جديد</Button>} compact />
<Skeleton className="h-4 w-32" />  <SkeletonText lines={3} />  <LoadingLabel />
```

### Sheet

```tsx
<Sheet
  open={!!editing}
  onOpenChange={(open) => !open && setEditing(null)}
  title={editing?.id ? "تعديل الكود" : "كود جديد"}
  description="يظهر للزبون عند الدفع."
  size="md" // md 440px · lg 600px · xl 820px (desk width)
  dismissible={!saving}
  footer={
    <>
      <Button variant="ghost" onClick={close}>
        إلغاء
      </Button>
      <Button variant="primary" block loading={saving} onClick={save}>
        حفظ
      </Button>
    </>
  }
>
  <FormSection title="الأساسيات">…</FormSection>
</Sheet>
```

Bottom sheet on a phone, drawer from the end side (left) on a desk. Focus
trapped, Esc / X / dim area / phone «back» close it.

### FormSection / Field / inputs

```tsx
<FormSection title="السعر" description="بالدينار، قبل الخصم.">
  <Field label="السعر" required error={errors.price} hint="يظهر مشطوباً عند التخفيض.">
    <TextInput dir="ltr" inputMode="numeric" end="د.ع" value={price} onChange={…} />
  </Field>
  <Field label="القسم"><SelectInput value={cat} onChange={…}>{options}</SelectInput></Field>
  <Field label="الوصف"><TextArea rows={4} … /></Field>
  <Field label="ظاهر في المتجر" inline hint="يُخفى عند الإيقاف."><Switch checked={on} onChange={setOn} /></Field>
</FormSection>
```

A `Field` wires its label, hint and error to the control inside (id,
`aria-describedby`, `aria-invalid`, required). For a custom control call
`useFieldControl()` and spread it. Selects are native (the phone's picker).
`Checkbox` has a 44px hit area.

### Segmented / Tabs

```tsx
<Segmented<Period> label="المدة" value={period} onChange={setPeriod} block
  options={[{ value: "day", label: "اليوم" }, { value: "week", label: "7 أيام" }]} />

<Tabs label="أقسام الطلب" idPrefix="order" value={tab} onChange={setTab}
  tabs={[{ value: "details", label: "التفاصيل" }, { value: "log", label: "السجل", count: 4 }]} />
<div role="tabpanel" id={tabPanelId("order", tab)}>…</div>
```

Segmented switches a view in place (2–5 options). Tabs split one record or
screen into parts. Both: arrow keys move (ArrowLeft = next in Arabic).

### ConfirmDialog / useConfirm

```tsx
const { confirm, dialog } = useConfirm();
…
if (await confirm({ title: "حذف الكود؟", description: "لن يعمل بعد الآن. لا يمكن التراجع.", confirmLabel: "حذف" })) remove(id);
…
{dialog}
```

Or controlled: `<ConfirmDialog open onOpenChange onConfirm={async () => …} title … />`
— with an async `onConfirm` the dialog waits and stays open if it throws.
Focus starts on «تراجع».

### SaveBar

```tsx
<SaveBar dirty={isDirty} saving={saving} error={saveError} onSave={save} onDiscard={reset} />
```

### KeyValue

```tsx
<KeyValue
  columns={2}
  items={[
    { label: "رقم الطلب", value: order.code, ltr: true, copy: order.code },
    { label: "المبلغ", value: <Money value={order.total} /> },
    { label: "الزبون", value: order.userName, hint: order.phone },
  ]}
/>
```

### LinkList

```tsx
<Panel flush>
  <LinkList items={[
    { icon: Tag, label: "بلا سعر", value: formatCount(n), warn: n > 0, onClick: () => go("listings_all") },
    { icon: Gift, label: "عرض 3+1", badge: <StatusBadge tone="success" dot>مفعّل</StatusBadge>, onClick: … },
  ]} />
</Panel>
```

### Buttons and menus

```tsx
<Button variant="primary" icon={Plus} loading={saving}>حفظ</Button>   // primary | secondary | ghost | danger | dangerQuiet; size md | sm; block
<IconButton icon={Pencil} label="تعديل" />                              // label is required (screen readers)
<OverflowMenu actions={[{ label: "حذف", icon: Trash2, danger: true, separated: true, onSelect: … }]} />
```

### Money / Count / formatters

```tsx
<Money value={125000} />            // 125,000 د.ع
<Money value={2_400_000} compact /> // 2.4 مليون د.ع
<Money value={4.5} currency="USD" /> // $4.5
<Count value={1204} />              // 1,204
formatRelative(order.createdAt)     // قبل 5 د · أمس · 12 كانون الأول
formatDate(at, { long: true })
```

### Sticky bars and layers

`StickyFooter` / `StickyFooterSpacer` put a bar above the phone's navigation
and beside the desk's sidebar (they read `--adm-dock-h` and `--adm-side-w`,
which the shell sets). `useBackToClose(open, close)` makes the phone's back
button close any custom overlay (Sheet, ConfirmDialog and «المزيد» already do).
`useMediaQuery`, `useIsTableWidth()` (md+), `useIsDesk()` (lg+) — prefer CSS
breakpoints; use these only when the DOM must differ.

## 10. Accessibility checklist

- Every icon-only button has a `label`. Every list/table has a `label`.
- Do not remove focus outlines; the global `:focus-visible` ring uses `--ring`.
- Status is never colour alone: the badge has words.
- Keep headings in order: the page h1 (AdminPage) → h2 (Section) → h3 (Panel/FormSection).
- Respect `prefers-reduced-motion` (the kit does): no motion is required to understand a screen.
