# Apresentação do Comitê de Ética

PDF de 11 slides sobre o módulo do Comitê.

```sh
./gerar.sh
```

Sai o arquivo `Sincor-GO - Comitê de Ética no portal.pdf` nesta pasta (fora do git). Pede o mesmo da [apresentação de eventos](../README.md), cujas marcas (`../preparar.py`) e ferramentas de PDF são reaproveitadas.

| Arquivo | Para quê |
|---|---|
| `slides.html` | Os slides (1920×1080): textos e desenho |
| `captura.mjs` | Sobe o portal em memória, monta um Comitê fictício e fotografa telas e documentos reais; nada é enviado |

Para mudar só texto ou desenho, com as imagens já geradas: `node ../gera-pdf.mjs "$PWD"` e `python3 ../monta.py "$PWD" "Sincor-GO - Comitê de Ética no portal.pdf" "Apresentação do módulo do Comitê de Ética"`.

Nomes (inclusive dos membros), empresas, processos e documentos são fictícios.
