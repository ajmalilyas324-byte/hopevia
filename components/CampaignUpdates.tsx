"use client";
import { useEffect, useState } from "react";
import { api, fetchMe } from "@/lib/client/api";
import type { CampaignUpdate } from "@/lib/types";

/**
 * Campaign updates list + owner-only posting form (Week 3).
 * The form is shown only to the campaign owner; the server re-checks
 * ownership on every create/edit/delete (403 for anyone else).
 */
export default function CampaignUpdates({
  campaignId, creatorId, initialUpdates, acceptingUpdates,
}: {
  campaignId: string; creatorId: string;
  initialUpdates: CampaignUpdate[]; acceptingUpdates: boolean;
}) {
  const [updates, setUpdates] = useState(initialUpdates);
  const [isOwner, setIsOwner] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editingId, setEditingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    fetchMe()
      .then((me) => {
        setIsOwner(me.profile?.id === creatorId);
        setIsAdmin(me.profile?.role === "admin");
      })
      .catch(() => { setIsOwner(false); setIsAdmin(false); });
  }, [creatorId]);

  async function submit() {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = editingId
        ? await api<{ updates: CampaignUpdate[] }>(
            `/api/campaigns/${campaignId}/updates/${editingId}`,
            { method: "PATCH", body: JSON.stringify({ title, body }) })
        : await api<{ updates: CampaignUpdate[] }>(
            `/api/campaigns/${campaignId}/updates`,
            { method: "POST", body: JSON.stringify({ title, body }) });
      setUpdates(result.updates);
      setTitle(""); setBody(""); setEditingId("");
      setNotice(editingId ? "Update saved." : "Update posted — supporters can see it now.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusy(false); }
  }

  async function remove(u: CampaignUpdate) {
    if (!window.confirm(`Delete the update “${u.title}”?`)) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ updates: CampaignUpdate[] }>(
        `/api/campaigns/${campaignId}/updates/${u.id}`, { method: "DELETE" });
      setUpdates(result.updates);
      if (editingId === u.id) { setEditingId(""); setTitle(""); setBody(""); }
      setNotice("Update deleted.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusy(false); }
  }

  return (
    <section className="mt-8" aria-label="Campaign updates">
      <h2 className="text-xl font-bold text-heading">Campaign updates</h2>

      {isOwner && acceptingUpdates && (
        <div className="mt-4 rounded-2xl border-2 border-teal-brand bg-card p-5">
          <h3 className="font-bold text-heading">
            {editingId ? "Edit your update" : "Post an update for supporters"}
          </h3>
          <p className="mt-1 text-sm text-muted">
            Only you, the campaign owner, can post here.
          </p>
          <label className="mt-4 block text-sm font-medium text-muted" htmlFor="update-title">
            Update title
          </label>
          <input id="update-title" type="text" value={title} maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. First delivery done"
            className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
          <label className="mt-3 block text-sm font-medium text-muted" htmlFor="update-body">
            What changed?
          </label>
          <textarea id="update-body" value={body} rows={4} maxLength={5000}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Tell supporters what happened, what comes next, and thank them."
            className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
          {error && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>
          )}
          {notice && (
            <p role="status" className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm font-medium text-teal-dark">{notice}</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={submit} disabled={busy}
              className="rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
              {busy ? "Saving…" : editingId ? "Save update" : "Post update"}
            </button>
            {editingId && (
              <button type="button" disabled={busy}
                onClick={() => { setEditingId(""); setTitle(""); setBody(""); }}
                className="rounded-full border-2 border-line px-6 py-3 font-bold text-muted">
                Cancel edit
              </button>
            )}
          </div>
        </div>
      )}
      {isOwner && !acceptingUpdates && (
        <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-muted">
          Updates can be posted while the campaign is live, funded or closed.
        </p>
      )}

      {updates.length === 0 ? (
        <p className="mt-3 text-muted">No updates yet. The creator will post progress here.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {updates.map((u) => (
            <article key={u.id} className="rounded-2xl border border-line bg-card p-5">
              <h3 className="font-bold break-words [overflow-wrap:anywhere] text-heading">{u.title}</h3>
              <p className="mt-1 text-sm text-muted">
                {new Date(u.createdAt).toLocaleDateString("en-US",
                  { year: "numeric", month: "long", day: "numeric" })}
                {u.updatedAt ? " · edited" : ""}
              </p>
              <p className="mt-2 whitespace-pre-line break-words [overflow-wrap:anywhere] leading-relaxed text-muted">{u.body}</p>
              {(isOwner || isAdmin) && (
                <div className="mt-3 flex gap-4 text-sm font-bold">
                  {isOwner && (
                  <button type="button" className="text-teal-dark"
                    onClick={() => {
                      setEditingId(u.id); setTitle(u.title); setBody(u.body);
                      setNotice(""); setError("");
                      document.getElementById("update-title")?.focus();
                    }}>
                    Edit
                  </button>
                  )}
                  <button type="button" className="text-red-700" disabled={busy}
                    onClick={() => remove(u)}>
                    Delete
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
