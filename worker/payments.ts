import { starsCredit } from "../shared/stars";
import { type Lang, type OrderDraft, pickLang, type ManualDeposit } from "../shared/types";
import { getService } from "./catalog";
import type { Env } from "./env";
import { botPlain, botText } from "./i18n";
import { balanceText, linkText, starsText } from "./botMessages";
import { OrderError, placeOrder } from "./orders";
import { checkDraft } from "./pricing";
import { getSettings } from "./settings";
import { tg, webAppButton } from "./telegram";

export const AUTO_PAY_CREATE_URL = "https://api.yourgateway.com/create";
export const AUTO_PAY_VERIFY_URL = "https://api.yourgateway.com/verify";

export class TooManyInvoices extends Error {}

export async function createInvoice(
  env: Env,
  userId: number,
  lang: Lang,
  stars: number,
  starsPerUsd: number,
  draft: (OrderDraft & { label: string }) | null,
): Promise<{ link: string; stars: number; paymentId: number }> {
  stars = Math.max(1, Math.round(stars));
  const amount = starsCredit(stars, starsPerUsd);
  if (!(amount > 0)) throw new Error("invalid stars_per_usd");
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `INSERT INTO payments (user_id, stars, amount, draft, status, created_at)
     SELECT ?1, ?2, ?3, ?4, 'pending', ?5
     WHERE (SELECT COUNT(*) FROM payments WHERE user_id = ?1 AND status = 'pending' AND created_at > ?5 - 3600) < 5
     RETURNING id`,
  )
    .bind(userId, stars, amount, draft ? JSON.stringify(draft) : null, now)
    .first<{ id: number }>();
  if (!row) throw new TooManyInvoices();
  const id = row.id;
  const title = botPlain(lang, "invoiceTitle").slice(0, 32);
  const description = (draft ? draft.label : botPlain(lang, "invoiceTopup", { amount: starsText(stars) })).slice(0, 255);
  const link = await tg<string>(env.BOT_TOKEN, "createInvoiceLink", {
    title,
    description,
    payload: `p${id}`,
    currency: "XTR",
    prices: [{ label: title, amount: stars }],
  });
  return { link, stars, paymentId: id };
}

export async function cleanupPendingPayments(env: Env): Promise<void> {
  const cutoff = Math.floor(Date.now() / 1000) - 86400;
  await env.DB.prepare("DELETE FROM payments WHERE status = 'pending' AND created_at < ?1").bind(cutoff).run();
}

async function paymentFromPayload(env: Env, payload: string) {
  const m = /^p(\d+)$/.exec(payload);
  if (!m) return null;
  return env.DB.prepare("SELECT * FROM payments WHERE id = ?1").bind(Number(m[1])).first<any>();
}

export async function onPreCheckout(env: Env, q: { id: string; from: { id: number }; currency: string; total_amount: number; invoice_payload: string }) {
  const p = await paymentFromPayload(env, q.invoice_payload);
  const now = Math.floor(Date.now() / 1000);
  const valid = !!p && p.status === "pending" && p.user_id === q.from.id && q.currency === "XTR" && q.total_amount === p.stars && now - p.created_at < 3600;
  const banned = valid ? !!(await env.DB.prepare("SELECT banned FROM users WHERE id = ?1").bind(q.from.id).first<{ banned: number }>())?.banned : false;
  const ok = valid && !banned;
  await tg(env.BOT_TOKEN, "answerPreCheckoutQuery", {
    pre_checkout_query_id: q.id,
    ok,
    ...(ok
      ? {}
      : { error_message: banned ? "Your account can't make payments." : "This payment link has expired. Please start the payment again in the app." }),
  });
}

