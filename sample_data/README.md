# Synthetic UAE Sample Documents

All files in `sample_data/uae_documents/` are **100% synthetic demonstration fixtures** created for MOBILITYOS UAE Release 1.7 OCR extraction, mismatch flagging, and compliance testing. No real personal data, Emirates IDs, TRNs, or licence numbers are used.

| File | Document Type | Exact Path | Demonstrates |
| --- | --- | --- | --- |
| `01_vendor_invoice_afparts_valid.pdf` | `vendor_invoice` | `sample_data/uae_documents/01_vendor_invoice_afparts_valid.pdf` | Valid vendor invoice with 15-digit UAE TRN and exact 5% VAT matching PO-2026-0412. |
| `02_vendor_invoice_shj_valid.txt` | `vendor_invoice` | `sample_data/uae_documents/02_vendor_invoice_shj_valid.txt` | Bilingual Arabic/English vendor tax invoice for ANAT Sharjah workshop matching PO-2026-0415. |
| `03_vendor_invoice_auh_valid.pdf` | `vendor_invoice` | `sample_data/uae_documents/03_vendor_invoice_auh_valid.pdf` | Valid Abu Dhabi leasing vendor invoice with 5% VAT and TRN. |
| `04_vendor_invoice_mismatch_total.txt` | `vendor_invoice` | `sample_data/uae_documents/04_vendor_invoice_mismatch_total.txt` | Deliberate PO-vs-invoice total mismatch against PO-2026-0412 (triggers mismatch_flagged). |
| `05_vendor_invoice_missing_trn.txt` | `vendor_invoice` | `sample_data/uae_documents/05_vendor_invoice_missing_trn.txt` | Deliberate non-compliant invoice missing TRN and VAT line (triggers needs_review). |
| `06_purchase_order_anpm.txt` | `purchase_order` | `sample_data/uae_documents/06_purchase_order_anpm.txt` | Bilingual purchase order PO-ANPM-2026-1001 for DXB-HQ. |
| `07_purchase_order_anfl.pdf` | `purchase_order` | `sample_data/uae_documents/07_purchase_order_anfl.pdf` | ANFL Mussafah heavy tyre purchase order PDF. |
| `08_purchase_order_anat.txt` | `purchase_order` | `sample_data/uae_documents/08_purchase_order_anat.txt` | ANAT Sharjah workshop purchase order. |
| `09_trade_licence_ded_dubai.pdf` | `trade_licence` | `sample_data/uae_documents/09_trade_licence_ded_dubai.pdf` | Valid Dubai DED commercial trade licence with TRN and expiry. |
| `10_trade_licence_sharjah.txt` | `trade_licence` | `sample_data/uae_documents/10_trade_licence_sharjah.txt` | Bilingual Sharjah SEDD trade licence. |
| `11_trade_licence_ajman_expired.txt` | `trade_licence` | `sample_data/uae_documents/11_trade_licence_ajman_expired.txt` | Deliberate expired Ajman trade licence (2025-11-01) for compliance warning testing. |
| `12_emirates_id_emirati_valid.txt` | `emirates_id` | `sample_data/uae_documents/12_emirates_id_emirati_valid.txt` | Synthetic bilingual Emirates ID card for Emirati Fleet Director. |
| `13_emirates_id_expat_expiring.pdf` | `emirates_id` | `sample_data/uae_documents/13_emirates_id_expat_expiring.pdf` | Synthetic Emirates ID expiring within 30 days. |
| `14_residence_visa_uae_valid.txt` | `employment_doc` | `sample_data/uae_documents/14_residence_visa_uae_valid.txt` | Bilingual UAE employment residence visa for Abu Dhabi coordinator. |
| `15_vehicle_mulkiya_dxb.pdf` | `mulkiya` | `sample_data/uae_documents/15_vehicle_mulkiya_dxb.pdf` | Synthetic Dubai RTA Mulkiya vehicle registration certificate. |
| `16_vehicle_mulkiya_shj_expiring.txt` | `mulkiya` | `sample_data/uae_documents/16_vehicle_mulkiya_shj_expiring.txt` | Bilingual Sharjah Mulkiya expiring soon (triggers renewal notification). |
| `17_motor_insurance_comprehensive.pdf` | `insurance` | `sample_data/uae_documents/17_motor_insurance_comprehensive.pdf` | Synthetic UAE comprehensive motor insurance certificate (note: missing policy regex tests missing field too if applicable). |
| `18_rental_agreement_corporate.pdf` | `rental_agreement` | `sample_data/uae_documents/18_rental_agreement_corporate.pdf` | Synthetic UAE corporate rental agreement with TRNs and 5% VAT. |
| `19_salik_toll_statement_dxb.txt` | `vendor_invoice` | `sample_data/uae_documents/19_salik_toll_statement_dxb.txt` | Bilingual Dubai Salik toll statement notice for fleet pass-through billing. |
| `20_rta_traffic_fine_notice.pdf` | `mulkiya` | `sample_data/uae_documents/20_rta_traffic_fine_notice.pdf` | Synthetic UAE traffic fine notice linked to fleet unit AUH-8-90211. |
