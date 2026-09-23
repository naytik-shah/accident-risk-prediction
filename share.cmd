@echo off
rem Share the app publicly with a Cloudflare quick tunnel.
rem 1) Start the app first:  npm run dev   (Docker Desktop must be running)
rem 2) Double-click this file. Copy the https://....trycloudflare.com link it prints.
rem Keep this window open: closing it (or the laptop sleeping) stops the link.

cd /d "%~dp0"
if not exist client\dist\index.html (
  echo Building the website once...
  call npm --prefix client run build || goto :eof
)
echo.
echo Starting tunnel... look for the line with  https://....trycloudflare.com
echo.
"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://localhost:5000
pause
