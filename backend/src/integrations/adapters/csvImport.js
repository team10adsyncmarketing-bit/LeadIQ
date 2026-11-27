import { processInboundLead } from "../../services/leadIngestionService.js";
import { store } from "../../store/index.js";

/**
 * CSV / Excel Batch Lead Import Adapter
 * Normalizes rows, validates contact info, and applies deduplication.
 */
export async function handleBatchLeadImport(rows, options = {}) {
  const defaultSource = options.defaultSource || "CSV Import";
  const defaultCampaign = options.defaultCampaign || "Batch_Lead_List_Upload";
  const results = {
    totalRows: rows.length,
    importedCount: 0,
    skippedDuplicates: 0,
    errors: [],
    leads: []
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const fullName = (
        row.name || 
        row.Name || 
        row["Full Name"] || 
        `${row.firstName || row.first_name || ""} ${row.lastName || row.last_name || ""}`.trim() || 
        `Imported Contact #${i + 1}`
      );

      const email = (row.email || row.Email || "").trim().toLowerCase();
      const phone = (row.phone || row.Phone || row.mobile || "").trim();

      if (!email && !phone) {
        results.errors.push({ row: i + 1, error: "Row missing both email and phone number" });
        continue;
      }

      const externalLeadId = row.id || row.lead_id || `csv_row_${i + 1}_${Date.now()}`;

      const normalized = {
        full_name: fullName,
        email,
        phone,
        company: row.company || row.Company || "Direct Inbound",
        job_title: row.title || row.job_title || row["Job Title"] || "",
        city: row.city || row.City || "Direct Import",
        source: row.source || row.Source || defaultSource,
        source_platform: "csv",
        external_lead_id: externalLeadId,
        campaign_name: row.campaign || row.Campaign || defaultCampaign,
        status: "New",
        priority: row.priority || "Medium",
        value: Number(row.value || row.budget) || 12000,
        tags: ["CSV Import", defaultCampaign],
        isTest: Boolean(options.isTest)
      };

      const outcome = await processInboundLead({
        provider: "csv",
        deliveryId: `csv_deliv_${externalLeadId}`,
        externalLeadId,
        rawPayload: row,
        normalizedData: normalized,
        isTest: normalized.isTest
      });

      if (outcome.duplicate) {
        results.skippedDuplicates++;
      } else {
        results.importedCount++;
        results.leads.push(outcome.lead);
      }
    } catch (err) {
      results.errors.push({ row: i + 1, error: err.message });
    }
  }

  return results;
}
