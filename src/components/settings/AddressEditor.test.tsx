// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AddressEditor } from "./AddressEditor";

const update = vi.fn();
const saved = {
  id: "home",
  label: "Home",
  city: "City",
  fullName: "Member",
  phone: "123",
  isDefault: true,
};
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { name: "Member", phone: "123", addresses: [saved] },
    updateProfile: { mutateAsync: update, isPending: false },
  }),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (s: string) => s }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
afterEach(() => {
  cleanup();
  update.mockReset();
});

it("adds a distinct address and can keep the previous default", async () => {
  const close = vi.fn();
  render(<AddressEditor mode="add" onClose={close} />);
  const city = screen.getByLabelText("المدينة / المحافظة") as HTMLInputElement;
  expect(city.value).toBe("");
  fireEvent.change(city, { target: { value: " New city " } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("حفظ العنوان"));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const address = update.mock.calls[0]![0].address;
  expect(address).toMatchObject({
    city: "New city",
    fullName: "Member",
    phone: "123",
    isDefault: false,
  });
  expect(address).not.toHaveProperty("id");
});

it("edits the right address and keeps the fields open when saving fails", async () => {
  const close = vi.fn();
  update.mockRejectedValueOnce(new Error("offline"));
  render(<AddressEditor mode="default" onClose={close} />);
  fireEvent.click(screen.getByText("حفظ العنوان"));
  await screen.findByRole("alert");
  expect(close).not.toHaveBeenCalled();
  expect(update.mock.calls[0]![0].address).toMatchObject(saved);
  expect(screen.getByDisplayValue("Home")).toBeTruthy();
});
