/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatSearch, takeAfterSignIn } from "@/lib/signInReturn";
import { Route } from "./chat";

const navigate = vi.fn();
const session = vi.fn();
let search: Record<string, string> = {};

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: { validateSearch: typeof chatSearch }) => ({
    options,
    useSearch: () => ({ ...search, ...options.validateSearch(search) }),
  }),
  useNavigate: () => navigate,
  useRouter: () => ({}),
  useCanGoBack: () => false,
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock("@/components/ChatView", () => ({
  default: ({
    initialOrderId,
    initialThreadId,
  }: {
    initialOrderId?: string;
    initialThreadId?: string;
  }) => <div data-testid="conversation">{initialOrderId ?? initialThreadId ?? "guest"}</div>,
}));
vi.mock("@/components/admin/inbox/usePhoneFrame", () => ({
  useIsPhone: () => true,
  usePhoneFrame: () => undefined,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => session() }));
vi.mock("@/i18n", () => ({ tr: (text: string) => text }));

await Route.options.component?.preload?.();
const ChatPage = Route.options.component as () => React.JSX.Element;

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
  search = {};
});

describe("a conversation opened from a notification", () => {
  it.each([
    ["initialOrderId", "ord_42"],
    ["ticket", "th-12"],
  ])("asks the guest to sign in and remembers only %s once", (key, id) => {
    session.mockReturnValue({ user: null });
    search = { [key]: id, tgWebAppData: "private", next: "//example.invalid" };
    render(<ChatPage />);
    expect(screen.queryByTestId("conversation")).toBeNull();
    expect(screen.getByRole("link", { name: "العودة إلى المتجر" }).getAttribute("href")).toBe("/");
    expect(takeAfterSignIn()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "تسجيل الدخول والمتابعة" }));
    expect(navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
    const path = takeAfterSignIn();
    expect(path).toBe(`/chat?${key}=${id}`);
    expect(chatSearch(Object.fromEntries(new URLSearchParams(path!.split("?")[1])))).toEqual({
      [key]: id,
    });
    expect(takeAfterSignIn()).toBeNull();
  });

  it("waits for the session before mounting a member's conversation", () => {
    search = { ticket: "th_23" };
    session.mockReturnValue({ user: null, isFetching: true });
    const view = render(<ChatPage />);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("conversation")).toBeNull();
    session.mockReturnValue({ user: { id: "u_42" } });
    view.rerender(<ChatPage />);
    expect(screen.getByTestId("conversation").textContent).toBe("th_23");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("does not use an unvalidated query inherited from the router", () => {
    session.mockReturnValue({ user: null });
    search = { initialOrderId: "ord_1&tgWebAppData=private", ticket: "../other" };
    render(<ChatPage />);
    expect(screen.getByTestId("conversation").textContent).toBe("guest");
  });

  it("keeps regular guest chat open", () => {
    session.mockReturnValue({ user: null });
    render(<ChatPage />);
    expect(screen.getByTestId("conversation").textContent).toBe("guest");
  });

  it("allows only a bounded single order or ticket selection on return", () => {
    expect(chatSearch({ initialOrderId: "ord_1", ticket: "th_2" })).toEqual({
      initialOrderId: "ord_1",
    });
    expect(chatSearch({ initialOrderId: "ord_1&next=//other", ticket: "../private" })).toEqual({});
    expect(chatSearch({ ticket: "x".repeat(129) })).toEqual({});
  });
});
