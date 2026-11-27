import React, { useState } from "react";
import { X, UploadCloud, FileSpreadsheet, CheckCircle2, AlertCircle, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function BulkImportModal({ onClose, onImportCompleted }) {
  const { currentUser } = useAuth();
  const { addToast } = useSocket();

  const [autoAssign, setAutoAssign] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [previewData, setPreviewData] = useState([
    { name: "Carlos Mendoza", company: "AeroDynamics Corp", email: "carlos@aerodynamics.mx", phone: "+52 55 1234 5678", source: "Excel Upload", priority: "High", value: 34000 },
    { name: "Hannah Schmidt", company: "Berlin Solar Systems", email: "hannah@berlinsolar.de", phone: "+49 30 98765432", source: "Excel Upload", priority: "Medium", value: 21000 },
    { name: "Kenji Sato", company: "Nippon Cyber Systems", email: "ksato@nipponcyber.jp", phone: "+81 3 5555 0142", source: "Excel Upload", priority: "High", value: 48000 },
    { name: "Zara O'Sullivan", company: "Dublin FinTech Ventures", email: "zara@dublinfintech.ie", phone: "+353 1 496 0000", source: "Excel Upload", priority: "High", value: 19500 },
    { name: "Viktor Ivanov", company: "Nordic Timber & Trade", email: "viktor@nordictimber.fi", phone: "+358 9 123 4567", source: "Excel Upload", priority: "Low", value: 9000 }
  ]);

  const handleExecuteImport = async () => {
    setIsUploading(true);
    try {
      const res = await fetch("/api/leads/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leads: previewData,
          autoAssignToTeam: autoAssign,
          actorUser: currentUser
        })
      });

      const json = await res.json();
      if (json.success) {
        addToast({
          type: "success",
          title: "Batch Ingestion Finished",
          message: `Successfully imported ${json.importedCount} leads (${json.skippedDuplicates} duplicates filtered).`
        });
        if (onImportCompleted) onImportCompleted();
        onClose();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "680px", padding: "28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{
              width: "38px",
              height: "38px",
              borderRadius: "10px",
              background: "rgba(16, 185, 129, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}>
              <UploadCloud size={20} color="var(--success)" />
            </div>
            <div>
              <h3 style={{ fontSize: "18px", color: "#fff" }}>Bulk Lead Import (CSV / Excel)</h3>
              <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>Batch upload leads with automatic deduplication</p>
            </div>
          </div>
          <button className="btn-icon btn-secondary" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* File Drag & Drop Simulation */}
        <div style={{
          border: "2px dashed var(--border-medium)",
          borderRadius: "var(--radius-lg)",
          padding: "24px",
          textAlign: "center",
          background: "rgba(255, 255, 255, 0.015)",
          marginBottom: "20px"
        }}>
          <FileSpreadsheet size={32} color="var(--primary-400)" style={{ margin: "0 auto 8px" }} />
          <div style={{ fontSize: "14px", fontWeight: 600, color: "#fff", marginBottom: "4px" }}>
            Ready to import pre-validated batch
          </div>
          <div style={{ fontSize: "12px", color: "var(--text-dim)" }}>
            Found <strong>{previewData.length} leads</strong> prepared for ingestion
          </div>
        </div>

        {/* Preview Table */}
        <div style={{ marginBottom: "20px" }}>
          <div style={{ fontSize: "12px", color: "var(--text-dim)", textTransform: "uppercase", fontWeight: 700, marginBottom: "8px" }}>
            Data Preview (Top Records)
          </div>
          <div style={{ maxHeight: "200px", overflowY: "auto", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)" }}>
            <table className="data-table" style={{ fontSize: "12.5px" }}>
              <thead>
                <tr>
                  <th>Lead Name</th>
                  <th>Company</th>
                  <th>Contact</th>
                  <th>Est. Value</th>
                  <th>Priority</th>
                </tr>
              </thead>
              <tbody>
                {previewData.map((row, idx) => (
                  <tr key={idx}>
                    <td style={{ fontWeight: 600 }}>{row.name}</td>
                    <td>{row.company}</td>
                    <td>{row.phone}</td>
                    <td style={{ color: "#34d399", fontWeight: 600 }}>${row.value.toLocaleString()}</td>
                    <td>
                      <span className={`badge priority-${row.priority.toLowerCase()}`} style={{ fontSize: "10.5px" }}>
                        {row.priority}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Options */}
        <div style={{
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid var(--border-subtle)",
          borderRadius: "var(--radius-md)",
          padding: "12px 16px",
          marginBottom: "20px",
          display: "flex",
          alignItems: "center",
          gap: "10px"
        }}>
          <input
            type="checkbox"
            id="bulk-auto-assign"
            checked={autoAssign}
            onChange={(e) => setAutoAssign(e.target.checked)}
            style={{ width: "18px", height: "18px", cursor: "pointer", accentColor: "var(--primary-400)" }}
          />
          <label htmlFor="bulk-auto-assign" style={{ fontSize: "13px", color: "var(--text-main)", cursor: "pointer" }}>
            <strong>Distribute Leads Across Team Members</strong>
            <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
              Automatically assigns leads to active sales reps via workload balancing upon intake.
            </div>
          </label>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button 
            type="button" 
            id="btn-confirm-bulk-import" 
            className="btn btn-emerald" 
            onClick={handleExecuteImport}
            disabled={isUploading}
          >
            <CheckCircle2 size={16} />
            <span>{isUploading ? "Importing Records..." : `Import ${previewData.length} Leads`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
