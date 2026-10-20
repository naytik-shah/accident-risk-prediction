@echo off
rem One-click public link for the app (Cloudflare quick tunnel).
rem Double-click this file, wait for the "https://....trycloudflare.com" line,
rem send that link. Keep this window (and the "Risk app" window) open.
rem The laptop must stay awake: sleep kills the tunnel and the link changes.

cd /d "%~dp0"

docker info >nul 2>&1
if errorlevel 1 (
  echo Starting Docker Desktop...
  start "" "%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"
)
:waitdocker
docker info >nul 2>&1
if errorlevel 1 ( timeout /t 3 /nobreak >nul & goto waitdocker )

if not exist client\dist\index.html (
  echo Building the website once...
  call npm --prefix client run build
)

curl -s -o nul http://localhost:5000/api/health
if errorlevel 1 (
  echo Starting the app in a separate window...
  start "Risk app - keep open" cmd /k npm start
)
echo Waiting for the app...
:waitapp
curl -s -o nul http://localhost:5000/api/health
if errorlevel 1 ( timeout /t 3 /nobreak >nul & goto waitapp )

echo.
echo App is up. Creating your public link (takes ~10 s)...
echo.
"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://localhost:5000 2>&1 | findstr /C:"trycloudflare.com" /C:"ERR"
pause
