import { useEffect, useMemo } from "react";
import { Gamepad2, Plus, Smartphone, Trash2, Tv } from "lucide-react";

import {
  Button,
  Field,
  IconButton,
  Panel,
  SelectInput,
  StatusBadge,
  Switch,
  TextArea,
  TextInput,
} from "@/components/admin/kit";
import {
  normalizeGameDevicePerformance,
  resolveGamePlatformKey,
  type DevicePerformance,
  type DeviceModePerformance,
} from "@/lib/devicePerformance";

type Record_ = Record<string, any>;

function TextField({
  label,
  value,
  onChange,
  required,
  type = "text",
  placeholder,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: string;
  placeholder?: string;
}) {
  return (
    <Field label={label} required={required} className="min-w-0">
      <TextInput
        type={type}
        dir="ltr"
        value={value || ""}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </Field>
  );
}

function BooleanSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: boolean;
  onChange: (value: boolean | undefined) => void;
}) {
  return (
    <Field label={label} className="min-w-0">
      <SelectInput
        value={value === undefined ? "" : value ? "true" : "false"}
        onChange={(event) =>
          onChange(event.target.value === "" ? undefined : event.target.value === "true")
        }
      >
        <option value="">غير معلن</option>
        <option value="true">مدعوم</option>
        <option value="false">غير مدعوم</option>
      </SelectInput>
    </Field>
  );
}

function PlayModeEditor({
  title,
  icon: Icon,
  mode,
  required,
  onChange,
}: {
  title: string;
  icon: typeof Tv;
  mode?: DeviceModePerformance;
  required: boolean;
  onChange: (mode: DeviceModePerformance) => void;
}) {
  const current = mode || { supported: true };
  const set = (key: keyof DeviceModePerformance, value: unknown) =>
    onChange({ ...current, [key]: value });
  const supported = current.supported !== false;

  return (
    <div className="min-w-0 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-[14.5px] font-extrabold text-foreground">
          <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> {title}
        </h4>
        <span className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
          مدعوم
          <Switch
            checked={supported}
            onChange={(next) => set("supported", next)}
            label={`${title}: مدعوم`}
          />
        </span>
      </div>
      {supported ? (
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <TextField
            label="الدقة"
            required={required}
            value={current.resolution}
            onChange={(next) => set("resolution", next)}
            placeholder="1920x1080"
          />
          <TextField
            label="FPS"
            required={required}
            value={current.fps}
            onChange={(next) => set("fps", next)}
            placeholder="60, 30–60"
          />
          <TextField
            label="دقة الرسم"
            value={current.renderingResolution}
            onChange={(next) => set("renderingResolution", next)}
          />
          <TextField
            label="دقة الإخراج"
            value={current.outputResolution}
            onChange={(next) => set("outputResolution", next)}
          />
          <TextField
            label="أقل FPS"
            value={current.fpsMin}
            onChange={(next) => set("fpsMin", next)}
          />
          <TextField
            label="أعلى FPS"
            value={current.fpsMax}
            onChange={(next) => set("fpsMax", next)}
          />
          <TextField
            label="معدل التحديث"
            value={current.refreshRate}
            onChange={(next) => set("refreshRate", next)}
          />
          <BooleanSelect label="HDR" value={current.hdr} onChange={(next) => set("hdr", next)} />
          <BooleanSelect label="VRR" value={current.vrr} onChange={(next) => set("vrr", next)} />
          <Field label="ملاحظات" className="col-span-2 min-w-0 lg:col-span-3">
            <TextArea
              rows={2}
              dir="auto"
              value={current.notes || ""}
              onChange={(event) => set("notes", event.target.value)}
            />
          </Field>
        </div>
      ) : (
        <p className="mt-2 text-[13px] text-muted-foreground">
          غير مدعوم: لا تُطلب الدقة ولا FPS لهذا الوضع.
        </p>
      )}
    </div>
  );
}

