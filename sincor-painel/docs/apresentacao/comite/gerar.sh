#!/bin/sh
# Refaz a apresentação do Comitê: dados fictícios em memória, telas, documentos e PDF.
set -e
cd "$(dirname "$0")"
python3 ../preparar.py
node captura.mjs
for f in telas/*.png; do
  n=$(basename "$f" .png)
  case "$n" in m-*) w=820 ;; *) w=1920 ;; esac
  sips -s format jpeg -s formatOptions 90 --resampleWidth "$w" "$f" --out "img/$n.jpg" >/dev/null
done
node ../gera-pdf.mjs "$PWD"
python3 ../monta.py "$PWD" "Sincor-GO - Comitê de Ética no portal.pdf" "Apresentação do módulo do Comitê de Ética"
