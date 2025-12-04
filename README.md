AI Appointment Scheduler (Frontend + Backend)

This project contains a React frontend and a Node.js Express backend that demonstrates an OCR → entity extraction → normalization pipeline.

Structure
- `assignment/frontend` — React app (Vite-style) with the `AppointmentScheduler` component.
- `assignment/backend` — Express server exposing `/api/ocr` which forwards OCR requests to Claude Vision (Anthropic) if `ANTHROPIC_API_KEY` is set, otherwise returns a mocked response.

Quick start

1. Backend

```powershell
cd assignment/backend
npm install
# Create .env with ANTHROPIC_API_KEY if you have one (see .env.example)
npm start
```

2. Frontend

```powershell
cd assignment/frontend
npm install
npm run dev
```

Notes
- The backend expects `POST /api/ocr` with JSON `{ base64, mediaType }` and will forward to Anthropic if `ANTHROPIC_API_KEY` is in the environment.
- No API keys are included. If you don't set an API key, the backend will return a mocked OCR response so you can test the full pipeline locally.
 - The backend supports OCR via two providers:
	 - OCR.space (recommended for quick OCR). Set `OCR_SPACE_API_KEY` in `assignment/backend/.env` (or pass `ocr_space_key` in the request body) and the backend will call `https://api.ocr.space/parse/image` to extract text.
	 - Anthropic Claude Vision: set `ANTHROPIC_API_KEY` to forward to Anthropic.
 - For convenience during development a sample `.env` can be created in `assignment/backend/.env`. Do NOT commit real API keys to source control.

License: none
