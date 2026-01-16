@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo ========================================
echo    Outil de Suivi de Projet - Git Push
echo ========================================
echo.

REM Vérifier si git est initialisé
if not exist ".git" (
    echo [INFO] Initialisation du depot Git...
    git init
    echo.
    echo [INFO] Configuration du remote origin...
    git remote add origin https://github.com/GeyssA/PROJETS_VISUALISATION.git
)

echo [INFO] Ajout des fichiers...
git add .

echo.
echo [INFO] Creation du commit...
git commit -m "feat: Outil de suivi de projet - Mode sombre analytique"

echo.
echo [INFO] Push vers GitHub...
git branch -M main
git push -u origin main

echo.
echo ========================================
echo    Push termine avec succes !
echo ========================================
echo.
pause
