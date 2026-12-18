/**
 * The order card and the delivery tracker say only what the server said.
 *
 * Both said «دورك الآن» with no queue numbers at all, and the card called
 * every order «مدفوع من المحفظة» — a cash-on-delivery order nobody had paid
 * for included. The chat around them is checked for the wiring that the
 * audit found missing.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { paymentSummary } from "./chatMessages";
import { DeliveryTracker } from "./DeliveryTracker";
import { DigitalOrderCard } from "./DigitalOrderCard";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("the delivery tracker", () => {
  const draw = (props: Partial<Parameters<typeof DeliveryTracker>[0]>) =>
    renderToStaticMarkup(
      <DeliveryTracker busy={false} onAttachProof={() => {}} locale="ar" {...props} />,
    );

  it("does not say «دورك الآن» before the queue has answered", () => {
    const html = draw({});
    expect(html).not.toContain("دورك الآن");
    expect(html).toContain("طلبك قيد التجهيز");
  });

  it("says it when the queue says so", () => {
    expect(draw({ position: 1 })).toContain("دورك الآن");
    expect(draw({ position: 4, aheadCount: 3 })).toContain("الدور 4");
  });

  it("says the team is away outside working hours instead of promising a turn", () => {
    const html = draw({ position: 1, offline: true, workingHoursText: "09:00 – 23:00" });
    expect(html).not.toContain("دورك الآن");
    expect(html).toContain("خارج ساعات العمل");
    expect(html).toContain("09:00 – 23:00");
  });
});

describe("the order card", () => {
  const draw = (props: Partial<Parameters<typeof DigitalOrderCard>[0]>) =>
    renderToStaticMarkup(<DigitalOrderCard code="BN-1" items={[]} total={1000} {...props} />);

  it("does not claim a turn without queue numbers", () => {
    const html = draw({});
    expect(html).not.toContain("دورك الآن");
  });

  it("shows cash on delivery as unpaid, not as paid from the wallet", () => {
    const html = draw({
      payment: paymentSummary({ paymentMethod: "cash_on_delivery", paymentStatus: "unpaid" }),
    });
    expect(html).toContain("الدفع عند الاستلام");
    expect(html).not.toContain("مدفوع من المحفظة");
  });

  it("says nothing about payment when nothing is known", () => {
    expect(draw({})).not.toContain("محفظة بنانا");
  });
});

describe("the chat around them", () => {
  const chat = source("src/components/ChatView.tsx");

  it("opens the invoice from its chip without also sending the words to support", () => {
    const send = chat.slice(chat.indexOf("const handleSend = async"), chat.indexOf("// Local / Guest AI chat"));
    const invoice = send.slice(send.indexOf('value === "تفاصيل الفاتورة"'));
    expect(invoice.indexOf("setSelectedInvoiceOrder(currentOrder);")).toBeGreaterThan(-1);
    expect(invoice.indexOf("return;")).toBeGreaterThan(invoice.indexOf("setSelectedInvoiceOrder"));
    expect(invoice.indexOf("return;")).toBeLessThan(invoice.indexOf("setInputText(\"\");\n    typingBeacon.stop();"));
  });

  it("never sends a failed member message to the guests' in-page assistant", () => {
    const send = chat.slice(chat.indexOf("const handleSend = async"), chat.indexOf("// Local / Guest AI chat"));
    expect(send).toContain("if (user) {\n      await sendMemberText(value);\n      return;\n    }");
  });

  it("shows the out-of-hours notice to a signed-in member too", () => {
    const fn = chat.slice(chat.indexOf("const executeActualHumanSupport"), chat.indexOf("const handleCancelHumanSupportRequest"));
    expect(fn).toContain("if (threadIdRef.current) setServerMessages((prev) => [...prev, notice]);");
    expect(fn).not.toContain("setIsPeerTyping");
  });

  it("shows the bot's hand-over at once, from the send's answer and from the live stream", () => {
    const send = chat.slice(chat.indexOf("const sendMemberText"), chat.indexOf("const personIsInThisThread"));
    expect(send).toContain("absorbThread(res);");
    expect(chat).toContain("onThreadUpdated: (thread) => patchThread(thread),");
  });

  it("stops the countdown when the chat is left", () => {
    /*
      The countdown is its own strip now, mounted only while it runs; leaving
      the chat unmounts it, and unmounting clears its timer (the behaviour
      itself is tested in -a-person-is-asked-after-ten-seconds).
    */
    expect(chat).toContain("{handoffPending && (");
    expect(source("src/components/chat/HandoffCountdown.tsx")).toContain(
      "return () => clearInterval(timer);",
    );
  });

  it("does not show a made-up «متصل الآن»", () => {
    expect(chat).not.toContain('tr("متصل الآن")');
  });

  it("uses the greeting name only after hydration, in every language", () => {
    expect(chat).not.toMatch(/\{user\?\.name \? \(/);
  });

  it("points «التالي» forward in both reading directions", () => {
    const card = source("src/components/chat/AccountCard.tsx");
    expect(card).toContain('<ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100"');
    expect(card).not.toContain("<ArrowLeft");
  });
});
