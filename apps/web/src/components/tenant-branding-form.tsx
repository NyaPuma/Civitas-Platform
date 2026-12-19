"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  tenantBrandingFontKeys,
  type TenantBranding,
} from "@civitas/contracts";

const FONT_LABELS: Record<TenantBranding["fontKey"], string> = {
  hyperlegible: "Atkinson Hyperlegible",
  "source-serif": "Source Serif",
  "plex-sans": "IBM Plex Sans",
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The colour picker rejects values it cannot parse, so fall back to the last valid one. */
function pickerValue(value: string, fallback: string): string {
  // <input type="color"> only accepts lowercase hex; uppercase falls back to black.
  return HEX_COLOR.test(value) ? value.toLowerCase() : fallback;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(file);
  });
}

async function failureMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  return body?.error?.message ?? fallback;
}

export interface TenantBrandingFormProps {
  initialBranding: TenantBranding;
  canEdit: boolean;
}

export function TenantBrandingForm({
  initialBranding,
  canEdit,
}: TenantBrandingFormProps) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [branding, setBranding] = useState<TenantBranding>(initialBranding);
  const [accentColor, setAccentColor] = useState(initialBranding.accentColor);
  const [surfaceTint, setSurfaceTint] = useState(initialBranding.surfaceTint);
  const [fontKey, setFontKey] = useState(initialBranding.fontKey);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoAlt, setLogoAlt] = useState(initialBranding.logoAlt ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/tenant/branding", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accentColor: accentColor.trim().toLowerCase(),
          surfaceTint: surfaceTint.trim().toLowerCase(),
          fontKey,
        }),
      });
      if (!response.ok) {
        setError(
          await failureMessage(response, "Could not save the visual identity"),
        );
        return;
      }
      const next = (await response.json()) as TenantBranding;
      setBranding(next);
      setAccentColor(next.accentColor);
      setSurfaceTint(next.surfaceTint);
      setFontKey(next.fontKey);
      setMessage("Visual identity saved.");
      // Re-render the server layout so the <html> style carries the new tokens.
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function uploadLogo() {
    if (!logoFile) return;
    const contentType =
      logoFile.type === "image/png"
        ? "image/png"
        : logoFile.type === "image/webp"
          ? "image/webp"
          : null;
    if (!contentType) {
      setError("Logo must be a PNG or WebP image");
      return;
    }
    if (!logoAlt.trim()) {
      setError("Logo alt text is required");
      return;
    }
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/tenant/branding/logo", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contentType,
          altText: logoAlt.trim(),
          dataBase64: await readBase64(logoFile),
        }),
      });
      if (!response.ok) {
        setError(await failureMessage(response, "Could not upload the logo"));
        return;
      }
      const next = (await response.json()) as TenantBranding;
      setBranding(next);
      setLogoAlt(next.logoAlt ?? "");
      setLogoFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setMessage("Logo updated.");
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function removeLogo() {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/tenant/branding/logo", {
        method: "DELETE",
      });
      if (!response.ok) {
        setError(await failureMessage(response, "Could not remove the logo"));
        return;
      }
      const next = (await response.json()) as TenantBranding;
      setBranding(next);
      setLogoAlt("");
      setMessage("Logo removed.");
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="form">
      <form className="form" onSubmit={saveIdentity}>
        <div className="row-form">
          <input
            type="color"
            aria-label="Accent picker"
            value={pickerValue(accentColor, branding.accentColor)}
            onChange={(event) => setAccentColor(event.target.value)}
            disabled={!canEdit}
            style={{ height: "2.6rem", padding: "0.2rem", width: "3.5rem" }}
          />
          <label className="field grow">
            <span>Accent colour</span>
            <input
              value={accentColor}
              onChange={(event) => setAccentColor(event.target.value)}
              maxLength={7}
              pattern="#[0-9a-fA-F]{6}"
              placeholder="#7a2530"
              spellCheck={false}
              disabled={!canEdit}
            />
          </label>
        </div>
        <div className="row-form">
          <input
            type="color"
            aria-label="Surface picker"
            value={pickerValue(surfaceTint, branding.surfaceTint)}
            onChange={(event) => setSurfaceTint(event.target.value)}
            disabled={!canEdit}
            style={{ height: "2.6rem", padding: "0.2rem", width: "3.5rem" }}
          />
          <label className="field grow">
            <span>Surface tint</span>
            <input
              value={surfaceTint}
              onChange={(event) => setSurfaceTint(event.target.value)}
              maxLength={7}
              pattern="#[0-9a-fA-F]{6}"
              placeholder="#f6f1e6"
              spellCheck={false}
              disabled={!canEdit}
            />
          </label>
        </div>
        <label className="field">
          <span>Brand font</span>
          <select
            value={fontKey}
            onChange={(event) =>
              setFontKey(event.target.value as TenantBranding["fontKey"])
            }
            disabled={!canEdit}
          >
            {tenantBrandingFontKeys.map((key) => (
              <option key={key} value={key}>
                {FONT_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <div
          aria-hidden="true"
          style={{
            background: surfaceTint,
            border: `2px solid ${accentColor}`,
            borderRadius: 10,
            fontFamily: `var(--font-brand-${fontKey})`,
            padding: "0.9rem 1rem",
          }}
        >
          <span style={{ color: accentColor, fontWeight: 650 }}>
            Municipal services preview
          </span>
        </div>
        <button className="button" type="submit" disabled={!canEdit || pending}>
          Save identity
        </button>
      </form>

      <div className="form">
        <div className="field">
          <span>Current logo</span>
          {branding.hasLogo ? (
            <div className="row-form">
              <img
                src={`/api/tenant/logo?v=${branding.logoVersion}`}
                alt={branding.logoAlt ?? "Current tenant logo"}
                style={{
                  maxHeight: "4rem",
                  maxWidth: "10rem",
                  objectFit: "contain",
                }}
              />
              <button
                type="button"
                className="button ghost"
                onClick={() => void removeLogo()}
                disabled={!canEdit || pending}
              >
                Remove logo
              </button>
            </div>
          ) : (
            <span className="muted">No logo uploaded.</span>
          )}
        </div>
        <label className="field">
          <span>Logo file (PNG or WebP, up to 64 KB)</span>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/webp"
            onChange={(event) => setLogoFile(event.target.files?.[0] ?? null)}
            disabled={!canEdit}
          />
        </label>
        <label className="field">
          <span>Logo alt text</span>
          <input
            value={logoAlt}
            onChange={(event) => setLogoAlt(event.target.value)}
            maxLength={160}
            disabled={!canEdit}
          />
        </label>
        <button
          type="button"
          className="button"
          onClick={() => void uploadLogo()}
          disabled={!canEdit || pending || !logoFile}
        >
          Upload logo
        </button>
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className="muted">{message}</p> : null}
      {canEdit ? null : (
        <p className="muted">
          Only tenant administrators can change the visual identity.
        </p>
      )}
    </div>
  );
}
