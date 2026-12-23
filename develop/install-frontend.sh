#!/bin/bash

echo "Установка зависимостей фронтенда..."
cd frontend || exit
npm install

echo ""
echo "Установка завершена! Теперь можно запускать ./dev-frontend.sh"
read -p "Нажмите Enter для выхода..."
