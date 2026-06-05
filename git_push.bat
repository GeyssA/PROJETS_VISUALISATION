@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo ========================================
echo    Suivi projet CEN - Push GitHub
echo ========================================
echo.

if not exist ".git" (
    echo [INFO] Initialisation du depot Git...
    git init
    echo.
)

git remote get-url origin >nul 2>&1
if errorlevel 1 (
    echo [INFO] Configuration du remote origin...
    git remote add origin https://github.com/GeyssA/PROJETS_VISUALISATION.git
)

echo [INFO] Ajout des fichiers (config.js et Excel exclus par .gitignore)...
git add .

echo.
echo [INFO] Creation du commit...
git commit -m "feat: suivi projet multi-annees, UI analytique et favicon"

if errorlevel 1 (
    echo [INFO] Rien a committer ou commit deja a jour.
)

echo.
echo [INFO] Push vers GitHub...
git branch -M main
git push -u origin main

echo.
echo ========================================
echo    Termine. Activez GitHub Pages si besoin.
echo    Voir README.md
echo ========================================
echo.
pause
