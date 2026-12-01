import React, { useState, useMemo } from "react";
import { Lock, Mail, User, Building2, LogIn, ShieldCheck, AlertCircle, Eye, EyeOff, Check, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import SafeInput from "./SafeInput";
import { validateFieldByType } from "../../../shared/inputPolicy.js";

function evaluatePasswordRules(pwd = "", name = "", email = "") {
  const emailPrefix = String(email || "").split("@")[0].toLowerCase().trim();
  const nameTokens = String(name || "").toLowerCase().split(/[\s'-]+/).filter(t => t.length >= 3);
  const lower = String(pwd).toLowerCase();
  const containsPersonal =
    (emailPrefix.length >= 3 && lower.includes(emailPrefix)) ||
    nameTokens.some(t => lower.includes(t));

  const rules = [
    { id: "len", label: "8 to 64 characters", ok: pwd.length >= 8 && pwd.length <= 64 },
    { id: "trim", label: "No leading/trailing spaces", ok: pwd.length > 0 && pwd === pwd.trim() },
    { id: "upper", label: "At least 1 uppercase letter", ok: /[A-Z]/.test(pwd) },
    { id: "lower", label: "At least 1 lowercase letter", ok: /[a-z]/.test(pwd) },
    { id: "digit", label: "At least 1 digit", ok: /\d/.test(pwd) },
    { id: "special", label: "At least 1 special character", ok: /[^A-Za-z0-9\s]/.test(pwd) },
    { id: "personal", label: "Does not contain your name/email", ok: pwd.length > 0 && !containsPersonal }
  ];
  const score = rules.filter(r => r.ok).length;
  return { rules, score, allValid: score === rules.length };
}

export default function AuthScreen() {
  const { login, register, loginWithGoogle, authError, setAuthError } = useAuth();
  const [mode, setMode] = useState("login"); // 'login' | 'register'
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const pwdEval = useMemo(() => evaluatePasswordRules(password, name, email), [password, name, email]);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAuthError("");
    const emailCheck = validateFieldByType("email", email, { required: true });
    if (!emailCheck.ok) {
      setAuthError(emailCheck.error);
      return;
    }
    if (mode === "register") {
      const nameCheck = validateFieldByType("name", name, { required: true });
      if (!nameCheck.ok) {
        setAuthError(nameCheck.error);
        return;
      }
      if (organizationName.trim()) {
        const orgCheck = validateFieldByType("label", organizationName, { required: false });
        if (!orgCheck.ok) {
          setAuthError(orgCheck.error);
          return;
        }
      }
      if (!pwdEval.allValid) {
        setAuthError("Please satisfy all password security rules before registering.");
        return;
      }
      if (!passwordsMatch) {
        setAuthError("Passwords do not match.");
        return;
      }
    }
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register({
          name: name.trim(),
          organizationName: organizationName.trim() || undefined,
          email: email.trim(),
          password,
          confirmPassword
        });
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

  const strengthPct = Math.round((pwdEval.score / pwdEval.rules.length) * 100);
  const strengthColor = pwdEval.score >= 7 ? "#22c55e" : pwdEval.score >= 4 ? "#f59e0b" : "#ef4444";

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
        maxWidth: "450px",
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
          <div role="alert" style={{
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
                  <SafeInput
                    policyType="name"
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
                  <SafeInput
                    policyType="label"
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
              <SafeInput
                policyType="email"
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
              <SafeInput
                policyType="password"
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="form-input"
                style={{ paddingLeft: "36px", paddingRight: "38px", width: "100%" }}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(v => !v)}
                style={{
                  position: "absolute",
                  right: "10px",
                  top: "9px",
                  zIndex: 2,
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "var(--text-muted, #94a3b8)",
                  padding: "2px"
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {mode === "register" && (
            <>
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--text-muted, #94a3b8)", marginBottom: "6px" }}>
                  Confirm Password
                </label>
                <div style={{ position: "relative" }}>
                  <Lock size={15} style={{ position: "absolute", left: "12px", top: "11px", color: "var(--text-dim, #64748b)" }} />
                  <SafeInput
                    policyType="password"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="form-input"
                    style={{ paddingLeft: "36px", paddingRight: "38px", width: "100%" }}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                    onClick={() => setShowConfirmPassword(v => !v)}
                    style={{
                      position: "absolute",
                      right: "10px",
                      top: "9px",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      color: "var(--text-muted, #94a3b8)",
                      padding: "2px"
                    }}
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div style={{
                padding: "10px 12px",
                borderRadius: "8px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "6px", color: "var(--text-muted, #94a3b8)" }}>
                  <span>Password strength</span>
                  <span style={{ color: strengthColor, fontWeight: 600 }}>{strengthPct}%</span>
                </div>
                <div style={{ height: "5px", borderRadius: "999px", background: "rgba(255,255,255,0.08)", overflow: "hidden", marginBottom: "8px" }}>
                  <div style={{ width: `${strengthPct}%`, height: "100%", background: strengthColor, transition: "width 180ms ease" }} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 8px" }}>
                  {pwdEval.rules.map(r => (
                    <div key={r.id} style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11px", color: r.ok ? "#86efac" : "var(--text-dim, #64748b)" }}>
                      {r.ok ? <Check size={12} /> : <X size={12} />}
                      <span>{r.label}</span>
                    </div>
                  ))}
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11px", color: passwordsMatch ? "#86efac" : "var(--text-dim, #64748b)" }}>
                    {passwordsMatch ? <Check size={12} /> : <X size={12} />}
                    <span>Passwords match</span>
                  </div>
                </div>
              </div>
            </>
          )}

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
