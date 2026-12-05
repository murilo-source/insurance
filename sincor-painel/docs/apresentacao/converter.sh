#!/bin/sh
# Reduz as capturas para o tamanho usado nos slides (macOS: sips; pdftoppm do Poppler).
set -e
cd "$(dirname "$0")"
jpg() { w=$1; shift; for n in "$@"; do sips -s format jpeg -s formatOptions 90 --resampleWidth "$w" "telas/$n.png" --out "img/$n.jpg" >/dev/null; done; }
jpg 820 avaliacao convite email inicio-celular inscricao agradecimento parceiro-porto parceiro-bradesco parceiro-tokio portaria cedula voto-ok
jpg 1920 entrada inicio regua resultados sorteio
jpg 800 relatorio-1 relatorio-2 relatorio-4
for n in balao-confirmacao balao-lembrete; do sips --resampleWidth 720 "telas/$n.png" --out "img/$n.png" >/dev/null; done
pdftoppm -r 110 -png -singlefile certificado.pdf img/cert-1
# Telas de captura-novas.mjs: entrada com foto e prestação de contas.
jpg 820 selfie-pedido portaria-foto
pdftoppm -r 80 -f 1 -l 3 -png telas/prestacao.pdf img/pc
