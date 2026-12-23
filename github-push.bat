@echo off
chcp 65001 >nul
cd /d "%~dp0"
set GIT=D:\Claude\tools\mingit\cmd\git.exe
echo.
echo  Brickly -^> GitHub
echo  Avval github.com/new da "brickly" nomli BOSH repozitoriya oching (README qo'shmang).
echo.
set /p GHUSER=GitHub login'ingiz:
if "%GHUSER%"=="" goto :eof
"%GIT%" remote remove origin >nul 2>&1
"%GIT%" remote add origin https://github.com/%GHUSER%/brickly.git
echo.
echo  Endi login va parol so'raladi. Parol o'rniga GitHub "Personal access token" kiriting
echo  (GitHub - Settings - Developer settings - Personal access tokens, "repo" huquqi bilan).
echo.
"%GIT%" push -u origin main
echo.
if errorlevel 1 (echo  Push muvaffaqiyatsiz. Xabarni Claude'ga yuboring.) else (echo  Tayyor! Endi vercel.com - Add New - Project - "brickly" ni Import qiling.)
pause
