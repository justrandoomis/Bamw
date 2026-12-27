/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadFileWithProgress } from "@/lib/api";
import { QrField } from "./PaymentQrField";

const previous = "/api/files/wallets/f_1234567890abcdef.png";
const uploaded = "/api/files/assets/usr_admin/new.png";
const decode = vi.fn<() => Promise<void>>();
const checked: string[] = [];

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api", () => ({
  uploadFileWithProgress: vi.fn(async () => ({ url: uploaded })),
}));
vi.mock("@/lib/imageForUpload", () => ({
  prepareServableImage: async (file: File) => ({ servable: true, file }),
}));

function setup() {
  const changed = vi.fn();
  const uploading = vi.fn();
  function Settings() {
    const [value, setValue] = useState(previous);
    return (
      <QrField
        label="الرافدين"
        value={value}
        onChange={(url) => {
          changed(url);
          setValue(url);
        }}
        onUploading={uploading}
        uploadedMessage="تم الرفع"
      />
    );
  }
  const { container } = render(<Settings />);
  const input = container.querySelector("input")!;
  const file = new File(["qr"], "code.png", { type: "image/png" });
  const select = () => fireEvent.change(input, { target: { files: [file] } });
  const preview = () => screen.getByRole("img").getAttribute("src");
  return { container, input, file, changed, uploading, select, preview };
}

beforeEach(() => {
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      decode() {
        checked.push(this.src);
        return decode();
      }
    },
  );
});

afterEach(() => {
  cleanup();
  checked.length = 0;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the payment QR file picker", () => {
  it("has no URL input and waits for the actual uploaded image to decode before replacement", async () => {
    let finish!: () => void;
    decode.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const { container, input, file, changed, uploading, select, preview } = setup();
    expect(container.querySelectorAll("input")).toHaveLength(1);
    expect(input.type).toBe("file");
    expect(input.accept).toBe("image/*");
    const open = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "استبدال الصورة" }));
    expect(open).toHaveBeenCalledOnce();
    select();
    await waitFor(() => expect(checked).toEqual([uploaded]));
    expect(uploadFileWithProgress).toHaveBeenCalledWith(file, "assets", undefined, {
      imageType: "payment-qr",
    });
    expect(input.disabled).toBe(true);
    expect(uploading).toHaveBeenCalledWith(true);
    expect(changed).not.toHaveBeenCalled();
    expect(preview()).toBe(previous);
    await act(async () => finish());
    expect(changed).toHaveBeenCalledWith(uploaded);
    expect(preview()).toBe(uploaded);
    expect(uploading).toHaveBeenLastCalledWith(false);
    expect(input.disabled).toBe(false);
  });

  it("keeps the old image on decode failure and allows a retry with the same file", async () => {
    decode.mockRejectedValueOnce(new Error("unreadable")).mockResolvedValueOnce(undefined);
    const { select, changed, uploading, preview, input } = setup();
    select();
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(checked).toEqual([uploaded]);
    expect(changed).not.toHaveBeenCalled();
    expect(preview()).toBe(previous);
    expect(uploading).toHaveBeenLastCalledWith(false);
    expect(input.disabled).toBe(false);
    select();
    await waitFor(() => expect(preview()).toBe(uploaded));
    expect(changed).toHaveBeenCalledOnce();
  });

  it("reports a broken saved preview and permits replacing it", async () => {
    decode.mockResolvedValueOnce(undefined);
    const { select, preview } = setup();
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByRole("alert").textContent).toContain("الصورة غير متاحة");
    select();
    await waitFor(() => expect(preview()).toBe(uploaded));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
