# MicroMarket AI — Production Deployment Guide

## 1. Free-Tier Hosting Comparison & Persistence Audit

MicroMarket AI stores transactional data in **SQLite** (`data/micromarket.db`) and trained Scikit-learn model bundles in **`backend/ml_artifacts/demand_model.joblib`**. Because both require persistent disk storage across restarts:

| Platform | Component | Free-Tier Storage | Limitations | Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **Vercel (Hobby)** | Frontend (`frontend/`) | Static CDN | Non-commercial use; 100 GB bandwidth/mo; requires `vercel.json` SPA rewrite | **Recommended for Frontend** |
| **PythonAnywhere (Free)** | Backend (`backend/`) | **Persistent 512 MiB disk** (SQLite + `.joblib` persist!) | 1-month inactivity renewal; single-worker concurrency | **Recommended for Backend + SQLite** |
| **Render (Free Web)** | Backend (`backend/`) | **Ephemeral filesystem** (wipes SQLite & `.joblib` on restart/15m spin-down) | Free Postgres expires after 30 days; persistent disks require paid plan | Use only with external DB or paid disk |

### Recommended Free-Tier Architecture
- **Frontend**: Deploy `frontend/` as a static Vite SPA on **Vercel**, setting `VITE_API_BASE_URL` to your backend URL.
- **Backend + Database**: Deploy `backend/` on **PythonAnywhere** (or a Linux host with persistent storage running `gunicorn -w 2 -b 0.0.0.0:$PORT wsgi:app`), where SQLite (`MICROMARKET_DB_PATH`) and Scikit-learn `.joblib` artifacts (`MICROMARKET_ML_DIR`) persist safely.

---

## 2. Environment Variables

### Backend (`backend/.env` or hosting dashboard)
- `MICROMARKET_DB_PATH` — Absolute path to persistent SQLite file (e.g., `/home/<username>/MicroMarket-AI/data/micromarket.db` on PythonAnywhere, or `/tmp/micromarket.db` on Render Free)
- `MICROMARKET_ML_DIR` — Absolute path to persistent ML artifacts folder (e.g., `/home/<username>/MicroMarket-AI/backend/ml_artifacts`, or `/tmp/ml_artifacts` on Render Free)
- `CORS_ORIGINS` — Exact frontend origin(s), comma-separated (e.g., `https://micromarket-ai.vercel.app`)
- `FLASK_DEBUG` — Must be `false` in production (default)
- `AUTO_BOOTSTRAP_DEMO` — Optional (`false` by default). Set to `true` on ephemeral demo hosts like Render Free so an empty DB automatically seeds 90-day synthetic demo data (`seed=42`) and trains the initial 14-day forecast model on startup. Never overwrites existing `DEMO` or `LIVE` data.

### Frontend (`frontend/.env` or Vercel Environment Variables)
- `VITE_API_BASE_URL` — Public backend origin without trailing slash (e.g., `https://<username>.pythonanywhere.com`)

---

## 3. Step-by-Step Deployment

### Step A: Deploy Backend on PythonAnywhere (Free Tier)
1. Open a **Bash console** on PythonAnywhere and clone your GitHub repository:
   ```bash
   git clone https://github.com/arsa17112007-a11y/MicroMarket-AI.git
   cd MicroMarket-AI/backend
   python3.12 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
2. Optionally seed the 90-day synthetic demo dataset:
   ```bash
   python -m app.db.seed
   ```
3. In the **Web** tab, create a Manual Configuration web app (Python 3.12), set the virtualenv path to `/home/<username>/MicroMarket-AI/backend/.venv`, and edit the WSGI configuration file:
   ```python
   import os
   import sys

   project_home = "/home/<username>/MicroMarket-AI/backend"
   if project_home not in sys.path:
       sys.path.insert(0, project_home)

   os.environ["MICROMARKET_DB_PATH"] = "/home/<username>/MicroMarket-AI/data/micromarket.db"
   os.environ["MICROMARKET_ML_DIR"] = "/home/<username>/MicroMarket-AI/backend/ml_artifacts"
   os.environ["CORS_ORIGINS"] = "https://<your-vercel-app>.vercel.app"
   os.environ["FLASK_DEBUG"] = "false"

   from wsgi import application  # noqa: E402
   ```
4. Click **Reload** and verify `https://<username>.pythonanywhere.com/api/v1/health` returns `200 OK`.

*(Alternative for Render Free temporary hackathon demo using `render.yaml`: connect the repo on Render, set `CORS_ORIGINS` to your Vercel URL, and Render will use `gunicorn -w 1 --threads 2 -b 0.0.0.0:$PORT wsgi:app` with `AUTO_BOOTSTRAP_DEMO=true`.)*

### Step B: Deploy Frontend on Vercel (Free Tier)
1. Import `arsa17112007-a11y/MicroMarket-AI` in **Vercel**.
2. Set **Root Directory** to `frontend`.
3. Framework Preset: **Vite** (`npm run build`, output directory `dist`).
4. Add Environment Variable:
   - `VITE_API_BASE_URL` = `https://<username>.pythonanywhere.com`
5. Deploy (`frontend/vercel.json` handles SPA client-side routing rewrites).

---

## 4. Live Deployment Smoke-Test Checklist
1. `GET <backend>/api/v1/health` returns `HTTP 200` with `status: "ok"` and expected `data_mode`.
2. Open `<frontend>` in a browser; verify no CORS errors in DevTools Console.
3. Click **Load 90d Demo** (if `EMPTY`) and verify Dashboard KPIs and charts populate.
4. Navigate directly to `<frontend>/forecasting` and refresh (`F5`) to confirm `vercel.json` SPA rewrite works without 404.
5. Click **Train & Refresh AI**, verify forecast chart & Stockout Risk / Reorder / XAI / Simulator pages load live data.
6. Verify `FLASK_DEBUG` is `false` (no Werkzeug debugger exposed).
