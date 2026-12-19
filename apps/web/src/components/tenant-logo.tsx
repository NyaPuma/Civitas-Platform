"use client";

import { useState } from "react";

/** Tenant logo with a Civitas wordmark fallback when absent or unloadable. */
export function TenantLogo({
  logoUrl,
  logoAlt,
}: {
  logoUrl: string | null;
  logoAlt: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!logoUrl || failed) {
    return <span className="tenant-wordmark">Civitas</span>;
  }
  return (
    <span className="tenant-logo">
      <img src={logoUrl} alt={logoAlt} onError={() => setFailed(true)} />
    </span>
  );
}
