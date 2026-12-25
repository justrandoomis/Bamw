// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAdminActivity } from "@/hooks/useAdminActivity";
import { api } from "@/lib/api";
import { checkAdminAvailability, DEFAULT_AVAILABILITY_CONFIG } from "@/lib/admin-availability";
import { AdminAvailabilityBar } from "./AdminAvailabilityBar";

vi.mock("@/lib/api", () => ({
  api: {
    getAdminAvailability: vi.fn(),
    setAdminAvailability: vi.fn(),
    recordAdminActivity: vi.fn(),
  },
}));

function Dashboard() {
  useAdminActivity(true);
  return <AdminAvailabilityBar />;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("can turn on activity from the inbox and go back to manual offline", async () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const client = new QueryClient();
  let config = { ...DEFAULT_AVAILABILITY_CONFIG };
  let last: number | undefined;
  const read = () => ({ config, availability: checkAdminAvailability(config, last) });
  vi.mocked(api.getAdminAvailability).mockImplementation(async () => read());
  vi.mocked(api.setAdminAvailability).mockImplementation(async (patch) => {
    config = { ...config, ...patch };
    return { ...read(), success: true };
  });
  vi.mocked(api.recordAdminActivity).mockImplementation(async () => {
    last = Date.now();
    return { success: true };
  });
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  );
  const activity = screen.getByRole("button", { name: "حسب النشاط" });
  await waitFor(() => expect(activity.hasAttribute("disabled")).toBe(false));
  expect(api.recordAdminActivity).not.toHaveBeenCalled();
  fireEvent.click(activity);
  await waitFor(() => expect(api.recordAdminActivity).toHaveBeenCalledTimes(1));
  await screen.findByText("متاح للرد الآن");
  expect(activity.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "غير متاح" }));
  await screen.findByText("غير متاح للرد");
  expect(config.mode).toBe("unavailable");
  expect(config.workDays).toEqual(DEFAULT_AVAILABILITY_CONFIG.workDays);
  client.clear();
});
