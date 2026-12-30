/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RatingCard } from "../chat/RatingCard";
import OrderReviewSheet from "./OrderReviewSheet";
import ProductReviews from "../ProductReviews";

const { request, upload } = vi.hoisted(() => ({
  request: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ api: { fetch: request }, uploadFileWithProgress: upload }));
vi.mock("@/lib/imageForUpload", () => ({
  prepareServableImage: async (file: File) => ({ file, servable: true }),
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/i18n", () => ({
  currentLang: () => "ar",
  tr: (key: string) => key,
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/utils/audio", () => ({ playSound: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
  }: {
    to: string;
    search: { initialOrderId: string };
    children: string;
  }) => <a href={to + "?initialOrderId=" + search.initialOrderId}>{children}</a>,
}));

const sheet = {
  orderCode: "ORD-92",
  products: [
    { productId: "a", title: "Alpha" },
    { productId: "b", title: "Bravo" },
  ],
  limits: { commentMin: 10, commentMax: 100 },
  instagramPostUrl: "https://www.instagram.com/p/abc/",
  submission: null,
};
const draft = {
  orderId: "order-92",
  rating: 3,
  comment: "A complete review",
  mediaUrl: "/uploads/reviews/delivery.jpg",
  instagramProofUrl: "/uploads/reviews/comment.jpg",
  instagramUsername: "my.name_59",
};
const reward = { code: "REV-12345678", amountIqd: 1000, expiresAt: "2099-01-01T13:00:00Z" };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("order review in customer chat", () => {
  it("submits one review covering all products with delivery media, Instagram proof and a normalized username", async () => {
    request.mockResolvedValueOnce(sheet).mockResolvedValueOnce({ ok: true });
    upload
      .mockResolvedValueOnce({ url: draft.mediaUrl })
      .mockResolvedValueOnce({ url: draft.instagramProofUrl });
    const onSubmitted = vi.fn();
    render(
      <OrderReviewSheet
        orderId={draft.orderId}
        isOpen
        onClose={vi.fn()}
        onSubmitted={onSubmitted}
      />,
    );
    await screen.findByText("Alpha");
    expect(screen.getByText("Bravo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "3 من 5" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: draft.comment } });
    const next = screen.getByRole("button", { name: "التالي" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    const attach = () =>
      fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [new File(["image"], "pic.jpg", { type: "image/jpeg" })] },
      });
    attach();
    await waitFor(() => expect(next.disabled).toBe(false));
    fireEvent.click(next);
    expect((await screen.findByRole("link")).getAttribute("href")).toBe(sheet.instagramPostUrl);
    attach();
    await screen.findByText("تم الإرفاق");
    const submit = screen.getByRole("button", { name: "إرسال للموافقة" }) as HTMLButtonElement;
    const username = screen.getByRole("textbox");
    expect(submit.disabled).toBe(true);
    fireEvent.change(username, { target: { value: "invalid name" } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(username, { target: { value: " @" + draft.instagramUsername + " " } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await screen.findByText("بانتظار موافقة الإدارة");
    expect(onSubmitted).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(2);
    expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual(draft);
    expect(screen.queryByText(reward.code)).toBeNull();
  });

  it("opens a declined review from the chat with its previous values ready for correction", async () => {
    const event = { ...draft, status: "rejected", rejectionReason: "Update your comment" };
    request
      .mockResolvedValueOnce({ ...sheet, submission: event })
      .mockResolvedValueOnce({ ok: true });
    render(<RatingCard orderId={draft.orderId} event={event} />);
    expect(screen.getByText(event.rejectionReason)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "تعديل التقييم" }));
    const comment = await screen.findByDisplayValue(draft.comment);
    fireEvent.change(comment, { target: { value: "A corrected review" } });
    fireEvent.click(screen.getByRole("button", { name: "التالي" }));
    expect(await screen.findByDisplayValue(draft.instagramUsername)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "إعادة إرسال التقييم" }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual({
      ...draft,
      comment: "A corrected review",
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it("shows the approved code only for eligible orders and offers no retry on older decisions", () => {
    const { rerender } = render(<RatingCard orderId="1" event={{ status: "approved", reward }} />);
    expect(screen.getByText(reward.code)).toBeTruthy();
    expect(screen.getByRole("button", { name: "نسخ كود الخصم" })).toBeTruthy();
    rerender(<RatingCard orderId="2" event={{ status: "approved", weeklyLimitReached: true }} />);
    expect(screen.getByText(/استلمت كود الخصم هذا الأسبوع/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(reward.code)).toBeNull();
    rerender(
      <RatingCard
        orderId="1"
        event={{ status: "approved", reward: { ...reward, expiresAt: "2001-01-01" } }}
      />,
    );
    expect(screen.getByText("انتهت الصلاحية")).toBeTruthy();
    expect(screen.queryByText(reward.code)).toBeNull();
    rerender(<RatingCard orderId="1" previousReview event={{ status: "rejected" }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("directs a rejected order review back to its chat instead of editing one product", async () => {
    const myReview = {
      rating: 4,
      comment: "Thank you",
      status: "rejected",
      order_id: draft.orderId,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ myReview }) })),
    );
    render(<ProductReviews productId="a" />);
    const chat = await screen.findByRole("link", { name: "محادثة الطلب" });
    expect(chat.getAttribute("href")).toBe("/chat?initialOrderId=" + draft.orderId);
    expect(screen.getByText("تقييمك يحتاج إلى تعديل")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "تعديل التقييم" })).toBeNull();
  });

  it("keeps ordinary product ratings editable", async () => {
    const myReview = { rating: 4, comment: "Thank you", status: "approved", order_id: null };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ myReview }) })),
    );
    render(<ProductReviews productId="a" />);
    fireEvent.click(await screen.findByRole("button", { name: "تعديل التقييم" }));
    expect(await screen.findByDisplayValue(myReview.comment)).toBeTruthy();
  });

  it("restores an approval and the gift after reopening an old invitation", async () => {
    request.mockResolvedValueOnce({ ...sheet, submission: { status: "approved", reward } });
    render(<RatingCard orderId={draft.orderId} items={sheet.products} />);
    expect(screen.getByText("Bravo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "قيّم تسليم طلبك" }));
    expect(await screen.findByText(reward.code)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
