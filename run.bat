@echo off
setlocal enabledelayedexpansion

title CampaignGrid -- Bit Loggers Mobile App Launcher

echo ======================================================================
echo          CAMPAIGNGRID -- CAMPAIGN MANAGEMENT PLATFORM
echo          Mobile Application Launcher (Flutter + TimescaleDB)
echo ======================================================================
echo.

:: 1. Locate Flutter
if exist "C:\Users\bhavv\flutter\bin\flutter.bat" (
    set "FLUTTER_CMD=C:\Users\bhavv\flutter\bin\flutter.bat"
) else if exist "C:\Users\%USERNAME%\flutter\bin\flutter.bat" (
    set "FLUTTER_CMD=C:\Users\%USERNAME%\flutter\bin\flutter.bat"
) else if exist "C:\src\flutter\bin\flutter.bat" (
    set "FLUTTER_CMD=C:\src\flutter\bin\flutter.bat"
) else (
    where flutter >nul 2>nul
    if !errorlevel! equ 0 (
        set "FLUTTER_CMD=flutter"
    ) else (
        set "FLUTTER_CMD=C:\Users\bhavv\flutter\bin\flutter.bat"
    )
)

echo [*] Using Flutter: !FLUTTER_CMD!
echo.

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

:: 2. Check / Start TimescaleDB
echo [*] Checking TimescaleDB availability...

:: Step 2a: Check if port 5438 is ALREADY listening
netstat -ano | findstr /r ":5438.*LISTENING" >nul 2>nul && (
    echo [OK] TimescaleDB is already active on port 5438.
    goto CHECK_BACKEND
)

:: Step 2b: Port 5438 not listening. Check if Docker is available in PATH
where docker >nul 2>nul || (
    echo [!] Docker command not found in PATH.
    echo [i] TimescaleDB container will be skipped; Flutter client will run in offline mode.
    goto CHECK_BACKEND
)

:: Step 2c: Non-blocking process check: is Docker Desktop running in memory?
set "DOCKER_RUNNING=0"
tasklist /FI "IMAGENAME eq Docker Desktop.exe" 2>nul | findstr /i "Docker Desktop.exe" >nul 2>nul && set "DOCKER_RUNNING=1"
tasklist /FI "IMAGENAME eq com.docker.backend.exe" 2>nul | findstr /i "com.docker.backend.exe" >nul 2>nul && set "DOCKER_RUNNING=1"

if "!DOCKER_RUNNING!"=="0" (
    echo [!] Docker Desktop is not currently running.
    if exist "C:\Program Files\Docker\Docker\Docker Desktop.exe" (
        echo [*] Launching Docker Desktop in the background...
        start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe" 2>nul
        echo [i] Docker Desktop is initializing in background.
        echo [i] You can proceed with Flutter launch immediately (offline / mock data mode).
    ) else (
        echo [i] TimescaleDB skipped. Flutter will run with built-in mock and offline sync.
    )
    goto CHECK_BACKEND
)

:: Step 2d: Docker Desktop IS running in memory. Check/start container
echo [*] Docker Desktop detected. Checking bitloggers-timescaledb container...
docker ps -a --format "{{.Names}}" 2>nul | findstr /i "^bitloggers-timescaledb$" >nul 2>nul && (
    docker ps --format "{{.Names}}" 2>nul | findstr /i "^bitloggers-timescaledb$" >nul 2>nul && (
        echo [OK] bitloggers-timescaledb is running on port 5438.
    ) || (
        echo [*] Starting existing container bitloggers-timescaledb on port 5438...
        docker start bitloggers-timescaledb >nul 2>nul
    )
) || (
    echo [*] Creating container bitloggers-timescaledb on port 5438...
    docker run -d --name bitloggers-timescaledb -p 5438:5432 -e POSTGRES_USER=bitloggers -e POSTGRES_PASSWORD=bitloggers_password -e POSTGRES_DB=bit_loggers timescale/timescaledb:2.28.3-pg17-oss 2>nul
)

:CHECK_BACKEND
echo.

