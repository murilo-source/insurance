# Apresentação do portal de eventos

PDF de 13 slides, para a diretoria e os parceiros.

```sh
./gerar.sh
```

Sai o arquivo `Sincor-GO - Portal de eventos.pdf` nesta pasta (fora do git).

| Arquivo | Para quê |
|---|---|
| `slides.html` | Os slides (1920×1080): textos e desenho |
| `captura.mjs` | Sobe o painel em memória, cria dados fictícios e fotografa as telas; nada é enviado |
| `preparar.py` | Marca do sindicato e logos dos parceiros, a partir dos arquivos do painel |
| `converter.sh` | Reduz as capturas |
| `gera-pdf.mjs` e `monta.py` | Fotografa cada slide em 3840×2160 e monta o PDF |

Precisa de macOS com Google Chrome, Node, Python 3 com Pillow, `pdftoppm` (Poppler) e internet (fonte Poppins). As portas 3003, 9334 e 9335 precisam estar livres. Rode `npm install` no painel antes.

Para mudar só texto ou desenho, com as imagens já geradas: `node gera-pdf.mjs && python3 monta.py`.

Eventos, pessoas e números das telas são fictícios; o retrato do slide 6 é um desenho. `captura-novas.mjs` fotografa a entrada com foto e gera a prestação de contas. A leitura facial saiu da apresentação depois da reunião de 02/12/2026.
