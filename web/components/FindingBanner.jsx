import React from "react";
import { useFolioContext } from "../context/FolioContext";

const pct = (n) => (100 * n).toFixed(1) + "%";

export function FindingBanner() {
  const { folio, events, id, pinnedVersion } = useFolioContext();
  const f = folio.finding;
  const exp = folio.explanation;

  function downloadEvidence() {
    const pkg = {
      folioId: id,
      version: folio.version,
      phase: folio.phase,
      collectionHash: f.collectionHash,
      modelVersion: f.modelVersion,
      finding: f,
      explanation: exp,
      journal: events.map((e) => ({
        seq: e.seq,
        version: e.version,
        actor: e.actor,
        key: e.key,
        command: e.command,
        at: e.at,
      })),
    };
    const blob = new Blob([JSON.stringify(pkg, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${id}-v${folio.version}-evidence.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mb-3">
      {pinnedVersion !== null && (
        <div className="alert alert-warning py-2" role="status">
          Viewing pinned historical version <b>v{pinnedVersion}</b> (read-only).
        </div>
      )}
      <section className="metrics" aria-label="Archive finding summary">
        <div>
          <small>Archive finding</small>
          <strong>{f.verdict}</strong>
        </div>
        <div>
          <small>Arrangements / Transcriptions</small>
          <strong>
            {f.total} / {f.distinctTranscriptions}
          </strong>
        </div>
        <div>
          <small>Denied / Affirmed / Pairs</small>
          <strong>
            {f.negative} / {f.positive} / {f.pairs}
          </strong>
        </div>
        <div>
          <small>Weight for denial</small>
          <strong>{f.confidence == null ? "—" : pct(f.confidence)}</strong>
        </div>
      </section>
      {exp?.museumLabel && (
        <div className="paper py-2 px-3">
          <small>Museum label</small>
          <p className="mb-1">{exp.museumLabel}</p>
          <small className="text-muted">{f.correlationNote}</small>
        </div>
      )}
      <div className="d-flex flex-wrap gap-2">
        <button type="button" onClick={() => window.print()}>
          Print finding
        </button>
        <button type="button" onClick={downloadEvidence}>
          Download evidence package
        </button>
      </div>
    </div>
  );
}
