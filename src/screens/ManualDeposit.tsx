import { useState } from "preact/hooks";
import { api } from "../api";
import { back, navigate, useRoute } from "../router";
import { meStore } from "../store";
import { haptic } from "../tg";
import { BackNav, BottomButtons, Field, LargeTitle, Row, Screen, Section, errText, toast } from "../ui";
import { Icon } from "../icons";

export function ManualDeposit() {
  const me = meStore.use()!;
  const { query } = useRoute();
  const stars = Number(query.get("stars") || 0);
  const amountBdt = Number(query.get("bdt") || 0);
  const amountUsd = stars / (me.starsPerUsd || 77);

  const [method, setMethod] = useState<"bkash" | "nagad">("bkash");
  const [trxId, setTrxId] = useState("");
  const [busy, setBusy] = useState(false);

  const bkashNumber = me.bkashNumber || "Not Set";
  const nagadNumber = me.nagadNumber || "Not Set";

  const currentNumber = method === "bkash" ? bkashNumber : nagadNumber;
  const themeColor = method === "bkash" ? "#e2136e" : "#f7931e";
  const themeBg = method === "bkash" ? "#fcebf2" : "#fef4e8";

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(currentNumber);
      haptic.success();
      toast("Number copied to clipboard", "ok");
    } catch (e) {
      toast(errText(e), "error");
    }
  };

  const submit = async () => {
    if (!trxId.trim()) {
      haptic.error();
      toast("Please enter the Transaction ID", "error");
      return;
    }
    if (busy) return;
    haptic.press();
    setBusy(true);

    try {
      const res = await api<{ ok: boolean }>("/wallet/manual", {
        method: "POST",
        body: { method, amountBdt, amountUsd, trxId: trxId.trim() },
      });
      if (res.ok) {
        haptic.success();
        toast("Deposit request submitted successfully!", "ok");
        navigate("/wallet", { replace: true });
      }
    } catch (e) {
      haptic.error();
      toast(errText(e), "error");
    }
    setBusy(false);
  };

  return (
    <>
      <BackNav to="/topup" />
      <Screen
        bottom="native"
        overlay={
          <BottomButtons
            main={{ text: "Submit Transaction", onClick: submit, progress: busy, shine: true }}
            secondary={{ text: "Back", onClick: () => back("/topup") }}
          />
        }
      >
        <LargeTitle size="title" title="Manual Deposit" sub={`Pay ${amountBdt} BDT to get ${stars} ⭐`} />

        <Section header="Select Payment Method">
          <div class="pay-opts" role="radiogroup">
            <button
              type="button"
              role="radio"
              aria-checked={method === "bkash"}
              class="pay-opt press"
              style={method === "bkash" ? `box-shadow: inset 0 0 0 2px #e2136e;` : ""}
              onClick={() => { haptic.select(); setMethod("bkash"); }}
            >
              <span class="tile sm" style="background:#e2136e;color:#fff;">৳</span>
              <span>
                <span class="ttl">bKash</span>
                <span class="sub">Send Money</span>
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={method === "nagad"}
              class="pay-opt press"
              style={method === "nagad" ? `box-shadow: inset 0 0 0 2px #f7931e;` : ""}
              onClick={() => { haptic.select(); setMethod("nagad"); }}
            >
              <span class="tile sm" style="background:#f7931e;color:#fff;">৳</span>
              <span>
                <span class="ttl">Nagad</span>
                <span class="sub">Send Money</span>
              </span>
            </button>
          </div>
        </Section>

        <Section header="Payment Instructions">
          <div class="card pad" style={`background: ${themeBg}; border: 1px solid ${themeColor}33; display: flex; flex-direction: column; gap: 12px;`}>
            <div style="font-size: 15px; color: var(--fg); line-height: 1.4;">
              1. Go to your <b>{method === "bkash" ? "bKash" : "Nagad"}</b> app.<br />
              2. Use the <b>Send Money</b> option.<br />
              3. Send exactly <b>{amountBdt} BDT</b> to the number below.<br />
              4. Copy the Transaction ID (TrxID) and paste it here.
            </div>
            <div style="display: flex; align-items: center; justify-content: space-between; background: #fff; padding: 10px 14px; border-radius: 12px; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
              <span style={`font-weight: 700; font-size: 18px; color: ${themeColor}; letter-spacing: 1px;`}>
                {currentNumber}
              </span>
              <button type="button" class="iconbtn plain" onClick={copyNumber} style={`color: ${themeColor};`}>
                <Icon name="copy" size={20} stroke={2.5} />
              </button>
            </div>
          </div>
        </Section>

        <Section header="Transaction Details">
          <Field
            id="trxId"
            label="Transaction ID (TrxID)"
            value={trxId}
            onInput={(v) => setTrxId(v)}
            placeholder="e.g. 9J6A1B2C3D"
            enterKeyHint="done"
            dir="ltr"
          />
        </Section>
      </Screen>
    </>
  );
}
