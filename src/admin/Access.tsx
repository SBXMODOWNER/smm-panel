import { useState } from "preact/hooks";
import { api, ApiError } from "../api";
import { Icon } from "../icons";
import { meStore } from "../store";
import { confirmDialog } from "../tg";
import { Chip, Field, List, Notice, Row, Section, toast } from "../ui";
import { Kv, fail } from "./AdminRoutes";

export interface Owners {
  env: number[];
  added: number[];
}

function keyProblem(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null;
  const d = typeof e.details?.message === "string" ? e.details.message : "";
  if (e.code === "NOT_SMM_API") return `This doesn't look like a standard SMM API.${d ? ` ${d}` : ""}`;
  if (e.code === "API_REJECTED") return d || "The API didn't accept this key. Check that you copied it correctly.";
  return null;
}

export function SmmApiSection({ apiUrl, apiKeyHint, source, onSaved }: { apiUrl: string; apiKeyHint: string | null; source: "env" | "saved" | undefined; onSaved: (url: string, hint: string | null) => void }) {
  const [url, setUrl] = useState(apiUrl || "");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = value.trim();

  const save = async () => {
    if (busy || !key || !url.trim()) return;
    
    if (apiKeyHint && !(await confirmDialog("Only use an API key from the same SMM panel account. A key from a different account can't track orders that were placed with the current key. Save the new connection?", "Save connection", "Cancel"))) return;
    
    setBusy(true);
    setErr(null);
    try {
      await api("/admin/settings", { method: "PUT", body: { smm_api_url: url.trim() } });
      const r = await api<{ ok: boolean; key_hint?: string }>("/admin/notpanel-key", { method: "PUT", body: { key } });
      setValue("");
      onSaved(url.trim(), r.key_hint ?? null);
      toast("API URL and Key saved", "ok");
    } catch (e) {
      const p = keyProblem(e);
      if (p) setErr(p);
      else fail(e);
    }
    setBusy(false);
  };

  return (
    <Section
      header="SMM API Connection"
      footer="The URL and Key are checked before being saved. Orders placed with an old key from a different account can no longer be tracked. Only the last characters of the key are shown."
    >
      <dl class="card">
        <Kv label="Current URL">
          <span class="mono">{apiUrl || "Not set"}</span>
        </Kv>
        <Kv label="Current Key">
          <span class="mono">{apiKeyHint ?? "missing"}</span>
        </Kv>
        {source ? <Kv label="Stored">{source === "saved" ? "Saved in the app" : "Set on the host"}</Kv> : null}
      </dl>
      <Field
        id="smm-url"
        label="API URL"
        type="url"
        lead="link"
        dir="ltr"
        value={url}
        onInput={(v) => (setUrl(v), setErr(null))}
        placeholder="https://panel.com/api/v2"
        error={err && !url ? "API URL is required" : null}
        enterKeyHint="next"
      />
      <Field
        id="smm-key"
        label="Replace Key"
        type="password"
        lead="plug"
        dir="ltr"
        value={value}
        onInput={(v) => (setValue(v), setErr(null))}
        placeholder="Your API Key"
        error={err}
        enterKeyHint="go"
      />
      <button type="button" class="btn sm soft inline" disabled={busy || !key || !url.trim()} aria-busy={busy ? "true" : undefined} onClick={save}>
        {busy ? <span class="spin" aria-hidden="true" /> : null}
        Check and save connection
      </button>
    </Section>
  );
}

export function AdminsSection({ owners, onChanged }: { owners: Owners; onChanged: (o: Owners) => void }) {
  const myId = meStore.get()?.id;
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const write = async (added: number[]) => {
    setBusy(true);
    try {
      await api("/admin/owners", { method: "PUT", body: { added } });
      onChanged({ ...owners, added });
      return true;
    } catch (e) {
      if (e instanceof ApiError && (e.code === "LAST_OWNER" || e.code === "INVALID_VALUE")) toast("You can't remove the last admin.", "error");
      else fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    const id = Number(value.trim());
    if (!/^\d{5,15}$/.test(value.trim())) return void setErr("A Telegram ID is a number of 5 to 15 digits. People can find theirs with @userinfobot.");
    if (owners.env.includes(id) || owners.added.includes(id)) return void setErr("That person is already an admin.");
    setErr(null);
    if (await write([...owners.added, id])) {
      setValue("");
      toast("Admin added", "ok");
    }
  };
  const remove = async (id: number) => {
    const self = id === myId;
    const ok = await confirmDialog(self ? "Remove yourself as an admin? You will lose access to this panel." : `Remove ${id} as an admin?`, "Remove", "Cancel", true);
    if (ok && (await write(owners.added.filter((x) => x !== id)))) toast("Admin removed", "ok");
  };

  return (
    <Section header="Admins" footer="Admins can change prices, branding and settings. Admins set on your host (OWNER_IDS) can only be changed there.">
      {owners.env.length || owners.added.length ? (
        <List>
          {owners.env.map((id) => (
            <Row key={`e${id}`} title={<span class="num">{id}</span>} meta={id === myId ? "You · set on the host" : "Set on the host"} chevron={false} />
          ))}
          {owners.added.map((id) => (
            <Row
              key={`a${id}`}
              title={<span class="num">{id}</span>}
              meta={id === myId ? "You" : "Added here"}
              control={
                <Chip label={`Remove admin ${id}`} disabled={busy} onClick={() => remove(id)}>
                  <Icon name="close" size={14} stroke={2.4} />
                  Remove
                </Chip>
              }
            />
          ))}
        </List>
      ) : (
        <Notice tone="warn">No admins found.</Notice>
      )}
      <Field
        id="admin-add"
        label="Add an admin"
        inputMode="numeric"
        dir="ltr"
        lead="users"
        value={value}
        onInput={(v) => (setValue(v.replace(/\D/g, "")), setErr(null))}
        placeholder="Telegram ID, e.g. 123456789"
        error={err}
        enterKeyHint="done"
      />
      <button type="button" class="btn sm soft inline" disabled={busy || !value.trim()} onClick={add}>
        Add admin
      </button>
    </Section>
  );
}
