import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { apiFetch } from "../api";

export function Login({ onLogin }) {
  const [name, setName] = useState("curator");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const target = location.state?.from || "/folio/flood-rehearsal/table";

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      const info = await apiFetch("login", { name, password });
      sessionStorage.token = info.token;
      sessionStorage.role = info.role;
      onLogin(info.role);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="container auth">
      <small>ROYAL ARCHIVE / THE TWO DEPOSITIONS</small>
      <h1>Palimpsest</h1>
      <p>One word survives. Which account did it belong to?</p>
      <form onSubmit={handleSubmit}>
        <label>
          Console
          <select value={name} onChange={(e) => setName(e.target.value)}>
            {["curator", "examiner", "historian"].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Password
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit">Sign in</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
