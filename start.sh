#!/usr/bin/env bash

# AWS SBGL-LGU Community Hub Startup Script
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"

echo "=========================================================="
echo "  AWS SBGL-LGU Community Hub Portal v1.1"
echo "  FastAPI + SQLAlchemy + SQLite/Postgres + React + Tailwind"
echo "=========================================================="

echo ""
echo "[1/2] Starting FastAPI Backend on http://127.0.0.1:8000..."
cd "$DIR/backend"
./venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload &
BACKEND_PID=$!

echo "[2/2] Starting React Frontend on http://localhost:3000..."
cd "$DIR/frontend"
./node_modules/.bin/vite --port 3000 &
FRONTEND_PID=$!

trap "echo 'Shutting down servers...'; kill $BACKEND_PID $FRONTEND_PID; exit 0" SIGINT SIGTERM

echo ""
echo "🚀 Application is running:"
echo "   - Frontend: http://localhost:3000"
echo "   - Backend API Docs: http://127.0.0.1:8000/docs"
echo "   - Health Check: http://127.0.0.1:8000/api/health"
echo ""
echo "Demo Accounts:"
echo "   - Admin:   admin@awssbgl.lgu.edu.pk   / admin123"
echo "   - Student: student@awssbgl.lgu.edu.pk / student123"
echo ""
echo "Press Ctrl+C to stop both servers."

wait
