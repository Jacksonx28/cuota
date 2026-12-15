"use client";

/**
 * Link-first sharing: copy link, QR code, WhatsApp-ready text, and the
 * beneficiary claim link. Anyone with the pool link can view and
 * contribute; claiming still needs the beneficiary account plus code.
 */

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCheck,
  faCopy,
  faKey,
  faShareNodes,
} from "@fortawesome/free-solid-svg-icons";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import { Pool, shareText } from "@/lib/cuota";

export function ShareBill({
  pool,
  claimCode,
}: {
  pool: Pool;
  claimCode?: string;
}) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    const poolUrl = `${window.location.origin}/pool/${pool.id}`;
    setUrl(poolUrl);
    QRCode.toDataURL(poolUrl, { width: 220, margin: 1 })
      .then(setQr)
      .catch(() => setQr(null));
  }, [pool.id]);

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  const text = url ? shareText(pool, url) : "";
  const claimUrl = url
    ? `${url}/claim${claimCode ? `#code=${encodeURIComponent(claimCode)}` : ""}`
    : "";

  return (
    <section className="form-card share-card" aria-labelledby="share-heading">
      <h2 className="serif" id="share-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        Share this bill
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Anyone with the link can see the bill and pay their share: family,
        friends, classmates, teammates, the whole group chat.
      </p>
      <div className="share-row">
        {qr && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt={`QR code linking to this bill`} width={140} height={140} />
        )}
        <div className="share-actions">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => copy("link", url)}
            disabled={!url}
          >
            <FontAwesomeIcon icon={copied === "link" ? faCheck : faCopy} aria-hidden="true" />
            {copied === "link" ? "Link copied" : "Copy pool link"}
          </button>
          <a
            className="btn btn-quiet btn-sm"
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noreferrer"
          >
            <FontAwesomeIcon icon={faWhatsapp} aria-hidden="true" /> Share on WhatsApp
          </a>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => copy("text", text)}
            disabled={!url}
          >
            <FontAwesomeIcon icon={copied === "text" ? faCheck : faShareNodes} aria-hidden="true" />
            {copied === "text" ? "Text copied" : "Copy share text"}
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => copy("claim", claimUrl)}
            disabled={!url}
          >
            <FontAwesomeIcon icon={copied === "claim" ? faCheck : faKey} aria-hidden="true" />
            {copied === "claim" ? "Claim link copied" : "Copy beneficiary claim link"}
          </button>
        </div>
      </div>
      {claimCode && (
        <p className="muted" style={{ fontSize: 14.5 }}>
          The claim link above carries the claim code in its fragment.
          Send it to the beneficiary privately. Even with the code, only
          the named beneficiary account can claim.
        </p>
      )}
    </section>
  );
}
