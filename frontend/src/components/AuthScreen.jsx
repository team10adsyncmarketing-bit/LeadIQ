import React, { useState } from "react";
import { Lock, Mail, User, Building2, LogIn, ShieldCheck, AlertCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function AuthScreen() {
  const { login, register, loginWithGoogle, authError, setAuthError } = useAuth();
  const [mode, setMode] = useState("login"); // 'login' | 'register'
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register({ name, organizationName: organizationName || undefined, email, password });
      }
    } catch {
      // authError state is populated by context
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoEmail) => {
    setSubmitting(true);
    try {
      await login(demoEmail, "LeadIQ@2026");
    } catch {
      // handled in context
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch {
      setSubmitting(false);
    }
  };

  return (
    <div style={{
      minHeight: "100vh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px",
      background: "radial-gradient(circle at top right, rgba(99, 102, 241, 0.16), transparent 45%), var(--bg-dark, #0b1020)"
    }}>
      <div style={{
        width: "100%",
        maxWidth: "430px",
        background: "rgba(18, 24, 43, 0.92)",
        border: "1px solid var(--border-medium, rgba(255,255,255,0.12))",
        borderRadius: "16px",
        padding: "32px",
        boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)"
      }}>
        <div style={{ textAlign: "center", marginBottom: "24px" }}>
          <div style={{
            width: "44px",
            height: "44px",
            borderRadius: "12px",
            background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "12px"
          }}>
            <ShieldCheck size={22} color="#fff" />
          </div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "#fff" }}>
            LeadFlow CRM
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: "13px", color: "var(--text-muted, #94a3b8)" }}>
            {mode === "login"
              ? "Sign in to your organization workspace"
              : "Create a new multi-tenant workspace"}
          </p>
        </div>

        <div style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "6px",
          background: "rgba(255, 255, 255, 0.04)",
          padding: "4px",
          borderRadius: "10px",
          marginBottom: "20px"
        }}>
          <button
            type="button"
            onClick={() => { setMode("login"); setAuthError(""); }}
            style={{
              padding: "8px",
              borderRadius: "8px",
              border: "none",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "13px",
              background: mode === "login" ? "var(--primary-500, #6366f1)" : "transparent",
              color: mode === "login" ? "#fff" : "var(--text-muted, #94a3b8)"
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode("register"); setAuthError(""); }}
            style={{
              padding: "8px",
              borderRadius: "8px",
              border: "none",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "13px",
              background: mode === "register" ? "var(--primary-500, #6366f1)" : "transparent",
              color: mode === "register" ? "#fff" : "var(--text-muted, #94a3b8)"
            }}
          >
            Create Workspace
          </button>
        </div>

        {authError && (
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "10px 12px",
            marginBottom: "16px",
            borderRadius: "8px",
            background: "rgba(239, 68, 68, 0.14)",
            border: "1px solid rgba(239, 68, 68, 0.35)",
            color: "#fca5a5",
            fontSize: "12.5px"
          }}>
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{authError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {mode === "register" && (
            <>
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--text-muted, #94a3b8)", marginBottom: "6px" }}>
                  Full Name (letters, spaces, underscores)
                </label>
                <div style={{ position: "relative" }}>
                  <User size={15} style={{ position: "absolute", left: "12px", top: "11px", color: "var(--text-dim, #64748b)" }} />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Sharma"
                    className="form-input"
                    style={{ paddingLeft: "36px", width: "100%" }}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--text-muted, #94a3b8)", marginBottom: "6px" }}>
                  Organization Name
                </label>
                <div style={{ position: "relative" }}>
                  <Building2 size={15} style={{ position: "absolute", left: "12px", top: "11px", color: "var(--text-dim, #64748b)" }} />
                  <input
                    type="text"
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    placeholder="Acme Solar Solutions"
                    className="form-input"
                    style={{ paddingLeft: "36px", width: "100%" }}
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label style={{ display: "block", fontSize: "12px", color: "var(--text-muted, #94a3b8)", marginBottom: "6px" }}>
              Work Email
            </label>
            <div style={{ position: "relative" }}>
              <Mail size={15} style={{ position: "absolute", left: "12px", top: "11px", color: "var(--text-dim, #64748b)" }} />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@leadiq.in"
                className="form-input"
                style={{ paddingLeft: "36px", width: "100%" }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", color: "var(--text-muted, #94a3b8)", marginBottom: "6px" }}>
              Password
            </label>
            <div style={{ position: "relative" }}>
              <Lock size={15} style={{ position: "absolute", left: "12px", top: "11px", color: "var(--text-dim, #64748b)" }} />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="form-input"
                style={{ paddingLeft: "36px", width: "100%" }}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary"
            style={{ width: "100%", justifyContent: "center", padding: "10px", marginTop: "4px" }}
          >
            <LogIn size={16} />
            {submitting ? "Authenticating..." : (mode === "login" ? "Sign In" : "Create Account")}
          </button>
        </form>

        <div style={{ display: "flex", alignItems: "center", gap: "10px", margin: "18px 0" }}>
          <div style={{ flex: 1, height: "1px", background: "rgba(255,255,255,0.08)" }} />
          <span style={{ fontSize: "11px", color: "var(--text-dim, #64748b)", textTransform: "uppercase" }}>or</span>
          <div style={{ flex: 1, height: "1px", background: "rgba(255,255,255,0.08)" }} />
        </div>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={submitting}
          className="btn btn-secondary"
          style={{ width: "100%", justifyContent: "center", padding: "10px" }}
        >
          Continue with Google
        </button>

        {mode === "login" && (
          <div style={{
            marginTop: "20px",
            paddingTop: "16px",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            display: "flex",
            flexDirection: "column",
            gap: "8px"
          }}>
            <span style={{ fontSize: "11px", color: "var(--text-dim, #64748b)", textAlign: "center" }}>
              Demo Workspace Quick Sign-In
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDemoLogin("admin@leadiq.in")}
                className="btn btn-secondary"
                style={{ flex: 1, justifyContent: "center", fontSize: "12px", padding: "7px 10px" }}
              >
                Demo Admin
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDemoLogin("vikram.singh@leadiq.in")}
                className="btn btn-secondary"
                style={{ flex: 1, justifyContent: "center", fontSize: "12px", padding: "7px 10px" }}
              >
                Demo Sales Rep
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