export async function onSuccessfulPayment(
  env: Env,
  from: { id: number; language_code?: string },
  sp: { invoice_payload: string; telegram_payment_charge_id: string; total_amount: number; currency: string },
): Promise<void> {
  const p = await paymentFromPayload(env, sp.invoice_payload);
  if (!p) return;
  if (sp.currency !== "XTR" || sp.total_amount !== p.stars || from.id !== p.user_id) return;
  const now = Math.floor(Date.now() / 1000);
  const [mark] = await env.DB.batch([
    env.DB.prepare("UPDATE payments SET status = 'paid', charge_id = ?2, paid_at = ?3 WHERE id = ?1 AND status = 'pending'").bind(p.id, sp.telegram_payment_charge_id, now),
    env.DB.prepare("INSERT INTO ledger (user_id, delta, kind, ref, created_at) SELECT ?1, ?2, 'topup', ?3, ?4 WHERE changes() = 1").bind(p.user_id, p.amount, p.id, now),
    env.DB.prepare("UPDATE users SET balance = balance + ?2 WHERE id = ?1 AND changes() = 1").bind(p.user_id, p.amount),
  ]);
  if (!mark.meta.changes) {
    try {
      const cur = await env.DB.prepare("SELECT charge_id FROM payments WHERE id = ?1").bind(p.id).first<{ charge_id: string | null }>();
      if (cur?.charge_id && cur.charge_id !== sp.telegram_payment_charge_id) {
        await tg(env.BOT_TOKEN, "refundStarPayment", { user_id: p.user_id, telegram_payment_charge_id: sp.telegram_payment_charge_id });
      }
    } catch (e) {}
    return;
  }

  const user = await env.DB.prepare("SELECT lang, language_code FROM users WHERE id = ?1").bind(p.user_id).first<{ lang: string | null; language_code: string | null }>();
  const lang = pickLang(user?.lang ?? user?.language_code ?? from.language_code);
  const s = await getSettings(env);
  const paid = starsText(p.stars);
  const button = (id?: number) => s.app_url ? { inline_keyboard: [[webAppButton(botText(lang, id ? "viewOrder" : "open"), `${s.app_url}/#/${id ? `order/${id}` : "wallet"}`, id ? "viewOrder" : "open")]] } : undefined;

  if (!p.draft) {
    const bal = await env.DB.prepare("SELECT balance FROM users WHERE id = ?1").bind(p.user_id).first<{ balance: number }>();
    await tg(env.BOT_TOKEN, "sendMessage", {
      chat_id: p.user_id,
      text: botText(lang, "topupDone", { amount: paid, balance: balanceText(bal?.balance ?? p.amount, s) }),
      parse_mode: "HTML",
      reply_markup: button(),
    });
    return;
  }
  const draft = JSON.parse(p.draft) as OrderDraft;
  try {
    const svc = await getService(env, s, lang, draft.serviceId);
    if (!svc) throw new OrderError("SERVICE_UNAVAILABLE");
    const check = checkDraft({ ...svc, type_key: svc.typeKey, dripfeed: !!svc.dripFeed, dripMax: svc.dripFeed?.max_total_minutes ?? null }, draft);
    if ("error" in check) throw new OrderError(check.error);
    const order = await placeOrder(env, p.user_id, svc as any, draft.link.trim(), check.quantity, check.fields, draft.dripMinutes);
    await env.DB.prepare("UPDATE payments SET order_id = ?2 WHERE id = ?1").bind(p.id, order.id).run();
    await tg(env.BOT_TOKEN, "sendMessage", {
      chat_id: p.user_id,
      text: botText(lang, "orderPlaced", { id: String(order.np_order_id ?? order.id), service: order.service_name, quantity: order.quantity.toLocaleString("en-US"), link: linkText(order.link) }),
      link_preview_options: { is_disabled: true },
      parse_mode: "HTML",
      reply_markup: button(order.id),
    });
  } catch (e) {
    const reason = e instanceof OrderError ? e.code : "ERROR";
    await tg(env.BOT_TOKEN, "sendMessage", {
      chat_id: p.user_id,
      text: botText(lang, "orderNotPlaced", { amount: paid, reason }),
      parse_mode: "HTML",
      reply_markup: button(),
    });
  }
}

