import React, { useEffect, useState } from "react";
import { apiFetch } from "../api";
import { useFolioContext } from "../context/FolioContext";
import { FindingBanner } from "./FindingBanner";

const fact = (r) =>
  r.kind === "upper"
    ? `${r.a} in Dawn`
    : r.kind === "turned"
      ? `${r.a} turned`
      : `${r.a} ${r.kind === "same" ? "with" : "precedes"} ${r.b}`;

export function Inspections() {
  const { collection, folio, path, role, send, pinnedVersion } =
    useFolioContext();
  const [plan, setPlan] = useState(null);
  const [revTest, setRevTest] = useState("");
  const [revReason, setRevReason] = useState("");
  const [expanded, setExpanded] = useState({});

  const activeCol = folio.collection || collection;

  useEffect(() => {
    let active = true;
    const atQ = pinnedVersion !== null ? `?at=${pinnedVersion}` : "";
    apiFetch(`${path}/plan${atQ}`)
      .then((p) => {
        if (active) setPlan(p);
      })
      .catch(() => {
        if (active) setPlan(null);
      });
    return () => {
      active = false;
    };
  }, [path, folio.version, pinnedVersion]);

  const revisable = folio.readings.filter(
    (r) => r.answer === "yes" || r.answer === "no",
  );
  const selectedReading = revisable.find((r) => r.test === revTest);
  const oppositeAnswer = selectedReading
    ? selectedReading.answer === "yes"
      ? "no"
      : "yes"
    : "";

  return (
    <>
      <FindingBanner />
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Conservation Desk ({folio.phase})</h2>
          <p>
            Budget remaining: <b>{folio.budget}</b> · Consumed patches:{" "}
            <b>
              {folio.consumedPatches?.length
                ? folio.consumedPatches.join(", ")
                : "none"}
            </b>
          </p>

          {pinnedVersion === null && (
            <div className="mb-3 d-flex flex-wrap gap-2">
              {role === "curator" && folio.phase === "Sealed" && (
                <button type="button" onClick={() => send({ action: "open" })}>
                  Open folio for Study
                </button>
              )}
              {role === "curator" && folio.phase === "Study" && (
                <button
                  type="button"
                  onClick={() => send({ action: "submit" })}
                >
                  Submit for Review
                </button>
              )}
              {role === "historian" && folio.phase === "Review" && (
                <button
                  type="button"
                  onClick={() => send({ action: "publish" })}
                >
                  Publish Finding
                </button>
              )}
            </div>
          )}

          {folio.pending && (
            <div className="paper">
              <h3>Pending Inspection: {folio.pending}</h3>
              {role === "examiner" && pinnedVersion === null ? (
                <div className="d-flex flex-wrap gap-2">
                  {["yes", "no", "blank"]
                    .filter(
                      (ans) =>
                        ans !== "blank" ||
                        !folio.readings.some((r) => r.answer === "blank"),
                    )
                    .map((answer) => (
                      <button
                        type="button"
                        key={answer}
                        onClick={() =>
                          send({
                            action: "record",
                            test: folio.pending,
                            answer,
                          })
                        }
                      >
                        Record {answer}
                      </button>
                    ))}
                </div>
              ) : (
                <p>Awaiting Examiner transcript.</p>
              )}
            </div>
          )}

          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>Test</th>
                  <th>Question</th>
                  <th>Patches</th>
                  <th>Cost</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {activeCol.tests.map((t) => {
                  const rec = folio.readings.find((r) => r.test === t.id);
                  return (
                    <tr key={t.id}>
                      <td>{t.id}</td>
                      <td>{fact(t)}</td>
                      <td>{t.patches.join(", ")}</td>
                      <td>{t.cost}</td>
                      <td>
                        {rec ? (
                          <span>
                            <b>{rec.answer}</b> (rev {rec.revision})
                          </span>
                        ) : (
                          "—"
                        )}
                        {pinnedVersion === null &&
                          folio.phase === "Study" &&
                          role === "curator" &&
                          folio.finding.verdict !== "Conflict" &&
                          folio.available.includes(t.id) && (
                            <button
                              type="button"
                              className="ms-2"
                              onClick={() =>
                                send({ action: "authorise", test: t.id })
                              }
                            >
                              Authorise {t.id}
                            </button>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {role === "examiner" &&
            folio.phase === "Study" &&
            pinnedVersion === null &&
            revisable.length > 0 && (
              <form
                className="paper mt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!selectedReading || !revReason.trim()) return;
                  send({
                    action: "revise",
                    test: selectedReading.test,
                    answer: oppositeAnswer,
                    reason: revReason.trim(),
                  });
                  setRevReason("");
                }}
              >
                <h3>Appeal: Revise Transcript</h3>
                <label>
                  Reading to revise
                  <select
                    value={revTest}
                    onChange={(e) => setRevTest(e.target.value)}
                    required
                  >
                    <option value="">Select yes/no reading</option>
                    {revisable.map((r) => (
                      <option key={r.test} value={r.test}>
                        {r.test} (currently {r.answer}, rev {r.revision})
                      </option>
                    ))}
                  </select>
                </label>
                {selectedReading && (
                  <p>
                    New answer (opposite only): <b>{oppositeAnswer}</b>
                  </p>
                )}
                <label>
                  Reason for correction
                  <input
                    required
                    value={revReason}
                    onChange={(e) => setRevReason(e.target.value)}
                    placeholder="Second reading of archived image..."
                  />
                </label>
                <button type="submit" disabled={!selectedReading}>
                  Submit revision
                </button>
              </form>
            )}
        </section>

        <aside className="col-lg-5">
          <h2>Inspection Planner</h2>
          {plan?.suspended ? (
            <div className="alert alert-danger">
              Planning suspended at Conflict until evidence is reviewed.
            </div>
          ) : plan?.preferred ? (
            <div className="paper">
              <small>
                Preferred: <b>{plan.preferred.id}</b> ({plan.states} states in{" "}
                {plan.runtimeMs} ms)
              </small>
              <p className="mb-2">
                Cheapest-legal baseline: <code>{plan.cheapestRule}</code>
              </p>
              {plan.choices.map((ch) => (
                <div key={ch.id} className="border-bottom py-2">
                  <div className="d-flex justify-content-between align-items-center">
                    <span>
                      <b>{ch.id}</b> (cost {ch.cost})
                    </span>
                    <span>
                      worst {ch.worst} · exp {ch.expected.toFixed(4)} · expCost{" "}
                      {ch.expectedCost.toFixed(3)}
                    </span>
                  </div>
                  {ch.branches.length > 0 && (
                    <button
                      type="button"
                      className="mt-1 py-0 px-2"
                      onClick={() =>
                        setExpanded((prev) => ({
                          ...prev,
                          [ch.id]: !prev[ch.id],
                        }))
                      }
                    >
                      {expanded[ch.id]
                        ? "Hide 2-level branches"
                        : "Expand 2-level branches"}
                    </button>
                  )}
                  {expanded[ch.id] && (
                    <ul className="small mt-1 mb-0">
                      {ch.branches.map((b) => (
                        <li key={b.answer}>
                          <b>{b.answer}</b> (p=
                          {(b.probability * 100).toFixed(1)}
                          %, size={b.size}) → next:{" "}
                          <code>{b.nextPreferred}</code> (worst {b.worst}, exp{" "}
                          {b.expected.toFixed(3)})
                          {b.subChoices?.[0]?.branches?.length > 0 && (
                            <ul>
                              {b.subChoices[0].branches.map((sb) => (
                                <li key={sb.answer}>
                                  L2 {sb.answer}: next{" "}
                                  <code>{sb.nextPreferred}</code> (worst{" "}
                                  {sb.worst})
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p>Loading planner…</p>
          )}
        </aside>
      </div>
    </>
  );
}
