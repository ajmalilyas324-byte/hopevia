"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import CharCount from "@/components/CharCount";
import {
  HEX_COLOR_RE, MIN_BRAND_CONTRAST, contrastWithWhite, type SiteBranding,
} from "@/lib/branding";
import { api, fetchMe } from "@/lib/client/api";

const MAX_LOGO_BYTES = 200 * 1024;
const inputCls =
  "mt-1.5 w-full rounded-xl border border-line bg-card px-4 py-3 text-base text-ink outline-none focus:border-teal-brand";

export default function AdminBrandingPage() {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [siteName, setSiteName] = useState("");
  const [tagline, setTagline] = useState("");
  const [logoUrlText, setLogoUrlText] = useState("");
  const [uploadedLogo, setUploadedLogo] = useState<string | null>(null);
  const [primaryColor, setPrimaryColor] = useState("#009688");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // Loop 186: preview of a broken logo shows the initial fallback +
  // a clear warning, never a broken-image icon. Keyed by src.
  const [failedPreviewSrc, setFailedPreviewSrc] = useState<string | null>(null);

  const applyBranding = useCallback((b: SiteBranding) => {
    setSiteName(b.siteName);
    setTagline(b.tagline);
    setPrimaryColor(b.primaryColor);
    if (b.logoUrl?.startsWith("data:")) {
      setUploadedLogo(b.logoUrl); setLogoUrlText("");
    } else {
      setUploadedLogo(null); setLogoUrlText(b.logoUrl ?? "");
    }
  }, []);

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/admin/branding"); return; }
    if (me.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    const res = await api<{ branding: SiteBranding }>("/api/branding");
    applyBranding(res.branding);
    setLoaded(true);
  }, [router, applyBranding]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  function onLogoFile(file: File | undefined) {
    setError(""); setNotice("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(file.type)) {
      setError("Logo must be a PNG, JPG, WebP or SVG image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("Logo image is too large (max 200 KB). Please use a smaller image.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setUploadedLogo(reader.result);
        setLogoUrlText("");
      }
    };
    reader.onerror = () => setError("That image could not be read. Please try another.");
    reader.readAsDataURL(file);
  }

  async function save() {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await api<{ branding: SiteBranding; message: string }>(
        "/api/admin/branding", {
          method: "POST",
          body: JSON.stringify({
            siteName, tagline, primaryColor,
            logoUrl: uploadedLogo ?? (logoUrlText.trim() || null),
          }),
        });
      applyBranding(res.branding);
      setNotice(res.message);
      router.refresh(); // header/footer/title pick up the new branding
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusy(false); }
  }

  if (error && !loaded)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Admin branding</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!loaded)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading branding…</p>;

  const previewLogo = uploadedLogo ?? (logoUrlText.trim() || null);
  const previewColor = HEX_COLOR_RE.test(primaryColor) ? primaryColor : "#009688";

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Branding</h1>
      <p className="mt-2 text-muted">
        Change the site name, tagline, logo and main colour — no code needed.
        Saving updates the header, footer, browser-tab title and buttons
        across the whole site.
      </p>
      <AdminNav active="branding" />

      {notice && (
        <p role="status" className="mt-6 rounded-2xl bg-teal-50 px-5 py-4 font-semibold text-teal-dark">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-6 rounded-2xl bg-red-50 px-5 py-4 font-semibold text-red-700">
          {error}
        </p>
      )}

      <section className="mt-6 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
        aria-label="Live preview">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted">Preview</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3 border-b border-line pb-4">
          {previewLogo && failedPreviewSrc !== previewLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewLogo} alt="" className="h-10 w-10 rounded-xl object-cover"
              onError={() => setFailedPreviewSrc(previewLogo)} />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl text-xl font-bold text-white"
              style={{ backgroundColor: previewColor }}>
              {siteName.charAt(0).toUpperCase() || "H"}
            </span>
          )}
          <span className="max-w-56 truncate text-xl font-bold text-heading">
            {siteName || "Site name"}
          </span>
          {previewLogo && failedPreviewSrc === previewLogo && (
            <span role="alert" className="text-sm font-semibold text-red-700">
              Logo could not be loaded — check the image URL or file.
              The first letter of the site name will be shown instead.
            </span>
          )}
          <span className="rounded-full px-4 py-2.5 font-semibold text-white"
            style={{ backgroundColor: previewColor }}>
            Start a campaign
          </span>
        </div>
        <p className="pt-4 text-sm text-muted">
          <span className="font-bold text-heading">{siteName || "Site name"}</span>
          {tagline ? ` — ${tagline}` : ""}
        </p>
        <p className="mt-1 text-sm text-muted">
          Browser tab: {siteName || "Site name"}{tagline ? ` — ${tagline}` : ""}
          {(siteName + (tagline ? ` — ${tagline}` : "")).length > 60 && (
            <span className="mt-1 block font-semibold text-amber-700 dark:text-amber-300">
              ⚠️ This title is long — browser tabs and search results may cut it off. Shorter names display better.
            </span>
          )}
        </p>
      </section>

      <form className="mt-6 space-y-5 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
        onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div>
          <label htmlFor="branding-name" className="font-bold text-heading">Site name</label>
          <input id="branding-name" dir="auto" className={inputCls} value={siteName}
            required
            onChange={(e) => setSiteName(e.target.value)}
            placeholder="Hopevia" />
          <CharCount value={siteName} max={40} min={1} />
          <p className="mt-1 text-sm text-muted">Shown in the header, footer and browser tab.</p>
        </div>
        <div>
          <label htmlFor="branding-tagline" className="font-bold text-heading">Tagline</label>
          <input id="branding-tagline" dir="auto" className={inputCls} value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="Small help. Big change." />
          <CharCount value={tagline} max={80} />
          <p className="mt-1 text-sm text-muted">Shown in the footer and browser tab.</p>
        </div>
        <div>
          <label htmlFor="branding-logo-file" className="font-bold text-heading">Logo image</label>
          <input id="branding-logo-file" type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="mt-1.5 block min-h-12 w-full cursor-pointer rounded-xl border border-line bg-card px-3 py-2 text-sm text-muted file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-teal-brand file:px-5 file:py-2.5 file:font-bold file:text-white hover:file:bg-teal-dark"
            onChange={(e) => onLogoFile(e.target.files?.[0])} />
          <p className="mt-1 text-sm text-muted">
            Upload a PNG, JPG, WebP or SVG up to 200 KB — easiest way.
            {uploadedLogo ? " An uploaded logo is selected." : ""}
          </p>
          <label htmlFor="branding-logo-url" className="mt-4 block font-bold text-heading">
            …or logo image URL
          </label>
          <input id="branding-logo-url" name="logoUrl" type="url" className={inputCls} value={logoUrlText}
            inputMode="url"
            onChange={(e) => { setLogoUrlText(e.target.value); setUploadedLogo(null); }}
            placeholder="https://example.com/logo.png" />
          <CharCount value={logoUrlText} max={500} raw />
          <p className="mt-1 text-sm text-muted">
            Must start with https:// and be a public image URL (no
            username, password or token in it — it shows on the site).
            Leave both empty to use the first
            letter of the site name as the logo.
          </p>
          {(uploadedLogo || logoUrlText.trim()) && (
            <button type="button"
              className="mt-3 rounded-full border-2 border-line px-4 py-3 text-sm font-bold text-heading"
              onClick={() => { setUploadedLogo(null); setLogoUrlText(""); }}>
              Remove logo
            </button>
          )}
        </div>
        <div>
          <label htmlFor="branding-color" className="font-bold text-heading">Main colour</label>
          <div className="mt-1.5 flex items-center gap-3">
            <input id="branding-color" type="color"
              className="h-12 w-16 shrink-0 cursor-pointer rounded-xl border border-line bg-card p-1"
              value={previewColor}
              onChange={(e) => setPrimaryColor(e.target.value)} />
            <input aria-label="Main colour hex code"
              className="w-36 rounded-xl border border-line bg-card px-4 py-3 font-mono text-ink outline-none focus:border-teal-brand"
              value={primaryColor} maxLength={7}
              onChange={(e) => setPrimaryColor(e.target.value)}
              placeholder="#009688" />
          </div>
          <p className="mt-1 text-sm text-muted">
            Buttons and highlights use this colour; a slightly darker
            shade is used automatically when a button is pressed/hovered.
            Very light colours are not accepted, so white button text
            stays readable.
          </p>
          {HEX_COLOR_RE.test(primaryColor) &&
            contrastWithWhite(primaryColor) < MIN_BRAND_CONTRAST && (
            <p role="alert" className="mt-2 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              This colour is too light — white button text would be hard
              to read on it. Please choose a darker colour.
            </p>
          )}
        </div>
        <button type="submit" disabled={busy}
          className="w-full rounded-full bg-teal-brand px-6 py-3.5 font-bold text-white hover:bg-teal-dark disabled:opacity-60 sm:w-auto">
          {busy ? "Saving…" : "Save branding"}
        </button>
      </form>
    </div>
  );
}
