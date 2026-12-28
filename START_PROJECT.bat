
@echo off
setlocal
title AI PDF Chatbot Launcher

cd /d "%~dp0"

echo ===================================
echo       AI PDF CHATBOT
echo ===================================

if not exist "venv\Scripts\python.exe" (
    echo ERROR: Python environment not found.
    pause
    exit /b 1
)

echo.
echo Checking whether backend is already running...

powershell -NoProfile -Command "try { Invoke-WebRequest 'http://127.0.0.1:8001/' -TimeoutSec 2 -UseBasicParsing | Out-Null; exit 0 } catch { exit 1 }"

if not errorlevel 1 goto OPEN_FRONTEND

echo Starting backend...

start "AI PDF Chatbot Backend" /D "%~dp0" cmd /k ""%~dp0venv\Scripts\python.exe" -m uvicorn Backend.main:app --host 127.0.0.1 --port 8001"

echo Waiting for backend...

set /a COUNT=0

:WAIT
timeout /t 2 /nobreak >nul

powershell -NoProfile -Command "try { Invoke-WebRequest 'http://127.0.0.1:8001/' -TimeoutSec 3 -UseBasicParsing | Out-Null; exit 0 } catch { exit 1 }"

if not errorlevel 1 goto OPEN_FRONTEND

set /a COUNT+=1
if %COUNT% GEQ 45 goto FAILED

goto WAIT

:OPEN_FRONTEND
echo Backend is ready!
echo Opening frontend...

start "" "%~dp0frontend\index.html"

exit /b 0

:FAILED
echo.
echo Backend failed to start.
echo Please check the backend window for the error.
pause
exit /b 1
