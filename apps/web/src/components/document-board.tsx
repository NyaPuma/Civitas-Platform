"use client";

import { useCallback, useState, type FormEvent } from "react";
import type { Document, ListDocumentsResponse } from "@civitas/contracts";
import { useRealtime } from "@/lib/use-realtime";

const CATEGORIES: Document["category"][] = [
  "notice",
  "plan",
  "report",
  "map",
  "media",
  "other",
];

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DocumentBoardProps {
  initialDocuments: Document[];
  realtimePort: string | null;
  canWrite: boolean;
}

export function DocumentBoard({
  initialDocuments,
  realtimePort,
  canWrite,
}: DocumentBoardProps) {
  const [documents, setDocuments] = useState<Document[]>(initialDocuments);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useRealtime({
    port: realtimePort,
    topic: "documents",
    onEvent: () => void refresh(),
  });

  const refresh = useCallback(async () => {
    const response = await fetch("/api/documents", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListDocumentsResponse;
    setDocuments(body.items);
  }, []);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setError("Choose a file to upload");
      setPending(false);
      return;
    }
    try {
      const response = await fetch("/api/documents", {
        method: "POST",
        headers: {
          "content-type": file.type || "application/octet-stream",
          "x-document-title": String(data.get("title") || file.name),
          "x-document-category": String(data.get("category") || "other"),
          "x-filename": file.name,
        },
        body: file,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "Upload failed");
        return;
      }
      form.reset();
      await refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function togglePublic(document: Document) {
    setError(null);
    const response = await fetch(`/api/documents/${document.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ public: !document.public }),
    });
    if (!response.ok) setError("Could not change the document visibility");
    await refresh();
  }

  async function remove(document: Document) {
    if (!window.confirm(`Delete "${document.title}"?`)) return;
    setError(null);
    const response = await fetch(`/api/documents/${document.id}`, {
      method: "DELETE",
    });
    if (!response.ok) setError("Could not delete the document");
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <form className="form row-form" onSubmit={upload}>
          <label className="field grow">
            <span>Title</span>
            <input name="title" maxLength={200} />
          </label>
          <label className="field">
            <span>Category</span>
            <select name="category" defaultValue="other">
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </label>
          <label className="field grow">
            <span>File (max 25 MB)</span>
            <input name="file" type="file" required />
          </label>
          <button className="button" type="submit" disabled={pending}>
            {pending ? "Uploading…" : "Upload"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {documents.length === 0 ? (
        <p className="muted">No documents stored for this municipality.</p>
      ) : (
        <ul className="resource-list">
          {documents.map((document) => (
            <li key={document.id} className="resource-item">
              <div className="resource-main">
                <span className="badge">{document.category}</span>
                <span className="badge">{document.public ? "public" : "private"}</span>
                <strong>{document.title}</strong>
                <span className="muted">
                  {document.filename} · {formatBytes(document.sizeBytes)} ·{" "}
                  {dateFormat.format(new Date(document.createdAt))} UTC
                </span>
              </div>
              <div className="resource-main">
                <a
                  className="button ghost"
                  href={`/api/documents/${document.id}`}
                >
                  Download
                </a>
                {canWrite ? (
                  <>
                    <button
                      className="button ghost"
                      type="button"
                      onClick={() => void togglePublic(document)}
                    >
                      {document.public ? "Make private" : "Make public"}
                    </button>
                    <button
                      className="button ghost"
                      type="button"
                      onClick={() => void remove(document)}
                    >
                      Delete
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
