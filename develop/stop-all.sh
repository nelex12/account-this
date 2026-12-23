#!/bin/bash

echo "[1/2] Остановка контейнеров Docker..."
docker compose down

echo ""
echo "[2/2] Остановка локальных процессов проекта..."
STOPPED=0

for PORT in 5000 5173 5174 5175; do
    PID=$(lsof -ti:$PORT)
    if [ -n "$PID" ]; then
        COMM=$(ps -p $PID -o comm=)
        if [[ "$COMM" == "node" || "$COMM" == "dotnet" || "$COMM" == "AccountThis.Api" ]]; then
            kill -9 $PID 2>/dev/null
            echo "  Остановлен $COMM (PID $PID, порт $PORT)"
            STOPPED=1
        else
            echo "  Порт $PORT занят программой $COMM (PID $PID) - не трогаю."
        fi
    fi
done

if pgrep -f "AccountThis.Worker" > /dev/null; then
    pkill -9 -f "AccountThis.Worker"
    echo "  Остановлен AccountThis.Worker"
    STOPPED=1
fi

if [ $STOPPED -eq 0 ]; then
    echo "  Локальных процессов проекта не найдено."
fi

echo ""
echo "Готово!"
read -p "Нажмите Enter для выхода..."
