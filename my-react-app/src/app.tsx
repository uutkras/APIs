import React, { useEffect, useState } from "react";

const API_BASE = "http://localhost:8000"; // change if needed

function useAuthToken() {
  const [token, setToken] = useState<string>(() => localStorage.getItem("auth_token") || "");
  useEffect(() => {
    if (token) localStorage.setItem("auth_token", token);
    else localStorage.removeItem("auth_token");
  }, [token]);
  return [token, setToken] as const;
}

export default function App(): JSX.Element {
  const [view, setView] = useState<"login" | "register" | "forgot" | "reset" | "profile">("login");
  const [token, setToken] = useAuthToken();
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(id);
  }, [message]);

  return (
    <div className="container">
      <header className="header">
        <h1>FastAPI Auth — Demo</h1>
        <nav className="nav">
          <button onClick={() => setView("login")}>Login</button>
          <button onClick={() => setView("register")}>Register</button>
          <button onClick={() => setView("forgot")}>Forgot</button>
          <button onClick={() => setView("profile")}>Profile</button>
        </nav>
      </header>

      {message && <div className="msg">{message}</div>}

      <main className="card">
        {view === "login" && <AuthLogin setToken={setToken} setMessage={setMessage} />}
        {view === "register" && <AuthRegister setMessage={setMessage} onRegistered={() => setView("login")} />}
        {view === "forgot" && <ForgotPassword setMessage={setMessage} onSent={() => setView("reset")} />}
        {view === "reset" && <ResetPassword setMessage={setMessage} />}
        {view === "profile" && <Profile token={token} setMessage={setMessage} onLogout={() => setToken("")} />}
      </main>

      <footer className="footer">
        API: <code>{API_BASE}</code>
      </footer>
    </div>
  );
}

/* ---------- Register ---------- */
function AuthRegister({ setMessage, onRegistered }: { setMessage: (m: string) => void; onRegistered?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || res.statusText || "Register failed");
      setMessage("Registered — you can login now");
      setEmail("");
      setPassword("");
      onRegistered && onRegistered();
    } catch (err: any) {
      console.error(err);
      setMessage(err.message || "Register error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="form">
      <label>Email</label>
      <input value={email} onChange={(e) => setEmail(e.target.value)} required />
      <label>Password</label>
      <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required />
      <button disabled={loading}>{loading ? "Registering..." : "Register"}</button>
    </form>
  );
}

/* ---------- Login ---------- */
function AuthLogin({ setToken, setMessage }: { setToken: (t: string) => void; setMessage: (m: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const form = new URLSearchParams();
      form.append("username", email);
      form.append("password", password);

      const res = await fetch(`${API_BASE}/token`, {
        method: "POST",
        body: form,
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        credentials: "omit",
      });

      // If server returns 401, fetch won't throw; check res.ok
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        console.warn("Login failed response:", json);
        throw new Error(json?.detail || "Invalid credentials");
      }
      if (!json?.access_token) throw new Error("No token in response");
      setToken(json.access_token);
      setMessage("Logged in");
      setEmail("");
      setPassword("");
    } catch (err: any) {
      console.error(err);
      setMessage(err.message || "Login error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="form">
      <label>Email</label>
      <input value={email} onChange={(e) => setEmail(e.target.value)} required />
      <label>Password</label>
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      <button disabled={loading}>{loading ? "Logging in..." : "Login"}</button>
    </form>
  );
}

/* ---------- Forgot Password ---------- */
function ForgotPassword({ setMessage, onSent }: { setMessage: (m: string) => void; onSent?: () => void }) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = await res.json().catch(() => null);
      setMessage(json?.msg || "If that email exists, an email was sent");
      // In hackathon backend we sometimes return reset_token_for_dev; show console:
      if (json?.reset_token_for_dev) console.info("DEV reset token:", json.reset_token_for_dev);
      onSent && onSent();
    } catch (err: any) {
      console.error(err);
      setMessage("Error sending reset link");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="form">
      <label>Email</label>
      <input value={email} onChange={(e) => setEmail(e.target.value)} required />
      <button disabled={loading}>{loading ? "Sending..." : "Send reset link"}</button>
    </form>
  );
}

/* ---------- Reset Password ---------- */
function ResetPassword({ setMessage }: { setMessage: (m: string) => void }) {
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || "Reset failed");
      setMessage(json?.msg || "Password reset successful");
      setToken("");
      setNewPassword("");
    } catch (err: any) {
      console.error(err);
      setMessage(err.message || "Reset error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="form">
      <label>Reset Token</label>
      <input value={token} onChange={(e) => setToken(e.target.value)} required />
      <label>New password</label>
      <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
      <button disabled={loading}>{loading ? "Resetting..." : "Reset password"}</button>
    </form>
  );
}

/* ---------- Profile ---------- */
function Profile({ token, setMessage, onLogout }: { token: string; setMessage: (m: string) => void; onLogout: () => void }) {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  async function fetchProfile() {
    if (!token) return setMessage("Not logged in");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/me`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || "Failed to fetch profile");
      setProfile(json);
    } catch (err: any) {
      console.error(err);
      setMessage(err.message || "Profile error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) fetchProfile();
  }, [token]);

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button onClick={onLogout}>Logout</button>
        <button onClick={fetchProfile}>Refresh</button>
      </div>
      {loading && <div>Loading...</div>}
      {profile ? (
        <div className="profile">
          <div><strong>ID:</strong> {profile.id}</div>
          <div><strong>Email:</strong> {profile.email}</div>
          <div><strong>Active:</strong> {String(profile.is_active)}</div>
        </div>
      ) : (
        <div>No profile loaded</div>
      )}
    </div>
  );
}
