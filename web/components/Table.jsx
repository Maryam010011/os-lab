import React, { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { apiFetch } from "../api";
import { useFolioContext } from "../context/FolioContext";
import {
  selectFragment,
  setDraftRows,
  setPinnedKey,
  setWhatIfAllowance,
} from "../store";
import { FindingBanner } from "./FindingBanner";

const pct = (n) => (100 * n).toFixed(1) + "%";

const fact = (r) =>
  r.kind === "upper"
    ? `${r.a} in Dawn`
    : r.kind === "turned"
      ? `${r.a} turned`
      : `${r.a} ${r.kind === "same" ? "with" : "precedes"} ${r.b}`;

export function Table() {
  const { collection, folio, path } = useFolioContext();
  const f = folio.finding;
  const dispatch = useDispatch();
  const { selectedFragment, pinnedKey, draftRows, whatIfAllowance } =
    useSelector((s) => s.draft);

  const [selectedCandidate, setSelectedCandidate] = useState("");
  const [checkedResult, setCheckedResult] = useState(null);
  const [swapSource, setSwapSource] = useState(null);

  const activeCol = folio.collection || collection;

  // Initialize user draft from top candidate or default slot order if not yet set
  useEffect(() => {
    if (draftRows) return;
    const top = f.candidates?.[0];
    if (top?.names) {
      setDraftFromNames(top.names);
    } else {
      const len = activeCol.length;
      const frags = activeCol.fragments;
      const dawn = [];
      const dusk = [];
      for (let c = 0; c < len; c++) {
        const atSlot = frags.filter((x) => x.slots.includes(c));
        dawn.push({
          id: atSlot[0]?.id || "A",
          reverse: false,
        });
        dusk.push({
          id: atSlot[1]?.id || atSlot[0]?.id || "B",
          reverse: false,
        });
      }
      dispatch(setDraftRows([dawn, dusk]));
    }
  }, [folio.version, activeCol]);

  function setDraftFromNames(names) {
    const parsed = names.map((row) =>
      row.map((tok) => ({
        id: tok.slice(0, -1),
        reverse: tok.endsWith("-"),
      })),
    );
    dispatch(setDraftRows(parsed));
  }

  const draftKey = useMemo(() => {
    if (!draftRows) return "";
    return draftRows
      .map((row) => row.map((t) => `${t.id}${t.reverse ? "-" : "+"}`).join("."))
      .join("/");
  }, [draftRows]);

  async function checkOrder(keyToCheck) {
    try {
      const res = await apiFetch(path + "/check", { key: keyToCheck });
      setCheckedResult(res);
    } catch (err) {
      setCheckedResult({ admitted: false, reasons: [err.message] });
    }
  }

  function handleTileClick(r, c) {
    const cell = draftRows[r][c];
    dispatch(selectFragment(cell.id));
    if (!swapSource) {
      setSwapSource({ r, c });
    } else {
      if (swapSource.r !== r || swapSource.c !== c) {
        const next = draftRows.map((row) => row.map((x) => ({ ...x })));
        const tmp = next[swapSource.r][swapSource.c];
        next[swapSource.r][swapSource.c] = next[r][c];
        next[r][c] = tmp;
        dispatch(setDraftRows(next));
      }
      setSwapSource(null);
    }
  }

  function toggleReverse(r, c) {
    const cell = draftRows[r][c];
    const frag = activeCol.fragments.find((x) => x.id === cell.id);
    if (!frag?.turn) return;
    const next = draftRows.map((row) => row.map((x) => ({ ...x })));
    next[r][c].reverse = !next[r][c].reverse;
    dispatch(setDraftRows(next));
  }

  const fragMap = useMemo(
    () => new Map(activeCol.fragments.map((x) => [x.id, x])),
    [activeCol],
  );

  const inspectedFrag = selectedFragment ? fragMap.get(selectedFragment) : null;
  const constrainingCards = inspectedFrag
    ? activeCol.cards.filter(
        (c) => c.a === inspectedFrag.id || c.b === inspectedFrag.id,
      )
    : [];
  const constrainingTests = inspectedFrag
    ? activeCol.tests.filter(
        (t) => t.a === inspectedFrag.id || t.b === inspectedFrag.id,
      )
    : [];

  const choices = useMemo(
    () =>
      Array.from(
        new Set(
          [...(f.candidates || []).map((t) => t.key), f.contrast].filter(
            Boolean,
          ),
        ),
      ),
    [f],
  );

  const activeCandidate =
    (f.candidates || []).find(
      (c) => c.key === (selectedCandidate || choices[0]),
    ) || f.candidates?.[0];

  const effectiveAllowance = whatIfAllowance ?? activeCol.allowance;

  return (
    <>
      <FindingBanner />
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Reading Table (Interactive Draft)</h2>
          <p className="small text-muted">
            Click two strips to exchange them, or use Reverse (↻) on turnable
            strips. Your draft is preserved if a check is rejected.
          </p>
          {draftRows && (
            <div className="paper" aria-label="Interactive Dawn and Dusk rows">
              {["Dawn", "Dusk"].map((label, r) => (
                <div key={label} className="mb-3">
                  <small>{label} Row</small>
                  <div className="d-flex flex-wrap gap-2 mt-1">
                    {draftRows[r].map((cell, c) => {
                      const frag = fragMap.get(cell.id);
                      const left = frag
                        ? frag.marks[cell.reverse ? 1 : 0]
                        : "?";
                      const right = frag
                        ? frag.marks[cell.reverse ? 0 : 1]
                        : "?";
                      const isSwap =
                        swapSource && swapSource.r === r && swapSource.c === c;
                      return (
                        <div
                          key={`${r}-${c}`}
                          className={`p-2 border rounded ${isSwap ? "border-danger bg-warning-subtle" : "bg-white"}`}
                        >
                          <button
                            type="button"
                            className="btn btn-sm btn-link p-0 text-start text-decoration-none"
                            aria-label={`${label} column ${c}: ${cell.id} ${frag?.words || ""}`}
                            onClick={() => handleTileClick(r, c)}
                          >
                            <div>
                              <small>
                                {cell.id}
                                {cell.reverse ? "-" : "+"} [{left}|{right}]
                              </small>
                            </div>
                            <strong>{frag?.words || cell.id}</strong>
                          </button>
                          {frag?.turn && (
                            <div>
                              <button
                                type="button"
                                className="mt-1 py-0 px-1"
                                onClick={() => toggleReverse(r, c)}
                                aria-label={`Reverse fragment ${cell.id}`}
                              >
                                ↻ Reverse
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="mt-2">
                <small>Text equivalent:</small>{" "}
                <code aria-live="polite">{draftKey}</code>
              </div>
              <div className="mt-2 d-flex flex-wrap gap-2">
                <button type="button" onClick={() => checkOrder(draftKey)}>
                  Check manual draft
                </button>
                {activeCandidate?.names && (
                  <button
                    type="button"
                    onClick={() => setDraftFromNames(activeCandidate.names)}
                  >
                    Load selected candidate into draft
                  </button>
                )}
              </div>
            </div>
          )}

          {checkedResult && (
            <div
              className={`alert ${checkedResult.admitted ? "alert-success" : "alert-danger"}`}
              role="status"
            >
              <strong>
                {checkedResult.admitted
                  ? "Admitted reconstruction"
                  : "Rejected reconstruction"}
              </strong>
              {checkedResult.reasons?.length > 0 && (
                <ul className="mb-0 mt-1">
                  {checkedResult.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {choices.length > 0 && (
            <div className="mt-3">
              <h3>Candidates &amp; Opposing Readings</h3>
              <label>
                Candidate
                <select
                  value={selectedCandidate}
                  onChange={(e) => setSelectedCandidate(e.target.value)}
                >
                  <option value="">Top ranked ({choices[0]})</option>
                  {choices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {activeCandidate && (
                <div className="paper">
                  <small>
                    {activeCandidate.denied ? "Denial" : "Affirmation"} · Score{" "}
                    {activeCandidate.score.toFixed(4)}
                  </small>
                  <p className="mb-1">
                    <b>Dawn:</b> {activeCandidate.lines[0]}
                  </p>
                  <p className="mb-1">
                    <b>Dusk:</b> {activeCandidate.lines[1]}
                  </p>
                  <small>Disagreeing cards by box:</small>
                  {Object.keys(activeCandidate.disagreeingByBox || {})
                    .length === 0 ? (
                    <p className="mb-0">No disputed boxes.</p>
                  ) : (
                    Object.entries(activeCandidate.disagreeingByBox).map(
                      ([box, cards]) => (
                        <div key={box}>
                          <b>Box {box}:</b>{" "}
                          {cards.map((c) => fact(c)).join("; ")}
                        </div>
                      ),
                    )
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  dispatch(setPinnedKey(selectedCandidate || choices[0]))
                }
              >
                Pin reading
              </button>
              {pinnedKey && (
                <p className="mt-2">
                  Pinned: <code>{pinnedKey}</code>
                </p>
              )}
            </div>
          )}

          {f.strongestDenial && f.strongestAffirmation && (
            <div className="paper mt-3">
              <h3>Opposing Readings Side-by-Side</h3>
              <div className="row g-3">
                <div className="col-md-6">
                  <small>Strongest Denial</small>
                  <p>
                    <code>{f.strongestDenial.key}</code>
                  </p>
                  <p>{f.strongestDenial.lines[0]}</p>
                  <p>{f.strongestDenial.lines[1]}</p>
                </div>
                <div className="col-md-6">
                  <small>Strongest Affirmation</small>
                  <p>
                    <code>{f.strongestAffirmation.key}</code>
                  </p>
                  <p>{f.strongestAffirmation.lines[0]}</p>
                  <p>{f.strongestAffirmation.lines[1]}</p>
                </div>
              </div>
              {f.changedPositions?.length > 0 && (
                <div>
                  <small>Changed Positions (marked with ⇄ [CHANGED]):</small>
                  <ul>
                    {f.changedPositions.map((cp, idx) => (
                      <li key={idx}>
                        ⇄ [CHANGED] {cp.row === 0 ? "Dawn" : "Dusk"} col{" "}
                        {cp.col}:{" "}
                        <b>
                          {cp.denial.id}
                          {cp.denial.reverse ? "-" : "+"} ({cp.denial.words})
                        </b>{" "}
                        vs{" "}
                        <b>
                          {cp.affirmation.id}
                          {cp.affirmation.reverse ? "-" : "+"} (
                          {cp.affirmation.words})
                        </b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="col-lg-5">
          <h2>Fragment Tray &amp; Inspector</h2>
          {inspectedFrag && (
            <div className="paper">
              <small>Selected Fragment: {inspectedFrag.id}</small>
              <p className="mb-1">
                <b>Words:</b> {inspectedFrag.words} · <b>Marks:</b>{" "}
                <code>{inspectedFrag.marks}</code> · <b>Slots:</b>{" "}
                {inspectedFrag.slots.join(", ")}
              </p>
              <p className="mb-1">
                <b>Constraining Cards:</b>{" "}
                {constrainingCards.length
                  ? constrainingCards
                      .map(
                        (c) =>
                          `[${c.box}] ${fact(c)} (${c.yes ? "yes" : "no"})`,
                      )
                      .join("; ")
                  : "None"}
              </p>
              <p className="mb-0">
                <b>Inspections:</b>{" "}
                {constrainingTests.length
                  ? constrainingTests
                      .map((t) => `${t.id}: ${fact(t)}`)
                      .join("; ")
                  : "None"}
              </p>
            </div>
          )}

          <div className="tray">
            {activeCol.fragments.map((t) => (
              <div key={t.id}>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0 text-start text-decoration-none"
                  onClick={() => dispatch(selectFragment(t.id))}
                >
                  <small>
                    {t.id} / {t.marks} {t.turn ? "↻" : ""}
                  </small>
                  <span>{t.words}</span>
                </button>
              </div>
            ))}
          </div>

          <div className="paper mt-3">
            <small>Temporary Allowance What-If (Read-Only Draft)</small>
            <label>
              Simulated box allowance: {effectiveAllowance} (Official:{" "}
              {activeCol.allowance})
              <input
                type="range"
                min={0}
                max={3}
                value={effectiveAllowance}
                onChange={(e) =>
                  dispatch(setWhatIfAllowance(Number(e.target.value)))
                }
              />
            </label>
            <p className="small mb-0">
              Official archive allowance remains {activeCol.allowance}. Changing
              this preview never mutates the folio.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
