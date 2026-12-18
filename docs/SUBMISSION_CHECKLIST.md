# MicroMarket AI — Hackathon Submission Checklist

## 1. Repository & Live URLs
- [x] **GitHub Repository URL**: `https://github.com/arsa17112007-a11y/MicroMarket-AI` *(verify latest commits are pushed before submitting)*
- [ ] **Public Deployed Frontend URL (Vercel)**: `https://<your-vercel-app>.vercel.app` *(pending manual Vercel deployment per `docs/DEPLOYMENT.md`)*
- [ ] **Backend Health-Check URL (PythonAnywhere)**: `https://<your-username>.pythonanywhere.com/api/v1/health` *(pending manual PythonAnywhere deployment per `docs/DEPLOYMENT.md`)*

## 2. Working Prototype Verification
- [x] Local backend `pytest` suite passes (`27/27` tests)
- [x] Frontend `vite build` succeeds cleanly (`frontend/dist/`)
- [x] Production WSGI entrypoint (`backend/wsgi.py`) verified with `FLASK_DEBUG=False`
- [x] Reproducible 90-day synthetic demo dataset seeded & labeled (`SYNTHETIC DEMO DATA`)
- [x] All 8 UI routes wired to live Flask `/api/v1/*` endpoints
- [ ] Live public URLs smoke-tested after deployment (see `docs/DEPLOYMENT.md` Section 4)

## 3. LinkedIn Showcase Post
- [ ] Publish LinkedIn post showcasing MicroMarket AI, demo video/screenshots, and tagging **@mnm**

> **Suggested LinkedIn Post Draft**:
> Excited to share **MicroMarket AI** — our prototype for the Adaptics Open Innovation Hackathon Round 2!
> Built for small grocery stores, MicroMarket AI turns daily POS sales into 7/30-day demand forecasts (`HistGradientBoostingRegressor`), stockout & perishable spoilage alerts, smart reorder quantities, plain-English Explainable AI insights, and a non-destructive What-If pricing/promotion simulator.
> Built with React + Vite + Tailwind CSS, Python Flask, SQLite, and Scikit-learn.
> Repo: https://github.com/arsa17112007-a11y/MicroMarket-AI
> #MicroMarketAI #RetailAI #OpenInnovation @mnm

## 4. Final Submission Confirmation
- [ ] Verify all links in submission form are publicly accessible without login
- [ ] Submit Round 2 form
