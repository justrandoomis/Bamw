/**
 * The one name a member sees on every reply from the shop.
 *
 * Staff replies are stored with the real staff name (`senderName`: the
 * admin's account name, or their Telegram first name), so the inbox still
 * shows who answered. A member is never shown that name: every member copy
 * of a staff message goes through `redactSenderForMember`, which puts the
 * team's name in its place — whichever writer stored it (the inbox, the
 * delivery tools, Telegram, a reminder). The assistant keeps «الدعم الآلي».
 */
export const STAFF_TEAM_NAME = "فريق بنانا ستور";

/**
 * A row that names who wrote or is doing something — a message, a search
 * hit, a typing indicator — as a member may see it: a staff author becomes
 * the team. Returns the same object when nothing changes.
 */
export function redactSenderForMember<
  T extends { senderRole?: string | undefined; senderName?: string | undefined },
>(row: T): T {
  if (row?.senderRole !== "admin" || row.senderName === STAFF_TEAM_NAME) return row;
  return { ...row, senderName: STAFF_TEAM_NAME };
}

/** The typing indicator's row: `userName` is the name it shows. */
export function redactTyperForMember<
  T extends { senderRole?: string | undefined; userName?: string | undefined },
>(typer: T): T {
  if (typer?.senderRole !== "admin" || typer.userName === STAFF_TEAM_NAME) return typer;
  return { ...typer, userName: STAFF_TEAM_NAME };
}

/**
 * A chat message as a member may receive it: no assistant reasoning or
 * memory (`body.support`), and a staff author shown as the team.
 *
 * Fails closed on a body that is not an object. A corrupt stored document used
 * to arrive here with `body === undefined`, and `"support" in undefined` throws
 * — which turned one unreadable row into a 500 for the member's whole
 * conversation while staff, who skip redaction, saw nothing wrong. Returning an
 * empty body is both crash-proof and the safe direction: an unrecognisable
 * shape cannot be proven free of internal fields, so none of it is forwarded.
 *
 * Returns the very same object when there is nothing to remove, which is how
 * the realtime broadcast knows a member copy is not needed.
 */
export function redactMessageForMember<
  T extends {
    body: Record<string, unknown>;
    senderRole?: string | undefined;
    senderName?: string | undefined;
  },
>(message: T): T {
  const named = redactSenderForMember(message);
  const body = named?.body;
  if (!body || typeof body !== "object") {
    return { ...named, body: {} as Record<string, unknown> };
  }
  if (!("support" in body)) return named;
  const { support: _support, ...rest } = body;
  return { ...named, body: rest };
}

/** Remove staff identity and private notes from an order status audit row. */
export function redactOrderHistoryForMember<T extends Record<string, unknown>>(row: T) {
  const { changed_by: _actor, note: _note, ...publicRow } = row;
  return publicRow;
}

/** Remove fields intended only for staff from the member's trade response. */
export function redactDiscTradeForMember<T extends Record<string, unknown>>(row: T) {
  const {
    admin_notes: _adminNotes,
    thread_id: _threadId,
    status_history: rawHistory,
    ...publicRow
  } = row;

  let statusHistory: unknown = rawHistory;
  if (typeof rawHistory === "string") {
    try {
      const parsed = JSON.parse(rawHistory);
      statusHistory = Array.isArray(parsed)
        ? JSON.stringify(
            parsed.map((entry) => {
              if (!entry || typeof entry !== "object") return entry;
              const record = entry as Record<string, unknown>;
              return { status: record["status"], at: record["at"] };
            }),
          )
        : "[]";
    } catch {
      statusHistory = "[]";
    }
  }

  return { ...publicRow, status_history: statusHistory };
}

/**
 * Remove the staff-only note from a product request before a customer reads it.
 *
 * `admin_note` is where staff record what a supplier is charging and whether a
 * request is worth taking — the admin form labels it "ملاحظات إدارية (داخلية
 * فقط)". The customer's own request history is served by the same endpoint as
 * the admin list, and while every camelCase field was arriving `undefined` the
 * note was accidentally unreachable; translating the row correctly makes it
 * real, so it has to be dropped here on the way out.
 *
 * `userVisibleNote` is deliberately kept: it is the reply written *for* the
 * customer. So are the status-trail notes, which carry that same reply.
 */
export function redactProductRequestForMember<T extends { adminNote?: string }>(request: T) {
  const { adminNote: _adminNote, ...visible } = request;
  return visible;
}
