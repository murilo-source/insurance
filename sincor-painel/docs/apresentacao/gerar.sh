#!/bin/sh
# Refaz a apresentação do zero: telas do painel (dados fictícios, em memória) e PDF.
set -e
cd "$(dirname "$0")"
python3 preparar.py
node captura.mjs
node captura-novas.mjs
./converter.sh
node gera-pdf.mjs
python3 monta.py
