# Monta as imagens que não vêm das capturas: marca do sindicato e logos dos parceiros, a partir dos arquivos do painel.
import base64, json, os, pathlib, re, shutil, site, sys
sys.path.append(site.getusersitepackages())
from PIL import Image

os.chdir(os.path.dirname(os.path.abspath(__file__)))
raiz = pathlib.Path('../..')
pathlib.Path('img/logos').mkdir(parents=True, exist_ok=True)
shutil.copy(raiz / 'public/marca/sincor-go-40-anos.png', 'img/')

marca = Image.open(raiz / 'public/marca/sincor-go.png').convert('RGBA')
alfa = marca.split()[3]
alfa.paste(0, (0, 0, marca.width, round(marca.height * .03)))  # tira o fio do topo do arquivo original
for nome, cor in (('marca-azul', (0, 46, 93)), ('marca-branca', (255, 255, 255))):
    imagem = Image.new('RGBA', marca.size, cor + (0,))
    imagem.putalpha(alfa)
    imagem.save(f'img/{nome}.png')

for i, parceiro in enumerate(json.loads((raiz / 'parceiros-iniciais.json').read_text())):
    m = re.match(r'data:image/(png|jpe?g|webp);base64,(.+)$', parceiro.get('logo') or '')
    if m:
        pathlib.Path(f'img/logos/{i:02d}.{m.group(1)}').write_bytes(base64.b64decode(m.group(2)))