export function GamePerformanceEditor({
  value,
  platform,
  requiresSwitch2,
  hardwareProducts,
  onChange,
}: {
  value: unknown;
  platform?: string;
  /** Kept for call-site compatibility; the platform decides everything now. */
  requiresSwitch2?: boolean;
  hardwareProducts: Record_[];
  onChange: (records: DevicePerformance[]) => void;
}) {
  /*
    One record, owned by the platform's device. The admin never picks, adds or
    deletes a device here: `platform` names it, the normalizer resolves its
    hardware identity, and any legacy multi-device data collapses into the one
    canonical record. Editing stays open for everything inside the record.
  */
  const platformKey = resolveGamePlatformKey(platform);
  const normalized = useMemo(
    () =>
      normalizeGameDevicePerformance(
        { platform: platformKey === "switch2" ? "switch2" : "switch1", devicePerformance: value },
        hardwareProducts,
      ),
    [value, platformKey, hardwareProducts],
  );
  const record = normalized[0]!;

  /*
    Self-healing storage: whenever the stored shape differs from the canonical
    single record — two legacy devices, a stale label after a platform change,
    or no record at all — write the normalized form back to the form state.
    Once written, the next render compares equal and the effect goes quiet.
  */
  const storedJson = JSON.stringify(Array.isArray(value) ? value : value ? [value] : []);
  const normalizedJson = JSON.stringify(normalized);
  useEffect(() => {
    if (storedJson !== normalizedJson) onChange(normalized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedJson, normalizedJson]);

  const update = (patch: Partial<DevicePerformance>) => onChange([{ ...record, ...patch }]);

  const isRequired = platformKey === "switch2" || requiresSwitch2 === true;
  const hardwareLinked = Boolean(record.hardwareId);
  const setMode = (modeIndex: number, key: string, next: string) =>
    update({
      modes: (record.modes || []).map((item, itemIndex) =>
        itemIndex === modeIndex ? { ...item, [key]: next } : item,
      ),
    });

  return (
    <>
      <Panel
        title="أداء اللعبة على الجهاز"
        description="أرقام اللعبة نفسها فقط، لا أقصى ما يقدر عليه الجهاز. الملخص في صفحة اللعبة يُكتب منها تلقائياً."
      >
        <div className="space-y-4">
          {/* The device: fixed by the platform, shown, never picked. */}
          <div className="flex items-center gap-3 rounded-lg bg-muted px-3 py-2.5">
            <Gamepad2 className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14.5px] font-bold text-foreground" dir="auto">
                {record.device}
              </p>
              <p className="truncate text-[12.5px] text-muted-foreground">
                {record.deviceModel ? `${record.deviceModel} · ` : ""}
                {hardwareLinked ? (
                  <>
                    مرتبط بمنتج <span dir="ltr">{record.hardwareId}</span>
                  </>
                ) : (
                  "غير مرتبط بمنتج جهاز بعد"
                )}
              </p>
            </div>
            <StatusBadge tone="neutral">من «الجهاز»</StatusBadge>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="حالة المعلومات">
              <SelectInput
                value={record.informationStatus || "available"}
                onChange={(event) =>
                  update({
                    informationStatus: event.target.value as DevicePerformance["informationStatus"],
                  })
                }
              >
                <option value="available">متوفرة</option>
                <option value="not_published">لم تُنشر رسمياً</option>
                <option value="not_tested">لم تُختبر</option>
              </SelectInput>
            </Field>
            <Field label="درجة التحقق">
              <SelectInput
                value={record.verificationStatus || ""}
                onChange={(event) =>
                  update({
                    verificationStatus: event.target.value as DevicePerformance["verificationStatus"],
                  })
                }
              >
                <option value="">اختر</option>
                <option value="official">رسمي</option>
                <option value="verified">موثّق</option>
                <option value="technical_analysis">تحليل تقني</option>
                <option value="unverified">غير موثّق</option>
              </SelectInput>
            </Field>
          </div>

          {record.informationStatus === "not_published" ||
          record.informationStatus === "not_tested" ? (
            <Field label="المصدر أو سبب عدم التوفر" required>
              <TextArea
                rows={2}
                dir="auto"
                value={record.unavailableReason || ""}
                onChange={(event) => update({ unavailableReason: event.target.value })}
              />
            </Field>
          ) : (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <PlayModeEditor
                title="محمول"
                icon={Smartphone}
                mode={record.handheld}
                required={isRequired}
                onChange={(handheld) => update({ handheld })}
              />
              <PlayModeEditor
                title="على التلفاز"
                icon={Tv}
                mode={record.tv}
                required={isRequired}
                onChange={(tv) => update({ tv })}
              />
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title="أوضاع الأداء"
        description="مثل «وضع الأداء» و«وضع الجودة» إن كانت اللعبة تعرضها."
      >
        <div className="space-y-3">
          {(record.modes || []).length === 0 ? (
            <p className="text-[13.5px] text-muted-foreground">لا أوضاع.</p>
          ) : null}
          {(record.modes || []).map((mode, modeIndex) => (
            <div key={modeIndex} className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-end gap-2">
                <Field label={`الوضع ${modeIndex + 1}`} className="min-w-0 flex-1">
                  <TextInput
                    dir="auto"
                    value={mode.name || ""}
                    onChange={(event) => setMode(modeIndex, "name", event.target.value)}
                  />
                </Field>
                <IconButton
                  icon={Trash2}
                  label={`حذف الوضع ${modeIndex + 1}`}
                  onClick={() =>
                    update({
                      modes: (record.modes || []).filter(
                        (_, itemIndex) => itemIndex !== modeIndex,
                      ),
                    })
                  }
                  className="text-[var(--adm-danger-ink)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <TextField
                  label="دقة المحمول"
                  value={mode.handheldResolution}
                  onChange={(next) => setMode(modeIndex, "handheldResolution", next)}
                />
                <TextField
                  label="FPS المحمول"
                  value={mode.handheldFps}
                  onChange={(next) => setMode(modeIndex, "handheldFps", next)}
                />
                <TextField
                  label="دقة التلفاز"
                  value={mode.tvResolution}
                  onChange={(next) => setMode(modeIndex, "tvResolution", next)}
                />
                <TextField
                  label="FPS التلفاز"
                  value={mode.tvFps}
                  onChange={(next) => setMode(modeIndex, "tvFps", next)}
                />
              </div>
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            icon={Plus}
            onClick={() => update({ modes: [...(record.modes || []), { name: "" }] })}
          >
            إضافة وضع
          </Button>
        </div>
      </Panel>

      <Panel title="تقنيات ومصدر">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <TextField
            label="Upscaling"
            value={record.upscaling}
            onChange={(next) => update({ upscaling: next })}
            placeholder="DLSS / FSR / Native"
          />
          <BooleanSelect
            label="Ray Tracing"
            value={record.rayTracing}
            onChange={(next) => update({ rayTracing: next })}
          />
          <TextField
            label="وضع Ray Tracing"
            value={record.rayTracingMode}
            onChange={(next) => update({ rayTracingMode: next })}
          />
          <TextField
            label="زمن التحميل"
            value={record.loadingTime}
            onChange={(next) => update({ loadingTime: next })}
          />
          <TextField
            label="اسم المصدر"
            required={record.informationStatus !== "available"}
            value={record.sourceName}
            onChange={(next) => update({ sourceName: next })}
          />
          <TextField
            label="رابط المصدر"
            type="url"
            value={record.sourceUrl}
            onChange={(next) => update({ sourceUrl: next })}
          />
          <TextField
            label="إصدار اللعبة"
            value={record.gameVersion}
            onChange={(next) => update({ gameVersion: next })}
          />
          <TextField
            label="التحديث (Patch)"
            value={record.patchVersion}
            onChange={(next) => update({ patchVersion: next })}
          />
          <TextField
            label="تاريخ الاختبار"
            type="date"
            value={record.testedDate}
            onChange={(next) => update({ testedDate: next })}
          />
          <TextField
            label="تاريخ التحقق"
            type="date"
            value={record.verifiedAt}
            onChange={(next) => update({ verifiedAt: next })}
          />
        </div>
      </Panel>
    </>
  );
}
