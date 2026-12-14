/*
  Not rendered anywhere: nothing imports or references `ProblemSolutionsView` — it was an
  inline view in AdminDashboard.tsx that no section switch case reached.
  Moved here unchanged so it can be reviewed and then deleted; do not import it.
*/
import { useState } from "react";
import { Edit, Trash2 } from "lucide-react";

export function ProblemSolutionsView({
  problemSolutions,
  setProblemSolutions,
}: {
  problemSolutions: any[];
  setProblemSolutions: any;
}) {
  const [editing, setEditing] = useState<any>(null);
  const [draft, setDraft] = useState({ title: "", description: "", steps: [""], category: "" });

  const handleAddStep = () => setDraft({ ...draft, steps: [...draft.steps, ""] });

  const handleSave = () => {
    if (editing) {
      setProblemSolutions(
        problemSolutions.map((ps: any) => (ps.id === editing.id ? { ...draft, id: ps.id } : ps)),
      );
    } else {
      setProblemSolutions([...problemSolutions, { ...draft, id: Date.now().toString() }]);
    }
    setEditing(null);
    setDraft({ title: "", description: "", steps: [""], category: "" });
  };

  return (
    <div className="animate-in fade-in duration-300">
      <h1 className="text-[22px] font-bold text-[var(--admin-ink)] mb-6">حلول المشاكل التقنية</h1>

      <div className="bg-card border border-border rounded-lg p-6 mb-8 shadow-sm">
        <h2 className="text-lg font-bold mb-4">{editing ? "تعديل حل" : "إضافة حل جديد لمشكلة"}</h2>
        <div className="space-y-4">
          <input
            className="w-full border border-border rounded-lg px-4 py-2 outline-none"
            placeholder="عنوان المشكلة"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
          <textarea
            className="w-full border border-border rounded-lg px-4 py-2 outline-none min-h-[100px]"
            placeholder="وصف مختصر للمشكلة"
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
          <div className="space-y-2">
            <label className="text-sm font-bold">خطوات الحل:</label>
            {draft.steps.map((step, idx) => (
              <input
                key={idx}
                className="w-full border border-border rounded-lg px-4 py-2 outline-none"
                placeholder={`خطوة ${idx + 1}`}
                value={step}
                onChange={(e) => {
                  const s = [...draft.steps];
                  s[idx] = e.target.value;
                  setDraft({ ...draft, steps: s });
                }}
              />
            ))}
            <button onClick={handleAddStep} className="text-sm text-blue-600 font-bold">
              + إضافة خطوة
            </button>
          </div>
          <button
            onClick={handleSave}
            className="bg-black text-white px-6 py-2 rounded-lg font-bold"
          >
            حفظ الحل
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {problemSolutions.map((ps: any) => (
          <div
            key={ps.id}
            className="bg-card border border-border rounded-lg p-4 flex justify-between items-center"
          >
            <div>
              <h3 className="font-bold">{ps.title}</h3>
              <p className="text-sm text-muted-foreground">{ps.description}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setEditing(ps);
                  setDraft(ps);
                }}
                className="p-2 hover:bg-muted rounded-md"
              >
                <Edit className="w-4 h-4" />
              </button>
              <button
                onClick={() =>
                  setProblemSolutions(problemSolutions.filter((x: any) => x.id !== ps.id))
                }
                className="p-2 hover:bg-muted rounded-md text-red-500"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
