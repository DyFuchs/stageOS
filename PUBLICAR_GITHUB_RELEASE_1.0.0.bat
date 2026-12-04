@echo off
chcp 65001 >nul
title STAGE//OS v1.0.0 - Publicar no GitHub
cd /d "%~dp0"

git config --global user.name "DyFuchs"
git config --global user.email "fuchsdy@gmail.com"

if not exist ".git" git init
git branch -M main

git remote remove origin >nul 2>nul
git remote add origin https://github.com/DyFuchs/stageOS.git

git add -A
git commit -m "release: STAGE//OS v1.0.0"

echo.
echo [1/2] Enviando codigo para main...
git push -u origin main --force
if errorlevel 1 goto PUSH_ERR

echo.
echo [2/2] Criando e enviando tag v1.0.0...
git tag -f v1.0.0
git push origin v1.0.0 --force
if errorlevel 1 goto TAG_ERR

echo.
echo CONCLUIDO!
echo Actions:  https://github.com/DyFuchs/stageOS/actions
echo Releases: https://github.com/DyFuchs/stageOS/releases
pause
exit /b 0

:PUSH_ERR
echo.
echo [ERRO] Falha ao enviar para main.
pause
exit /b 1

:TAG_ERR
echo.
echo [ERRO] Falha ao enviar a tag v1.0.0.
pause
exit /b 1