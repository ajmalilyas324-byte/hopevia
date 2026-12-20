"use client";
import { useEffect, useState } from "react";
import CharCount from "@/components/CharCount";
import LinkedText from "@/components/LinkedText";
import { api, fetchMe } from "@/lib/client/api";
import type { CampaignUpdate } from "@/lib/types";

/**
 * Campaign updates list + owner-only posting form (Week 3).
 * The form is shown only to the campaign owner; the server re-checks
 * ownership on every create/edit/delete (403 for anyone else).
 */
export default function CampaignUpdates({
  campaignId, creatorId, initialUpdates, initialHasMore, acceptingUpdates,
}: {
  campaignId: string; creatorId: string;
  initialUpdates: CampaignUpdate[]; initialHasMore: boolean;
  acceptingUpdates: boolean;
}) {
  const [updates, setUpdates] = useState(initialUpdates);
  // Loop 142: only the latest page ships with the page; older updates
  // load on demand instead of making every visitor download them all.
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editingVersion, setEditingVersion] = useState("");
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
        ? await api<{ update: CampaignUpdate; hasMore: boolean }>(
            `/api/campaigns/${campaignId}/updates/${editingId}`,
            { method: "PATCH", body: JSON.stringify({
              title, body,
              // Loop 129: stale edit copy must not overwrite a newer save.
              expectedUpdatedAt: editingVersion,
            }) })
        : await api<{ update: CampaignUpdate; hasMore: boolean }>(
            `/api/campaigns/${campaignId}/updates`,
            { method: "POST", body: JSON.stringify({ title, body }) });
      // Merge the one changed update into what is already loaded
      // (Loop 142): the API no longer returns the whole list, and an
      // edited older update must not vanish from view.
      setUpdates((prev) => editingId
        ? prev.map((u) => (u.id === result.update.id ? result.update : u))
        : [result.update, ...prev.filter((u) => u.id !== result.update.id)]);
      setTitle(""); setBody(""); setEditingId(""); setEditingVersion("");
      setNotice(editingId ? "Update saved." : "Update posted — supporters can see it now.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusy(false); }
  }

  async function remove(u: CampaignUpdate) {
    if (!window.confirm(`Delete the update “${u.title}”?`)) return;
    setBusy(true); setError("");
    try {
      await api(`/api/campaigns/${campaignId}/updates/${u.id}`,
        { method: "DELETE" });
      setUpdates((prev) => prev.filter((x) => x.id !== u.id));
      if (editingId === u.id) { setEditingId(""); setTitle(""); setBody(""); }
      setNotice("Update deleted.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusy(false); }
  }

  async function loadOlder() {
    setLoadingMore(true); setError("");
    try {
      const result = await api<{ updates: CampaignUpdate[]; hasMore: boolean }>(
        `/api/campaigns/${campaignId}/updates?offset=${updates.length}`);
      setUpdates((prev) => [...prev,
        ...result.updates.filter((u) => !prev.some((x) => x.id === u.id))]);
      setHasMore(result.hasMore);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setLoadingMore(false); }
  }

  return (
    <section className="mt-8" aria-label="Campaign updates">
      <h2 className="text-xl font-bold text-heading">Campaign updates</h2>

      {isOwner && acceptingUpdates && (
        <form className="mt-4 rounded-2xl border-2 border-teal-brand bg-card p-5"
          onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(); }}>
          <h3 className="font-bold text-heading">
            {editingId ? "Edit your update" : "Post an update for supporters"}
          </h3>
          <p className="mt-1 text-sm text-muted">
            Only you, the campaign owner, can post here.
          </p>
          {/* UI round 10 (GoFundMe/Kickstarter update cadence):
              first update within the first week, then weekly or at
              milestones; structure = progress, thanks, still needed.
              Age line is derived from the real latest update. */}
          {!editingId && (
            <p className="mt-2 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-dark">
              {updates.length === 0
                ? "Tip: post your first update within the first week — supporters who hear from you early are more likely to share again."
                : (() => {
                    const days = Math.floor((Date.now()
                      - new Date(updates[0].createdAt).getTime()) / 86400000);
                    return days >= 7
                      ? `It has been ${days} days since your last update. A short progress note keeps supporters engaged.`
                      : "Tip: a short update every week, or at each milestone, keeps supporters engaged.";
                  })()}
            </p>
          )}
          {!editingId && (
            <div className="mt-3 flex flex-wrap gap-2" aria-label="Update starters">
              {([
                ["Milestone", "Milestone reached — thank you!",
                  "We have reached a new milestone.\n\nThank you to everyone who supported and shared so far.\n\nWhat is still needed: "],
                ["Thank you", "Thank you, supporters",
                  "Thank you to everyone who has supported and shared this campaign.\n\nHere is what your support is making possible: "],
                ["Progress", "Progress update",
                  "Here is what has happened since the last update: \n\nWhat comes next: "],
                ["Still needed", "What is still needed",
                  "We are getting closer, and this is what is still needed: \n\nPlease share this campaign with one person who may care."],
              ] as const).map(([label, t, b]) => (
                <button key={label} type="button"
                  onClick={() => {
                    if (title.trim() || body.trim()) {
                      setNotice("Starter not applied — clear the title and text first if you want to use one.");
                      return;
                    }
                    setTitle(t); setBody(b); setNotice("");
                    document.getElementById("update-body")?.focus();
                  }}
                  className="min-h-11 rounded-full border border-line bg-card px-4 text-sm font-bold text-heading hover:border-teal-brand">
                  {label}
                </button>
              ))}
            </div>
          )}
          <label className="mt-4 block text-sm font-medium text-muted" htmlFor="update-title">
            Update title
          </label>
          <input id="update-title" name="title" type="text" dir="auto" value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. First delivery done"
            className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
          <CharCount value={title} max={120} min={3} />
          <label className="mt-3 block text-sm font-medium text-muted" htmlFor="update-body">
            What changed?
          </label>
          <textarea id="update-body" name="body" dir="auto" value={body} rows={4}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Tell supporters what happened, what comes next, and thank them."
            className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
          <CharCount value={body} max={5000} min={10} />
          <p className="mt-1 text-xs text-muted">
            Plain text — leave a blank line between paragraphs. Links
            starting with https:// or www. become clickable; bold/list
            formatting does not work.
          </p>
          {error && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>
          )}
          {notice && (
            <p role="status" className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm font-medium text-teal-dark">{notice}</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={busy}
              className="rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
              {busy ? "Saving…" : editingId ? "Save update" : "Post update"}
            </button>
            {editingId && (
              <button type="button" disabled={busy}
                onClick={() => { setEditingId(""); setEditingVersion(""); setTitle(""); setBody(""); }}
                className="rounded-full border-2 border-line px-6 py-3 font-bold text-muted">
                Cancel edit
              </button>
            )}
          </div>
        </form>
      )}
      {isOwner && !acceptingUpdates && (
        <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-muted">
          Updates can be posted while the campaign is live, funded or closed.
        </p>
      )}

      {updates.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-dashed border-line bg-card px-5 py-8 text-center">
          <p aria-hidden="true" className="text-3xl">📣</p>
          <p className="mt-2 font-semibold text-heading">No updates yet</p>
          <p className="mt-1 text-sm text-muted">The creator will post progress here. Supporters get notified about new updates.</p>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {updates.map((u) => (
            <article key={u.id} className="rounded-2xl border border-line bg-card p-5">
              <h3 dir="auto" className="font-bold break-words [overflow-wrap:anywhere] text-heading">{u.title}</h3>
              <p className="mt-1 text-sm text-muted">
                {new Date(u.createdAt).toLocaleDateString("en-US",
                  { year: "numeric", month: "long", day: "numeric" })}
                {u.updatedAt
                  ? ` · edited ${new Date(u.updatedAt).toLocaleDateString("en-US",
                      { year: "numeric", month: "long", day: "numeric" })}`
                  : ""}
              </p>
              <p dir="auto" className="mt-2 whitespace-pre-line break-words [overflow-wrap:anywhere] leading-relaxed text-muted"><LinkedText text={u.body} /></p>
              {(isOwner || isAdmin) && (
                <div className="mt-3 flex gap-4 text-sm font-bold">
                  {isOwner && (
                  <button type="button" className="text-teal-dark"
                    onClick={() => {
                      setEditingId(u.id); setTitle(u.title); setBody(u.body);
                      setEditingVersion(u.updatedAt ?? u.createdAt);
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
          {hasMore && (
            <button type="button" disabled={loadingMore} onClick={loadOlder}
              className="w-full rounded-2xl border-2 border-line bg-card py-3 font-bold text-heading hover:border-teal-brand disabled:opacity-60">
              {loadingMore ? "Loading…" : "Show older updates"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
