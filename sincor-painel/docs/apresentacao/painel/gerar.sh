#!/bin/sh
# Refaz a apresentação completa do portal: telas com dados fictícios em memória, slides e PDF.
# Usa também as fotos de Eventos (../img) e do Comitê (../comite/img); rode antes ../gerar.sh e ../comite/gerar.sh se quiser renová-las.
set -e
cd "$(dirname "$0")"
node captura.mjs
mkdir -p img
for f in telas/*.png; do
  n=$(basename "$f" .png)
  case "$n" in m-*) w=820 ;; *) w=1920 ;; esac
  sips -s format jpeg -s formatOptions 90 --resampleWidth "$w" "$f" --out "img/$n.jpg" >/dev/null
done
python3 monta-slides.py
node ../gera-pdf.mjs "$PWD"
python3 ../monta.py "$PWD" "Sincor-GO - Portal completo.pdf" "Apresentação completa do portal do Sincor-GO"
