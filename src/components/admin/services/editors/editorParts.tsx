import { FileUp, Plus, Trash2 } from "lucide-react";

import { Button } from "../../kit";

/**
 * The footer of a sheet that edits one item of a content list in place.
 *
 * The edit already lives in the screen's copy (the page's SaveBar sends it),
 * so the sheet has nothing to save: «تم» closes it, and deleting asks first.
 */
export function ItemSheetFooter({
  onDone,
  onDelete,
  deleteLabel = "حذف",
}: {
  onDone: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
}) {
  return (
    <>
      {onDelete ? (
        <Button variant="dangerQuiet" icon={Trash2} onClick={onDelete}>
          {deleteLabel}
        </Button>
      ) : null}
      <Button variant="secondary" block onClick={onDone}>
        تم
      </Button>
    </>
  );
}

/**
 * «جديد» and «استيراد» above a content list.
 *
 * On a phone they get their own row (the search field keeps the toolbar's
 * width); from `md` up they sit at the end of the toolbar instead — render
 * this twice: `<ListActions phone … />` above the Toolbar and
 * `<ListActions … />` in its `actions`.
 */
export function ListActions({
  addLabel,
  onAdd,
  onImport,
  phone = false,
}: {
  addLabel: string;
  onAdd: () => void;
  onImport?: () => void;
  phone?: boolean;
}) {
  return (
    <div className={phone ? "flex gap-2 md:hidden" : "hidden gap-2 md:flex"}>
      <Button variant="secondary" icon={Plus} onClick={onAdd} block={phone}>
        {addLabel}
      </Button>
      {onImport ? (
        <Button variant="ghost" icon={FileUp} onClick={onImport}>
          استيراد
        </Button>
      ) : null}
    </div>
  );
}