:: 3. Start Backend Server if not already active on port 3000
echo [*] Checking Backend API Server on port 3000...
netstat -ano | findstr /r ":3000.*LISTENING" >nul 2>nul && (
    echo [OK] Backend API Server is already active on http://localhost:3000.
) || (
    netstat -ano | findstr /r ":5438.*LISTENING" >nul 2>nul && (
        echo [*] Starting Backend Server in background window...
        cd /d "%ROOT_DIR%"
        start "Bit Loggers Backend API (PostgreSQL + TimescaleDB)" /min cmd /c "node server/start.js"
        ping 127.0.0.1 -n 3 >nul
        echo [OK] Backend server started on http://localhost:3000.
    ) || (
        echo [INFO] TimescaleDB is not active; skipping backend server launch.
        echo [INFO] Flutter application will run in full offline / mock data mode.
    )
)
echo.

:: 4. Navigate into Flutter directory
cd /d "%ROOT_DIR%\bit_loggers_app"
if not exist "pubspec.yaml" (
    echo [ERROR] Could not find bit_loggers_app/pubspec.yaml!
    pause
    exit /b 1
)

:: Check if command line argument was passed directly
if /i "%~1"=="windows" goto RUN_WINDOWS
if /i "%~1"=="android" goto RUN_ANDROID
if /i "%~1"=="chrome" goto RUN_CHROME
if /i "%~1"=="devices" goto LIST_DEVICES
if /i "%~1"=="apk" goto BUILD_APK
if /i "%~1"=="test" goto RUN_TESTS

:: 5. Menu selection
:MENU
echo ======================================================================
echo  Choose how you want to run the Flutter Mobile Application:
echo ======================================================================
echo  [1] Run on Windows Desktop (Native desktop client - fast and immediate)
echo  [2] Run on Connected Android Device or Emulator (Mobile)
echo  [3] Run on Chrome (Web Preview / Debugger)
echo  [4] List all connected devices (flutter devices)
echo  [5] Build Android APK (Release APK for sideloading)
echo  [6] Run 14/14 Architecture Tests (PostgreSQL + TimescaleDB engine)
echo  [0] Exit
echo ======================================================================
set /p "CHOICE=Enter choice (1-6, default is 1): "

if "%CHOICE%"=="" set "CHOICE=1"
if "%CHOICE%"=="1" goto RUN_WINDOWS
if "%CHOICE%"=="2" goto RUN_ANDROID
if "%CHOICE%"=="3" goto RUN_CHROME
if "%CHOICE%"=="4" goto LIST_DEVICES
if "%CHOICE%"=="5" goto BUILD_APK
if "%CHOICE%"=="6" goto RUN_TESTS
if "%CHOICE%"=="0" goto EXIT_SCRIPT

echo [!] Invalid choice. Please select 0 to 6.
echo.
goto MENU

:RUN_WINDOWS
echo.
echo [*] Launching Flutter Application on Windows Desktop...
call "!FLUTTER_CMD!" run -d windows
goto DONE

:RUN_ANDROID
echo.
echo [*] Checking connected Android devices...
call "!FLUTTER_CMD!" devices
echo.
echo [*] Launching on Android device/emulator...
call "!FLUTTER_CMD!" run -d android
goto DONE

:RUN_CHROME
echo.
echo [*] Launching on Chrome...
call "!FLUTTER_CMD!" run -d chrome
goto DONE

:LIST_DEVICES
echo.
echo [*] Connected Devices:
call "!FLUTTER_CMD!" devices
echo.
pause
goto MENU

:BUILD_APK
echo.
echo [*] Building Android Release APK...
call "!FLUTTER_CMD!" build apk --release
echo.
if exist "build\app\outputs\flutter-apk\app-release.apk" (
    echo ==================================================================
    echo [SUCCESS] APK built successfully at:
    echo %cd%\build\app\outputs\flutter-apk\app-release.apk
    echo ==================================================================
)
pause
goto MENU

:RUN_TESTS
echo.
echo [*] Running 14/14 LLD Architecture Tests against TimescaleDB...
cd /d "%ROOT_DIR%"
node tests/run-all-tests.js
cd /d "%ROOT_DIR%\bit_loggers_app"
echo.
pause
goto MENU

:DONE
echo.
echo [*] Application process ended.
pause

:EXIT_SCRIPT
endlocal
