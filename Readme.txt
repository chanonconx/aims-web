AIMS WEB - PIPING INSPECTION DATA + CHATBOT
===========================================

1. RUN IT
---------
Live demo:  http://45.91.134.134:3200   (test accounts below)

Option A - Docker (app + PostgreSQL)
    cp .env.example .env          (add GEMINI_API_KEY for the full chatbot)
    docker compose up --build
    open http://localhost:3000    (another port: set WEB_PORT in .env)

Option B - Node.js 24 or newer (embedded database, nothing else to install)
    npm install
    npm run build
    cp .env.example .env          (add GEMINI_API_KEY for the full chatbot)
    npm start
    open http://localhost:3000

The tables, reference values and sample data (Info, CML, TP, Thickness) are loaded on the first start.
To start again from the sample data: delete the "data" folder (B), or run "docker compose down -v" (A).

Test accounts
    inspector / inspector123      can view, edit and import
    viewer    / viewer123         can only view

Development:  npm run dev:server  and  npm run dev:web  (http://localhost:5173)
Checks:       npm test            npm run typecheck
The tests that read the exam PDFs and workbook run only if those files are copied into "exam-files".


2. CHATBOT
----------
With GEMINI_API_KEY the chatbot uses Google Gemini (models: GEMINI_MODEL, default gemini-3.5-flash-lite,
gemini-3.1-flash-lite, gemini-3.8-flash: the next one answers when one is overloaded or out of quota). It can use Claude
instead: leave GEMINI_API_KEY empty and set ANTHROPIC_API_KEY (ANTHROPIC_MODEL, default claude-opus-5-6). The model reads
data only through tools that run on the live database and the uploaded files, so answers follow the current data.
Without a key, or if the AI service fails, it switches to "basic mode": fixed rules that understand questions about
lines, CMLs, test points, rankings (for example the shortest remaining life) and simple PDF look-ups. The screen shows when this mode is used.

- Switch between Thai and English with the TH / EN button in the left menu or on the sign-in page. The choice is remembered
  in the browser. The assistant answers in the language of the question.
- Press "Ask the assistant" at the bottom right of any page. Ask in Thai or English.
- PDF: press "Attach file" (or drop the file on the chat), then ask. Scanned PDFs without text are refused.
- Import: attach an .xlsx or .csv file and say what to do, for example "add the thickness data from this file".
  1) Every row is checked and shown with its result. Nothing is saved yet.
  2) Press "Import" or type "confirm" / "ยืนยัน". Valid rows are saved; rejected rows are listed with the reason.

Import file format: the same column names as the sample sheets. The dataset is recognised from the header row.
    Info       line_number + any Info columns
    CML        line_number, cml_number, cml_description
    TP         line_number, cml_number, tp_number, tp_description, note
    Thickness  line_number, cml_number, tp_number, inspection_date, actual_thickness
  - One workbook may hold several of these sheets.
  - Records are matched by line number, CML number, TP number and inspection date.
  - An empty cell means "leave the stored value as it is".
  - Dates: Excel dates, YYYY-MM-DD, or DD/MM/YYYY (Christian era).
  - line_number may be left out if the message names the line.
Example files are in "samples". Some rows in them are wrong on purpose, to show the checks.


3. ASSUMPTIONS AND DECISIONS
----------------------------
Calculation
- The four CML values are calculated from the line on every read and are not stored, so they cannot become outdated.
- Pipe size not in the OUTSIDE DIAMETER table (e.g. 20"): the system does not guess. It explains the problem, and the
  user can enter the outside diameter in the piping information. For sizes in the table, the table value is always used.
- Pipe size not in the STRUCTURAL THICKNESS table (2.5", 3.5", 5" and between 18" and 20"): the value of the next larger
  size is used, because it is the safer choice. A note is shown on the line.
- Values are shown with 2 decimals but calculated without rounding.

Corrosion rate and remaining life (extra feature, not in the exam formulas)
- Long term rate = (original thickness - latest) / years since the in-service date.
  Short term rate = (previous - latest) / years between them. The higher rate is used.
- Remaining life = (latest - required thickness) / rate. With no measurable loss it is 20 years.
  The 365-day year and the 20-year value were chosen because they reproduce the remaining life (RL) values in
  "Piping Thickness Calculation.pdf". An automated test checks this.
- "Watch" means less than 10 years remaining. This limit is our assumption (WATCH_YEARS in server/domain/calc.ts).
  Confirm it with an inspection engineer before real use.

Data
- Numbers are unique inside their parent: CML in a line, TP in a CML, one reading per TP per date.
- Inspection dates in the future or before the in-service date are refused.
- Deleting a line, CML or TP also deletes what is under it, after a confirmation that says so.
- Uploading a PDF with the same file name replaces the earlier copy. Uploaded PDFs are shared by all users.

Known limits
- Only the text of a PDF is read. Drawings, such as the bars in the RBI project timeline, are not.
- The list page loads all lines at once. This suits hundreds of lines; thousands would need paging.
- Request limits are kept in memory, so they are per server instance.


4. LIBRARIES
------------
Server: Node.js, Express, zod (validation), pg (PostgreSQL), PGlite (embedded PostgreSQL), exceljs (Excel), unpdf (PDF),
        multer (uploads), @google/genai and @anthropic-ai/sdk (chatbot)
Web:    React, Vite, IBM Plex Sans Thai
Checks: TypeScript, Node.js test runner


5. FILES
--------
server/domain     calculations and validation rules
server/services   database access, import, documents, sign-in
server/chat       chatbot: gemini.ts and claude.ts (AI), tools.ts (what the AI can look up), basic.ts (rules), index.ts (flow)
server/db         connection, migrations, sample data loader
web/src           user interface
seed, samples     sample data, example import files
docs              presentation
CLAUDE.md         instructions used with the AI coding assistant
