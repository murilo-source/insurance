import glob, os, sys, site
os.chdir(os.path.dirname(os.path.abspath(__file__)))
sys.path.append(site.getusersitepackages())
from PIL import Image
arqs = sorted(glob.glob('paginas/*.jpg'))
pg = [Image.open(a).convert('RGB') for a in arqs]
print(len(pg), {p.size for p in pg})
pg[0].save('Sincor-GO - Portal de eventos.pdf', save_all=True, append_images=pg[1:], resolution=192, quality=91, title='Sincor-GO - Portal de eventos', author='Sincor-GO', subject='Apresentação do portal de eventos')
