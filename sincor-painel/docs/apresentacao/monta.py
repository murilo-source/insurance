import glob, os, sys, site
# Sem argumentos, monta o PDF desta pasta; ou: monta.py <pasta> <arquivo> <assunto>
os.chdir(sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__)))
arquivo = sys.argv[2] if len(sys.argv) > 2 else 'Sincor-GO - Portal de eventos.pdf'
assunto = sys.argv[3] if len(sys.argv) > 3 else 'Apresentação do portal de eventos'
sys.path.append(site.getusersitepackages())
from PIL import Image
arqs = sorted(glob.glob('paginas/*.jpg'))
pg = [Image.open(a).convert('RGB') for a in arqs]
print(len(pg), {p.size for p in pg})
pg[0].save(arquivo, save_all=True, append_images=pg[1:], resolution=192, quality=91, title=arquivo.removesuffix('.pdf'), author='Sincor-GO', subject=assunto)
