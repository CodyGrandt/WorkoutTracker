# AGENTS.md — Neural Network Strength & Volume Optimization Engine

## 1. Architecture & Repository Structure
This project is a decoupled full-stack monorepo:
- `/client`: Next.js (TypeScript, Tailwind CSS, Recoil, Prisma ORM). UI, state management, and PostgreSQL persistence. The browser only talks to Next.js:
  - `app/api/predict` proxies to the inference server (`INFERENCE_URL`, default `http://127.0.0.1:8000`); `app/api/health` reports both services.
  - `app/api/state` (profile + last 30 days of sessions), `app/api/profile`, `app/api/sessions` (save; aggregates recomputed server-side), `app/api/sessions/[id]` (delete).
  - `lib/` holds code shared by routes and browser: `types.ts` (DTOs + inference contract mirroring Pydantic), `validate.ts` (runtime guards, model-domain bounds), `features.ts` (session aggregates, same formulas as `server/simulate.py`), `dates.ts`.
  - The model's history input is derived from saved sessions: up to 3 sessions in the 14 days before the session date.
- `/server`: Python 3.10+ (FastAPI, Uvicorn, Pydantic, Scikit-Learn, Pandas, NumPy, Joblib). Handles dataset preprocessing, synthetic fatigue generation, model training, `.pkl` serialization, and asynchronous inference endpoints.
- `/server/data`: Raw OpenPowerlifting CSV subsets and procedurally generated time-series fatigue logs.
- `/server/models`: Serialized Joblib artifacts (`mlp_regressor.pkl`, `mlp_classifier.pkl`, `scaler.pkl`).

## 2. Domain & Terminology Rules
- **NO "AI" Buzzwords:** Never label components, variables, or UI text as "AI". Use `inference`, `mlp`, `neural_network`, or `function_approximator`.
- **Function Approximation Framing:** The regression model maps the lifter's current state to a continuous output. Inputs are defined once in `server/features.py` (19 features): the current session (`bodyweight_kg`, `age`, `sex_binary`, `bench_1rm_baseline`, `session_volume_kg`, `mean_rpe`, `fatigue_drop_off` — % rep loss from set 1 to the final set) plus training history (`load_kg`, `days_until_next`, `n_prior_sessions`, and `prev{1..3}_volume_kg / _mean_rpe / _days_ago` for the last three sessions; missing sessions use volume 0, RPE 0, 14 days ago). The output is `prescribed_load_kg`: the load for a top set of 5 reps @ RPE 8 at the next session. The classifier maps the same vector to `volume_class_id` 0/1/2 (Under-Stimulated / Optimal Hypertrophy / Excessive Fatigue / Junk Volume).
- **Honest Metrics:** The target scales with 1RM, so report error as % of 1RM and R² on load/1RM, alongside the 1RM×k, linear, and feature-only-rule baselines — not absolute R².

## 3. Coding Standards
### Frontend (`/client`)
- **TypeScript:** Strict mode enabled. No `any` types. Match frontend interfaces exactly to backend Pydantic schemas.
- **State Management:** Use Recoil atoms and selectors for active workout logging (adding/removing sets, updating reps/weight/RPE dynamically).
- **Database:** Use Prisma ORM with PostgreSQL; store kilograms (model units) and convert to pounds only in the UI. Always maintain a working `prisma/seed.ts` that seeds 30 days of realistic workout history for the demo user (it also scores the seeded sessions through the inference service when that is running).
- **Units:** The UI is in pounds; everything sent to the inference service or stored is in kilograms.

### Backend (`/server`)
- **Validation:** Every FastAPI endpoint must use explicit `Pydantic` `BaseModel` schemas for request bodies and responses.
- **Concurrency:** Use `async def` for route handlers where appropriate and load `.pkl` models once at startup via FastAPI `lifespan` context managers—never re-load or re-train models inside a request cycle.
- **ML Pipeline:** Always export the fitted `StandardScaler` alongside the `MLPRegressor` and `MLPClassifier` via `joblib.dump()` so incoming JSON payloads are scaled identically to the training data.

## 4. Common Commands
### Backend (`cd server`)
- Create venv (first time): `python -m venv venv`
- Activate venv (Windows PowerShell): `.\venv\Scripts\Activate.ps1` (if blocked: `Set-ExecutionPolicy -Scope Process Bypass`)
- Activate venv (Git Bash / MINGW64): `source venv/Scripts/activate`
- Install deps: `pip install -r requirements-dev.txt` (`requirements.txt` alone is the deployed inference runtime)
- Download + filter OpenPowerlifting (first time; ~170 MB download, cached in the temp dir): `python prepare_data.py`
  - Without this step `train_pipeline.py` falls back to a synthetic baseline and says so.
- Run simulation, training, evaluation & serialization (~40 s; writes `models/` and `reports/`): `python train_pipeline.py`
- Prelim 2 experiments — feature ablation, 5-seed robustness, hyperparameter sweep (several minutes; writes `reports/experiments.json`, `reports/ablation.png`; does not change the served models): `python experiments.py`
- Start FastAPI server: `uvicorn main:app --reload --port 8000`

### Frontend (`cd client`)
- Install deps: `npm install`
- Type-check: `npm run typecheck`
- Start Next.js dev server: `npm run dev`
- Database (local PostgreSQL via `embedded-postgres`, no system install; data in `%LOCALAPPDATA%\workouttracker\pgdata`, outside OneDrive):
  - Start it (leave running): `npm run db`
  - Create tables + seed 30 days of history (first time, or to reset the demo; start the inference server first so seeded sessions get scored): `npm run db:setup`
  - Stop a database left running after its terminal closed: `npm run db:stop`
- Copy `client/.env.example` to `client/.env` on a fresh clone (`DATABASE_URL`, `INFERENCE_URL`).
- Run order for the full app: `npm run db` → `uvicorn main:app --port 8000` (in `server/`) → `npm run dev` → http://localhost:3000

## 5. Deployment (live)
- **Web app:** https://workout-tracker-ashen-xi.vercel.app — Vercel project `workout-tracker` (root `client/`, Next.js).
- **Inference microservice:** https://workout-tracker-inference.vercel.app (`/health`, `/predict`, `/docs`) — Vercel project `workout-tracker-inference` (root `server/`, FastAPI on Python 3.12; installs only `server/requirements.txt`; `.vercelignore` drops training code and data).
- **Database:** Supabase project `workout-tracker` (us-east-1). The app connects as the dedicated `prisma` role through the transaction pooler (`aws-2-us-east-1.pooler.supabase.com:6543`, `?pgbouncer=true&connection_limit=1`); schema changes and seeding use the session pooler (port 5432). RLS is enabled with no policies so Supabase's public Data API cannot reach the tables.
- **Env vars (Vercel `workout-tracker`):** `DATABASE_URL` (sensitive), `INFERENCE_URL`. No secrets are committed.
- **Deploys:** every push to `master` redeploys both projects. Retrained models (`server/models/*.pkl`) ship with the next push; keep `scikit-learn` pinned in `requirements.txt` to the version that produced them.
- **Reset the live demo data:** from `client/`, with the local inference server running, run `npx prisma db seed` with `DATABASE_URL` set to the session-pooler URL.

