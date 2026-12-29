# Load Paperwork Desk

Live demo for a small trucking company's billing desk. Drop a load's rate confirmation, bill of lading, proof of delivery and receipts (PDFs or phone photos). An AI model reads every page, fixed rules decide whether the load is held or ready to bill, and a person approves the invoice.

- **Read:** `api/extract.js` sends each file to a vision model on Vercel AI Gateway and gets typed fields back (load number, parties, dates, linehaul, detention terms, pallets shipped and received, in and out times, receiver signature, exceptions, lumper amounts).
- **Check:** `public/app.js` runs plain rules: required documents, matching load numbers, receiver signature, shortage or damage, lumper fee backed by a receipt, detention from POD times and rate confirmation terms.
- **Hold:** a held load gets a drafted message to the driver or broker. A shortage needs a person to record the broker's decision.
- **Bill:** a clean load becomes a draft invoice that a person approves, then exports as CSV (accounting) or JSON (TMS).

Sample paperwork in `public/samples` uses fictional companies and numbers (`node scripts/make-samples.mjs public/samples` regenerates it).

## Safeguards
- Files are read in memory and never stored.
- 3 MB per file, 40 documents per visitor per hour, a daily cap per instance, and an AI Gateway spend budget on the project.
- Model: `google/gemini-3.5-flash-lite` (set `EXTRACT_MODEL` to change it). On Vercel the gateway authenticates with the project's OIDC token, so no API key is stored.
