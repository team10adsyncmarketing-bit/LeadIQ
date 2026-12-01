import React, { useState, useEffect } from "react";
import { 
  Phone, 
  PhoneOff, 
  Mic, 
  MicOff, 
  Volume2, 
  FileText, 
  CheckCircle2, 
  Clock,
  Sparkles,
  Building,
  User
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import SafeInput from "./SafeInput";

export default function CallModal({ lead, onClose, onCallLogged }) {
  const { currentUser } = useAuth();
  const { addToast } = useSocket();

  const [callState, setCallState] = useState("dialing"); // 'dialing', 'connected', 'ended'
  const [seconds, setSeconds] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [outcome, setOutcome] = useState("Connected");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Trigger per-org Exotel dialer if connected, otherwise transition simulated dialer
  useEffect(() => {
    let cancelled = false;
    if (lead?.id) {
      fetch(`/api/leads/${lead.id}/dial`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentPhone: currentUser?.phone || "" })
      })
        .then(r => r.json())
        .then(json => {
          if (!cancelled && json.dialed) {
            addToast({ type: "info", title: "Exotel Connected", message: `Bridging call to ${lead.phone}...` });
          }
        })
        .catch(() => {});
    }
    let timer;
    if (callState === "dialing") {
      timer = setTimeout(() => {
        setCallState("connected");
      }, 2500);
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [callState, lead?.id]);

  // Call duration stopwatch
  useEffect(() => {
    let interval;
    if (callState === "connected") {
      interval = setInterval(() => {
        setSeconds(prev => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [callState]);

  const formatTimer = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const handleEndCall = () => {
    setCallState("ended");
  };

  const handleSubmitLog = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/call`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duration: seconds,
          outcome,
          notes,
          recordingUrl: `https://storage.leadflow.io/recordings/${lead.id}_${Date.now()}.mp3`
        })
      });
      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Call Logged Successfully",
          message: `${outcome} call (${formatTimer(seconds)}) recorded for ${lead.name}.`
        });
        if (onCallLogged) onCallLogged(json.data);
        onClose();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const outcomes = [
    { id: "Connected", label: "Connected", color: "var(--success)" },
    { id: "Interested", label: "Interested", color: "#38bdf8" },
    { id: "Meeting Fixed", label: "Meeting Fixed", color: "#818cf8" },
    { id: "Busy", label: "Busy Line", color: "var(--warning)" },
    { id: "No Answer", label: "No Answer", color: "var(--text-muted)" },
    { id: "Wrong Number", label: "Wrong Number", color: "var(--danger)" }
  ];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div 
        className="modal-content" 
        onClick={(e) => e.stopPropagation()} 
        style={{ maxWidth: "520px", padding: "28px" }}
      >
        {/* Call Header */}
        <div style={{ textAlign: "center", marginBottom: "20px" }}>
          <div style={{
            width: "68px",
            height: "68px",
            borderRadius: "50%",
            background: callState === "connected" ? "rgba(16, 185, 129, 0.2)" : "rgba(99, 102, 241, 0.2)",
            border: `2px solid ${callState === "connected" ? "var(--success)" : "var(--primary-400)"}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 14px",
            boxShadow: `0 0 25px ${callState === "connected" ? "var(--success-glow)" : "var(--primary-glow)"}`
          }}>
            <Phone size={30} color={callState === "connected" ? "var(--success)" : "var(--primary-400)"} />
          </div>

          <h3 style={{ fontSize: "20px", color: "#fff", marginBottom: "4px" }}>
            {lead.name}
          </h3>
          <div style={{ fontSize: "13px", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
            <Building size={13} />
            <span>{lead.company}</span>
            <span>•</span>
            <span style={{ color: "#38bdf8", fontFamily: "var(--font-mono)" }}>{lead.phone}</span>
          </div>

          {/* Call Status & Timer */}
          <div style={{ marginTop: "16px" }}>
            {callState === "dialing" && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", color: "#818cf8", fontSize: "14px", fontWeight: 600 }}>
                <span className="pulse-dot" style={{ background: "var(--primary-400)" }}></span>
                <span>Connecting via Telephony Cloud...</span>
              </div>
            )}

            {callState === "connected" && (
              <div>
                <div style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--success)", fontWeight: 700 }}>
                  Call In Progress • Secure Voice Link
                </div>
                <div className="call-timer">
                  {formatTimer(seconds)}
                </div>
              </div>
            )}

            {callState === "ended" && (
              <div style={{ background: "rgba(16, 185, 129, 0.1)", padding: "8px 14px", borderRadius: "8px", border: "1px solid rgba(16, 185, 129, 0.25)", display: "inline-block" }}>
                <span style={{ fontSize: "13px", color: "#34d399", fontWeight: 600 }}>
                  Call Finished • Duration: {formatTimer(seconds)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Live Call Control Buttons */}
        {callState !== "ended" ? (
          <div style={{ display: "flex", justifyContent: "center", gap: "16px", margin: "24px 0" }}>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              style={{ width: "48px", height: "48px", borderRadius: "50%" }}
              onClick={() => setIsMuted(!isMuted)}
              title={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? <MicOff size={20} color="var(--danger)" /> : <Mic size={20} />}
            </button>

            <button
              type="button"
              id="btn-hangup-call"
              className="btn btn-icon"
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)",
                boxShadow: "0 0 20px rgba(239, 68, 68, 0.4)",
                color: "#fff"
              }}
              onClick={handleEndCall}
              title="Hang Up Call"
            >
              <PhoneOff size={24} />
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-icon"
              style={{ width: "48px", height: "48px", borderRadius: "50%" }}
              title="Audio Output"
            >
              <Volume2 size={20} />
            </button>
          </div>
        ) : null}

        {/* Wrap-up / Outcome Form (Shown during or after call) */}
        <form onSubmit={handleSubmitLog} style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "18px" }}>
          <div style={{ marginBottom: "14px" }}>
            <label className="form-label">Call Outcome / Disposition</label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
              {outcomes.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setOutcome(item.id)}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: `1px solid ${outcome === item.id ? item.color : "var(--border-subtle)"}`,
                    background: outcome === item.id ? "rgba(255, 255, 255, 0.08)" : "transparent",
                    color: outcome === item.id ? "#fff" : "var(--text-muted)",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.15s ease"
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: "18px" }}>
            <label className="form-label">Discussion Notes & Next Actions</label>
            <SafeInput
              as="textarea"
              policyType="note"
              id="call-notes-textarea"
              className="form-textarea"
              rows={3}
              placeholder="E.g. Client requested updated pricing table, scheduled follow up..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-save-call-log"
              className="btn btn-primary"
              disabled={isSubmitting}
            >
              <CheckCircle2 size={16} />
              <span>{isSubmitting ? "Saving Log..." : "Save Call Activity"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
