#!/bin/bash
# Opens the flash card app. Your cards are saved in Chrome for this exact
# address, so always use http://localhost:8000 (not 127.0.0.1 or another port).

cd "$(dirname "$0")" || exit 1
URL="http://localhost:8000/"

if ! curl -s -o /dev/null "$URL"; then
  nohup python3 -m http.server 8000 --bind 127.0.0.1 >/dev/null 2>&1 &
  disown
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    curl -s -o /dev/null "$URL" && break
    sleep 0.3
  done
fi

open "$URL"
