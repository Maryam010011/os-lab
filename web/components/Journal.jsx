import React from "react";
import { useNavigate } from "react-router-dom";
import { useFolioContext } from "../context/FolioContext";

export function Journal() {
  const { id, folio, events, pinnedVersion } = useFolioContext();
  const navigate = useNavigate();

  return (
    <section>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <h2>Decision Journal ({id})</h2>
        {pinnedVersion !== null && (
          <button
            type="button"
            onClick={() => navigate(`/folio/${id}/journal`)}
          >
            Return to live view (v{folio.version})
          </button>
        )}
      </div>
      <p>
        Collection hash: <code>{folio.finding.collectionHash}</code> · Model:{" "}
        <code>{folio.finding.modelVersion}</code>
      </p>
      <div className="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Version</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Details</th>
              <th>Timestamp</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>v0</td>
              <td>archive</td>
              <td>opening</td>
              <td>Initial sealed state</td>
              <td>—</td>
              <td>
                <button
                  type="button"
                  onClick={() => navigate(`/folio/${id}/table?v=0`)}
                >
                  View v0
                </button>
              </td>
            </tr>
            {events.map((e) => (
              <tr key={e.version}>
                <td>v{e.version}</td>
                <td>{e.actor}</td>
                <td>{e.command.action}</td>
                <td>
                  {e.command.test ? `test=${e.command.test} ` : ""}
                  {e.command.answer ? `answer=${e.command.answer} ` : ""}
                  {e.command.reason ? (
                    <span>
                      · <em>Reason: {e.command.reason}</em>
                    </span>
                  ) : null}
                </td>
                <td>{e.at}</td>
                <td>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/folio/${id}/table?v=${e.version}`)
                    }
                  >
                    View v{e.version}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