export async function refundPayment(env: Env, paymentId: number): Promise<{ ok: boolean; error?: string }> {
  const p = await env.DB.prepare("SELECT * FROM payments WHERE id = ?1").bind(paymentId).first<any>();
  if (!p || p.status !== "paid" || !p.charge_id) return { ok: false, error: "NOT_REFUNDABLE" };
  const now = Math.floor(Date.now() / 1000);
  const [reserve] = await env.DB.batch([
    env.DB.prepare("UPDATE payments SET status = 'refunded' WHERE id = ?1 AND status = 'paid' AND (SELECT balance FROM users WHERE id = ?2) >= ?3").bind(p.id, p.user_id, p.amount),
    env.DB.prepare("UPDATE users SET balance = balance - ?2 WHERE id = ?1 AND changes() = 1").bind(p.user_id, p.amount),
    env.DB.prepare("INSERT INTO ledger (user_id, delta, kind, ref, created_at) SELECT ?1, ?2, 'stars_refund', ?3, ?4 WHERE changes() = 1").bind(p.user_id, -p.amount, p.id, now),
  ]);
  if (!reserve.meta.changes) return { ok: false, error: "BALANCE_ALREADY_SPENT" };
  try {
    await tg(env.BOT_TOKEN, "refundStarPayment", { user_id: p.user_id, telegram_payment_charge_id: p.charge_id });
    return { ok: true };
  } catch (e) {
    const msg = (e as Error).message ?? "";
    const rejected = /^Telegram refundStarPayment: 400 (.*)$/s.exec(msg);
    if (rejected && rejected[1].includes("CHARGE_ALREADY_REFUNDED")) return { ok: true };
    if (!rejected) return { ok: false, error: "REFUND_UNCERTAIN" };
    await env.DB.batch([
      env.DB.prepare("UPDATE payments SET status = 'paid' WHERE id = ?1 AND status = 'refunded'").bind(p.id),
      env.DB.prepare("INSERT INTO ledger (user_id, delta, kind, ref, note, created_at) SELECT ?1, ?2, 'admin', ?3, 'refund failed', ?4 WHERE changes() = 1").bind(p.user_id, p.amount, p.id, now),
      env.DB.prepare("UPDATE users SET balance = balance + ?2 WHERE id = ?1 AND changes() = 1").bind(p.user_id, p.amount),
    ]);
    return { ok: false, error: msg };
  }
}

export async function submitManualDeposit(env: Env, userId: number, method: string, amountBdt: number, amountUsd: number, trxId: string) {
  const now = Math.floor(Date.now() / 1000);
  try {
    await env.DB.prepare(
      "INSERT INTO manual_deposits (user_id, method, amount_bdt, amount_usd, trx_id, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?6)"
    ).bind(userId, method, amountBdt, amountUsd, trxId, now).run();
    return { ok: true };
  } catch (e: any) {
    if (e.message?.includes("UNIQUE") || e.message?.includes("constraint")) {
      return { ok: false, error: "DUPLICATE_TRX" };
    }
    throw e;
  }
}

export const createManualDeposit = submitManualDeposit;

export async function approveManualDeposit(env: Env, depositId: number): Promise<boolean> {
  const d = await env.DB.prepare("SELECT * FROM manual_deposits WHERE id = ?1 AND status = 'pending'").bind(depositId).first<ManualDeposit>();
  if (!d) return false;
  const now = Math.floor(Date.now() / 1000);
  const [mark] = await env.DB.batch([
    env.DB.prepare("UPDATE manual_deposits SET status = 'accepted', updated_at = ?2 WHERE id = ?1 AND status = 'pending'").bind(d.id, now),
    env.DB.prepare("INSERT INTO ledger (user_id, delta, kind, ref, created_at) SELECT ?1, ?2, 'manual_deposit', ?3, ?4 WHERE changes() = 1").bind(d.user_id, d.amount_usd, d.id, now),
    env.DB.prepare("UPDATE users SET balance = balance + ?2 WHERE id = ?1 AND changes() = 1").bind(d.user_id, d.amount_usd)
  ]);
  return (mark.meta?.changes ?? 0) > 0;
}

export async function rejectManualDeposit(env: Env, depositId: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const r = await env.DB.prepare("UPDATE manual_deposits SET status = 'rejected', updated_at = ?2 WHERE id = ?1 AND status = 'pending'").bind(depositId, now).run();
  return (r.meta?.changes ?? 0) > 0;
}

export async function createAutoPayment(env: Env, userId: number, amountBdt: number, amountUsd: number, callbackUrl: string) {
  try {
    const res = await fetch(AUTO_PAY_CREATE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, amountBdt, amountUsd, callbackUrl }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (data.url || data.payment_url) {
      return { ok: true, url: data.url || data.payment_url };
    }
    return { ok: false, error: data.message || "GATEWAY_ERROR" };
  } catch (e: any) {
    return { ok: false, error: e.message || "NETWORK_ERROR" };
  }
}

export async function verifyAutoPayment(env: Env, paymentId: number, trxId: string) {
  try {
    const res = await fetch(AUTO_PAY_VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paymentId, trxId }),
    });
    const data: any = await res.json().catch(() => ({}));
    return { ok: !!data.ok || data.status === "COMPLETED" };
  } catch (e: any) {
    return { ok: false, error: e.message || "NETWORK_ERROR" };
  }
}
