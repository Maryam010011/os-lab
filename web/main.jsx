import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider, useDispatch, useSelector } from "react-redux";
import {
  HashRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";
import { apiFetch } from "./api";
import { Inspections } from "./components/Inspections";
import { Journal } from "./components/Journal";
import { Login } from "./components/Login";
import { Table } from "./components/Table";
import { FolioContext } from "./context/FolioContext";
import { useFolio } from "./hooks/useFolio";
import { clearPrivateState, setStatus, store } from "./store";

function Workspace({ role, onLogout }) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const rawV = searchParams.get("v");
  const pinnedVersion =
    rawV !== null && /^\d+$/.test(rawV) ? Number(rawV) : null;

  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { status, statusMessage } = useSelector((s) => s.draft);

  const [collection, setCollection] = useState(null);
  const { folio, events, error, refresh } = useFolio(id, pinnedVersion);

  useEffect(() => {
    apiFetch("api/collection")
      .then(setCollection)
      .catch((err) => {
        if (err.status === 401) {
          dispatch(
            setStatus({ status: "expired", message: "Session expired" }),
          );
        }
      });
  }, []);

  async function send(command) {
    if (!folio) return;
    dispatch(setStatus({ status: "pending", message: "Submitting decision…" }));
    try {
      await apiFetch(`api/folio/${id}`, {
        ...command,
        version: folio.version,
        key: crypto.randomUUID(),
      });
      dispatch(setStatus({ status: "accepted", message: "Decision accepted" }));
      await refresh();
    } catch (err) {
      if (err.status === 401) {
        dispatch(setStatus({ status: "expired", message: "Session expired" }));
      } else {
        dispatch(setStatus({ status: "rejected", message: err.message }));
      }
    }
  }

  return (
    <div className="container py-3">
      <header>
        <div>
          <small>
            ROYAL ARCHIVE · {role.toUpperCase()} ·{" "}
            <span aria-live="polite">STATUS: {status.toUpperCase()}</span>
          </small>
          <h1 className="h3 mb-0">Palimpsest</h1>
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2">
          <label className="m-0 d-flex align-items-center gap-1">
            <span>Folio:</span>
            <input
              aria-label="Folio identifier"
              defaultValue={id}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.currentTarget.value.trim()) {
                  navigate(`/folio/${e.currentTarget.value.trim()}/table`);
                }
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              sessionStorage.clear();
              dispatch(clearPrivateState());
              onLogout();
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <nav aria-label="Console navigation">
        <NavLink
          to={`/folio/${id}/table${pinnedVersion !== null ? `?v=${pinnedVersion}` : ""}`}
        >
          Reading Table
        </NavLink>
        <NavLink
          to={`/folio/${id}/inspections${pinnedVersion !== null ? `?v=${pinnedVersion}` : ""}`}
        >
          Inspections
        </NavLink>
        <NavLink
          to={`/folio/${id}/journal${pinnedVersion !== null ? `?v=${pinnedVersion}` : ""}`}
        >
          Journal
        </NavLink>
      </nav>

      {(error || statusMessage) && (
        <div
          className={`alert py-2 ${status === "rejected" || status === "expired" || status === "disconnected" ? "alert-danger" : "alert-info"}`}
          role="alert"
        >
          {error || statusMessage}
        </div>
      )}

      {!collection || !folio ? (
        <p>Loading archive…</p>
      ) : (
        <FolioContext.Provider
          value={{
            id,
            role,
            collection,
            folio,
            events,
            pinnedVersion,
            path: `api/folio/${id}`,
            send,
            refresh,
          }}
        >
          <Routes>
            <Route path="table" element={<Table />} />
            <Route path="inspections" element={<Inspections />} />
            <Route path="journal" element={<Journal />} />
            <Route path="*" element={<Navigate to="table" replace />} />
          </Routes>
        </FolioContext.Provider>
      )}
    </div>
  );
}

function AppRouter() {
  const [role, setRole] = useState(() => sessionStorage.role || "");
  const location = useLocation();

  if (!role || !sessionStorage.token) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={setRole} />} />
        <Route
          path="*"
          element={
            <Navigate
              to="/login"
              replace
              state={{ from: location.pathname + location.search }}
            />
          }
        />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route
        path="/folio/:id/*"
        element={<Workspace role={role} onLogout={() => setRole("")} />}
      />
      <Route
        path="*"
        element={<Navigate to="/folio/flood-rehearsal/table" replace />}
      />
    </Routes>
  );
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <AppRouter />
    </HashRouter>
  </Provider>,
);
