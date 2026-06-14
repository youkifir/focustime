# FocusTime

Desktop app for track computer time.
Work in background, output analytics in browser.

## Screenshots

## Stack
- Backend: C# / ASP.NET Core/ EF Core / SQLite
- Frontend: React / TypeScript / Tailwind CSS / Recharts

## How to start locally

### Backend
```bash
cd backend/FocusTime_backend/FocusTime_backend
dotnet run
```

### Frontend
```bash
cd frontend/focustime-frontend
npm install
npm run dev
```

## Build installer
1. dotnet publish -c Release -r win-x64 --self-contained true
2. Compile installer.iss with Inno Setup

## Download
[Release](https://github.com/youkifir/focustime/releases)