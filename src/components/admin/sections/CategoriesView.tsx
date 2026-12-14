import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

export function CategoriesView({
  categories,
  setCategories,
}: {
  categories: any[];
  setCategories: any;
}) {
  const [newCat, setNewCat] = useState("");

  const handleAdd = () => {
    if (!newCat.trim()) return;
    setCategories([...categories, { id: Date.now().toString(), title: newCat.trim() }]);
    setNewCat("");
  };

  const handleDelete = (id: string) => {
    setCategories(categories.filter((c: any) => c.id !== id));
  };

  return (
    <div className="animate-in fade-in duration-300">
      <h1 className="text-[22px] font-bold text-[var(--admin-ink)] mb-6">الأقسام</h1>
      <div className="bg-card border border-border rounded-lg p-6 mb-8 shadow-sm flex flex-col sm:flex-row gap-4 items-end sm:items-center">
        <div className="flex-1 w-full">
          <label className="block text-[13px] text-muted-foreground mb-1">اسم القسم الجديد</label>
          <input
            type="text"
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="مثال: Nintendo Switch Games"
            className="w-full border border-border focus:border-black rounded-lg px-4 py-2 outline-none text-sm"
          />
        </div>
        <button
          onClick={handleAdd}
          className="w-full sm:w-auto bg-black text-white px-6 py-2 rounded-lg font-medium flex items-center justify-center gap-2 hover:bg-foreground transition-colors"
        >
          <Plus className="w-5 h-5" /> إضافة قسم
        </button>
      </div>
      <div className="border border-border rounded-lg bg-card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-muted text-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">القسم</th>
                <th className="px-4 py-3 w-24">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-[14px]">
              {categories.map((c: any) => (
                <tr key={c.id} className="hover:bg-muted transition-colors">
                  <td className="px-4 py-3 text-[var(--admin-ink)] font-medium" dir="ltr">
                    {c.title}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => handleDelete(c.id)}
                      className="text-muted-foreground hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {categories.length === 0 && (
                <tr>
                  <td colSpan={2} className="px-4 py-8 text-center text-muted-foreground">
                    لا توجد أقسام
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
