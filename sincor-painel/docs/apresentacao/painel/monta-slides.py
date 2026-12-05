import re, pathlib
base = pathlib.Path(__file__).resolve().parent.parent
c = (base/'comite/slides.html').read_text()
css = c.split('<style>')[1].split('</style>')[0]
quarenta = re.search(r'<svg class="quarenta".*?</svg>', c, re.S).group(0)
arcos_capa = re.search(r'<section class="s escuro capa">\s*(<svg class="arcos".*?</svg>)', c, re.S).group(1)
arcos_fim = re.search(r'<section class="s fim">\s*(<svg class="arcos".*?</svg>)', c, re.S).group(1)

IC = {
 'cal': 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
 'chat': 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
 'pessoa': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 21c.8-4 3.700-6 7.500-6s6.700 2 7.500 6',
 'balanca': 'M12 4v16M8 20h8M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z',
 'boia': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5.600 5.600l3.600 3.600M14.800 14.800l3.600 3.600M18.400 5.600l-3.600 3.600M9.200 14.800l-3.600 3.600',
 'relogio': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2',
 'sino': 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4',
 'link': 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
 'graf': 'M4 20V11M10 20V5M16 20v-8M2 20h20',
 'doc': 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
 'escudo': 'M12 3l8 3v6c0 4.500-3.200 7.700-8 9-4.800-1.300-8-4.500-8-9V6zM8.500 12l2.500 2.500 4.500-5',
 'lapis': 'M4 20l4-1L20 7l-3-3L5 16zM14.500 6.500l3 3',
 'envio': 'M21 3L3 10.500l7 2.500 2.500 7zM10 13L21 3',
 'olho': 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
 'busca': 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
 'cadeado': 'M6 11h12v10H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 15v2.500',
 'qr': 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM18 18h2v2h-2zM18 14h2v1.500M14 19h1.500',
 'mais': 'M12 5v14M5 12h14',
 'ajuda': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.6.300-1 .8-1 1.500V14M12 17.200v.1',
 'camera': 'M3 8h4l2-3h6l2 3h4v11H3zM12 16a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z',
}
def ic(k): return f'<div class="ic"><svg viewBox="0 0 24 24"><path d="{IC[k]}"/></svg></div>'
def lista(itens): return '<ul class="lista">' + ''.join(f'<li>{ic(k)}<div><b>{b}</b><span>{s}</span></div></li>' for k,b,s in itens) + '</ul>'
def janela(img, w, l, t, r=0, h=None):
    corte = f';height:{h}px' if h else ''
    return f'<div class="janela" style="--w:{w}px;--r:{r}deg;left:{l}px;top:{t}px{corte}"><div class="barra"><i></i><i></i><i></i></div><img src="{img}"></div>'
def fone(img, w, l, t, r=0, barra=True):
    pad = f' style="height:auto;padding-top:{round(w*.115)}px;background:#002e5d"' if barra else ''
    return f'<div class="fone" style="--w:{w}px;--r:{r}deg;left:{l}px;top:{t}px"><div class="ilha"></div><div class="tela" style="background:#f2f4f8"><img src="{img}"{pad}></div></div>'
TOTAL = 18
NOTA = '<div class="nota">Telas reais do portal. Nomes e dados fictícios.</div>'
def num(n): return f'<div class="num">{n:02d} / {TOTAL}</div>'
def marca(escuro): return f'<img class="marca-canto" src="../img/marca-{"branca" if escuro else "azul"}.png" alt="">'
def coluna(kicker, h2, itens): return f'<div class="coluna"><div class="kicker">{kicker}</div><h2>{h2}</h2>{lista(itens)}</div>'
def topo(kicker, h2, lead=''):
    return f'<div class="topo"><div class="kicker">{kicker}</div><h2>{h2}</h2>' + (f'<p class="lead">{lead}</p>' if lead else '') + '</div>'

S = []
# 1 capa
S.append(f'''<section class="s escuro capa">
  {arcos_capa}
  <div class="halo" style="width:900px;height:900px;right:60px;top:80px"></div>
  <img class="logo" src="../img/sincor-go-40-anos.png" alt="">
  <div class="texto">
    <div class="kicker">Portal do Sincor-GO</div>
    <h1 style="font-size:100px">Um só portal.<br>Cada um no seu.<br><em>Ajuda a um toque.</em></h1>
    <p>Associados, eventos, comunicação, Comitê de Ética, acessos e suporte do Sindicato, no computador ou no celular.</p>
  </div>
  {fone('img/m-area-inicio.jpg', 322, 1100, 250, -9)}
  {fone('img/m-chamado-novo.jpg', 322, 1535, 270, 9)}
  {fone('img/m-portal.jpg', 376, 1292, 152, 0)}
</section>''')
# 2 visão geral
S.append(f'''<section class="s papel">
  {marca(False)}
  {coluna('O portal', 'Seis frentes, <em>uma entrada</em>.', [
    ('pessoa','Associados','Quadro, contribuições, benefícios e área do associado'),
    ('cal','Eventos','Inscrição, portaria, sorteios, votações e resultados'),
    ('chat','Comunicação','E-mail, WhatsApp e publicações do site'),
    ('balanca','Comitê de Ética','Processos, reuniões e atas, com sigilo'),
    ('cadeado','Membros e acessos','Quem entra, em qual módulo e até quando'),
    ('boia','Ajuda e suporte','Instruções e chamado com a foto da tela')])}
  {janela('img/portal.jpg', 960, 820, 150)}
  <div class="legenda-tela" style="left:820px;top:906px;width:960px">Cada pessoa vê só os módulos liberados para ela.</div>
  {NOTA}{num(2)}
</section>''')
# 3 associados: gestão
S.append(f'''<section class="s escuro">
  {marca(True)}
  {coluna('Associados', 'O quadro <em>em dia</em>.', [
    ('pessoa','Uma ficha por associado','Dados, documentos, situação e histórico'),
    ('graf','Adimplência à vista','Recebido no mês e no ano; quem está em atraso'),
    ('escudo','Ativo, suspenso ou desligado','Sempre com o motivo e quem mudou'),
    ('busca','Cadastro que se preenche','CPF ou CNPJ traz Receita e SUSEP; o CEP, o endereço')])}
  {janela('img/assoc-painel.jpg', 880, 790, 180)}
  {janela('img/assoc-ficha.jpg', 700, 1130, 470, 1.6)}
  {NOTA}{num(3)}
</section>''')
# 4 contribuições
S.append(f'''<section class="s papel">
  {marca(False)}
  {coluna('Contribuições', 'Do jeito que <em>cada um paga</em>.', [
    ('mais','Mensal, anual ou parcelado','Mensalidade em lote, anuidade à vista com desconto ou em parcelas'),
    ('cadeado','Desconto com alçada','Cada perfil tem um limite; acima dele, outro gestor aprova'),
    ('envio','Baixa e lembrete','Pix ou boleto com a data; WhatsApp para quem atrasou'),
    ('escudo','Benefícios acompanham','Pausam após a tolerância definida pela Diretoria')])}
  {janela('img/assoc-lancar.jpg', 880, 790, 150)}
  <div class="recorte" style="left:1010px;top:800px;width:840px;--r:-1deg"><img src="img/assoc-descontos.jpg"></div>
  {NOTA}{num(4)}
</section>''')
# 5 área do associado
fones_a = [('img/m-area-inicio.jpg','Carteirinha com QR','Quem confere vê se está em dia'),
           ('img/m-area-beneficio.jpg','Benefícios e orientações','Quem tem direito, passo a passo e contatos'),
           ('img/m-area-contrib.jpg','Contribuições','Como pagar e o que está em aberto'),
           ('img/m-area-pedidos.jpg','Pedidos','Autorizações e respostas do Sindicato')]
corpo_a = ''
for i,(img,b,s_) in enumerate(fones_a):
    corpo_a += fone(img, 270, 187 + i*425, 300, 0)
    corpo_a += f'<div class="etapa-f" style="left:{110+i*425}px;width:425px;top:890px"><b>{b}</b><span>{s_}</span></div>'
S.append(f'''<section class="s escuro">
  {marca(True)}
  {topo('Área do associado', 'O Sindicato <em>no bolso do corretor</em>.', 'Entrada com CPF ou CNPJ e a senha criada pelo link enviado pelo Sindicato.')}
  {corpo_a}
  {NOTA}{num(5)}
</section>''')
# 6 eventos início
S.append(f'''<section class="s papel">
  {marca(False)}
  {coluna('Eventos', 'Abriu o portal, <em>já sabe o que fazer</em>.', [
    ('cal','Próximo evento em destaque','Inscritos, presentes e a data do lembrete'),
    ('sino','Precisa de atenção','Voto para conferir e agradecimento por enviar'),
    ('link','Uma inscrição só','Um link; confirmação e lembrete saem sozinhos'),
    ('doc','Ingresso nominal','Para convidados e parceiros')])}
  {janela('img/../../img/inicio.jpg', 900, 790, 190)}
  {fone('../img/inscricao.jpg', 280, 1570, 400, 4, False)}
  {NOTA}{num(6)}
</section>''')
# 4 dia do evento
S.append(f'''<section class="s escuro">
  {marca(True)}
  {topo('No dia do evento', 'QR Code no telão. <em>Portaria no celular.</em>', 'Presença confirmada pelo celular, conferência na portaria e voto secreto.')}
  {janela('../img/entrada.jpg', 940, 110, 360)}
  {fone('../img/portaria.jpg', 280, 1180, 320, -3)}
  {fone('../img/cedula.jpg', 280, 1520, 320, 4)}
  <div class="rotulo" style="left:1157px;top:966px"><b>Portaria</b></div>
  <div class="rotulo" style="left:1497px;top:966px"><b>Voto secreto</b></div>
  {NOTA}{num(7)}
</section>''')
# 5 depois
S.append(f'''<section class="s papel">
  {marca(False)}
  {coluna('Depois do evento', 'Do encontro <em>aos números</em>.', [
    ('envio','Agradecimento e avaliação','Enviados pela régua, com a nota de cada um'),
    ('graf','Resultados do ano','Presenças, estreantes e quem voltou'),
    ('doc','Relatório em PDF','Pronto para a Diretoria e os parceiros')])}
  {janela('../img/resultados.jpg', 900, 790, 190)}
  <div class="folha" style="--w:330px;--r:3deg;left:1480px;top:450px"><img src="../img/relatorio-1.jpg"></div>
  {NOTA}{num(8)}
</section>''')
# 6 comunicação
S.append(f'''<section class="s escuro">
  {marca(True)}
  {coluna('Comunicação', 'Cada aviso <em>na hora certa</em>.', [
    ('envio','Confirmação na hora','E-mail e WhatsApp a cada inscrição'),
    ('relogio','Lembrete na véspera','Às 9h por padrão; a data pode mudar'),
    ('chat','Agradecimento depois','Com o link da avaliação'),
    ('olho','Registro de cada envio','Quem recebeu e quando')])}
  {janela('../img/regua.jpg', 960, 790, 190)}
  {fone('../img/email.jpg', 270, 1600, 400, 4, False)}
  {NOTA}{num(9)}
</section>''')
# 7 publicações
S.append(f'''<section class="s papel">
  {marca(False)}
  {coluna('Site', 'Publicar no site <em>com aprovação</em>.', [
    ('lapis','Rascunho primeiro','Título, texto e foto, sem pressa'),
    ('escudo','Aprovação do Sindicato','O editor escreve; o publicador aprova'),
    ('pessoa','Agência com acesso próprio','Termo de sigilo e data para terminar'),
    ('envio','No site na hora','Aparecem as 12 mais recentes')])}
  {janela('img/publicacoes.jpg', 900, 790, 190)}
  {fone('img/m-publicacao.jpg', 280, 1570, 400, 4)}
  {NOTA}{num(10)}
</section>''')
# 8 comitê
S.append(f'''<section class="s escuro">
  {marca(True)}
  {coluna('Comitê de Ética', 'O Regimento, <em>passo a passo</em>.', [
    ('relogio','Do recebimento à decisão','Prazo e artigo em cada ato'),
    ('balanca','Reuniões e atas','Quórum, voto e assinatura de cada membro'),
    ('doc','Documentos prontos','Notificação, parecer e ata no padrão ABNT'),
    ('cadeado','Sigilo','Impedido não vê; os autos ficam na sede')])}
  {janela('../comite/img/painel.jpg', 900, 790, 190)}
  <div class="pagina" style="left:1500px;top:440px;--r:3deg"><img src="../comite/img/doc-ata.png"></div>
  {NOTA}{num(11)}
</section>''')
# 9 membros
S.append(f'''<section class="s papel">
  {marca(False)}
  {coluna('Membros e acessos', 'Cada pessoa, <em>o seu alcance</em>.', [
    ('pessoa','Uma ficha por pessoa','Vínculo, empresa e módulos liberados'),
    ('cadeado','Um perfil por módulo','Só o que a função pede'),
    ('relogio','Terceiro com prazo','Agência e fornecedor com data para terminar'),
    ('escudo','Retirar o acesso','Na ficha, a qualquer hora')])}
  {janela('img/membros.jpg', 880, 790, 180)}
  {janela('img/ficha.jpg', 700, 1130, 470, 1.6)}
  {NOTA}{num(12)}
</section>''')
# 10 perfis
def card(titulo, k, linhas):
    lis = ''.join(f'<li><b>{a}</b><span>{b}</span></li>' for a,b in linhas)
    return f'<div class="perfil">{ic(k)}<h3>{titulo}</h3><ul>{lis}</ul></div>'
S.append(f'''<section class="s escuro">
  {marca(True)}
  {topo('Perfis', 'Na medida <em>de cada função</em>.', 'Uma pessoa pode ter um perfil diferente em cada módulo.')}
  <div class="perfis">
    {card('Eventos','cal',[('Gestor','Tudo do módulo, com a lista completa e as exportações'),('Organizador','Eventos, programação, parceiros e sorteios; lista sem CPF'),('Financeiro','Custos, patrocínios e prestação de contas'),('Portaria','Entrada e visitas à sede, com a lista mascarada')])}
    {card('Associados','pessoa',[('Gestor','Tudo do módulo, inclusive os ajustes'),('Secretaria','Cadastro, documentos, acesso à área, benefícios e pedidos'),('Financeiro','Lança contribuições, dá baixa e acompanha a adimplência'),('Consulta','Só vê')])}
    {card('Comunicação','chat',[('Completa','Site, e-mails e WhatsApp'),('Publicador','Escreve, aprova e publica no site'),('Editor','Escreve; publica depois da aprovação')])}
    {card('Comitê de Ética','balanca',[('Funções do Regimento','Presidente, vice, secretário, conselheiros, suplentes e jurídico'),('Sigilo','Cada função vê o que o Regimento permite')])}
    {card('Membros e acessos','cadeado',[('Administrador','Libera e retira acessos de qualquer pessoa'),('Só da casa','Terceiros nunca cuidam de acessos')])}
  </div>
  {num(13)}
</section>''')
# 11 convite
S.append(f'''<section class="s papel">
  {marca(False)}
  {topo('Entrada segura', 'Convite, senha e <em>tudo registrado</em>.')}
  <div class="ciclo" style="top:300px">
    <div><i>1</i><b>Cadastro</b><span>Quem cuida dos acessos cadastra a pessoa e os módulos</span></div>
    <div><i>2</i><b>Convite</b><span>Link pessoal, válido por 7 dias</span></div>
    <div><i>3</i><b>Senha e termo</b><span>A pessoa cria a senha; terceiro aceita o termo de sigilo</span></div>
    <div><i>4</i><b>Registro</b><span>Cada liberação fica com data e autor</span></div>
  </div>
  {janela('img/registro.jpg', 1100, 410, 560, 0, 400)}
  {NOTA}{num(14)}
</section>''')
# 12 ajuda
S.append(f'''<section class="s escuro">
  {marca(True)}
  {coluna('Ajuda', 'As instruções <em>dentro do portal</em>.', [
    ('ajuda','Por módulo','O passo a passo do que cada um usa'),
    ('olho','Só o que lhe cabe','Os temas seguem o perfil da pessoa'),
    ('busca','Busca','Digite e ache, com ou sem acento'),
    ('boia','Atalho para o suporte','Abrir chamado direto da ajuda')])}
  {janela('img/ajuda.jpg', 900, 790, 190)}
  {fone('img/m-ajuda.jpg', 280, 1570, 400, 4)}
  {NOTA}{num(15)}
</section>''')
# 13 suporte abrir
fones = [('img/m-chamado-novo.jpg','1 · Conta o que houve','Resumo, tipo e quanto atrapalha'),
         ('img/m-chamado-foto.jpg','2 · A foto já vai junto','Com as informações do sistema'),
         ('img/m-chamado-ok.jpg','3 · Número na hora','E o prazo de resposta'),
         ('img/m-meu-chamado.jpg','4 · Acompanha a resposta','Conversa e anexos no chamado')]
corpo = ''
for i,(img,b,s) in enumerate(fones):
    corpo += fone(img, 270, 187 + i*425, 300, 0)
    corpo += f'<div class="etapa-f" style="left:{110+i*425}px;width:425px;top:890px"><b>{b}</b><span>{s}</span></div>'
S.append(f'''<section class="s papel">
  {marca(False)}
  {topo('Suporte', 'Deu problema? <em>Um toque e a foto vai junto.</em>', 'O botão redondo fica em todas as telas e fotografa a página na hora.')}
  {corpo}
  {NOTA}{num(16)}
</section>''')
# 14 fila e prazos
S.append(f'''<section class="s escuro">
  {marca(True)}
  {topo('Atendimento', 'Fila com prazo <em>em horas úteis</em>.')}
  {janela('img/fila.jpg', 900, 110, 290, 0, 380)}
  {janela('img/chamado.jpg', 820, 330, 540, 1.2, 400)}
  <div class="prazos">
    <h3>Prazo de resposta</h3>
    <div><b>Urgente</b><span>Não consigo trabalhar</span><em>2 h</em></div>
    <div><b>Alta</b><span>Atrapalha muito</span><em>4 h</em></div>
    <div><b>Normal</b><span>Precisa de ajuste</span><em>8 h</em></div>
    <div><b>Baixa</b><span>Sem pressa</span><em>24 h</em></div>
    <p>Dias úteis, das 8h às 18h. Quem abriu vê os seus chamados e recebe o aviso no portal a cada resposta.</p>
  </div>
  {NOTA}{num(17)}
</section>''')
# 15 fim
S.append(f'''<section class="s fim">
  {arcos_fim}
  <img class="selo" src="../img/sincor-go-40-anos.png" alt="">
  <h1>Sindicato organizado<em>serve melhor o corretor.</em></h1>
  {quarenta}
  <div class="pilares">
    <div><b>Organização</b><span>Associados, eventos, comunicação e Comitê no mesmo lugar.</span></div>
    <div><b>Segurança</b><span>Cada pessoa com o seu acesso, tudo registrado.</span></div>
    <div><b>Apoio</b><span>Instruções no portal e suporte com prazo.</span></div>
  </div>
  <div class="assinatura">Sindicato dos Corretores de Seguros de Goiás · www.sincorgo.com</div>
</section>''')

extra = '''
/* apresentação completa */
.janela { max-height: none; }
.recorte { position: absolute; border-radius: 22px; overflow: hidden; transform: rotate(var(--r, 0deg)); box-shadow: 0 30px 60px rgba(0, 24, 56, .28), 0 0 0 1.5px rgba(216, 174, 82, .55); background: #fff; }
.recorte img { display: block; width: 100%; }
.legenda-tela { position: absolute; text-align: center; font-size: 19px; color: var(--suave); }
.escuro .rotulo b { color: #fff; }
.escuro .etapa-f b { color: var(--ouro-2); }
.escuro .etapa-f span { color: var(--nevoa); }
.perfis { position: absolute; left: 90px; right: 90px; top: 370px; display: grid; grid-template-columns: repeat(5, 1fr); gap: 20px; }
.perfil { border-radius: 30px; padding: 30px 26px 26px; min-height: 600px; background: linear-gradient(160deg, rgba(255, 255, 255, .11), rgba(255, 255, 255, .025)); border: 1.5px solid rgba(255, 255, 255, .15); }
.perfil h3 { font-size: 29px; font-weight: 700; margin-top: 22px; color: var(--ouro-2); }
.perfil ul { list-style: none; margin-top: 8px; }
.perfil li { margin-top: 22px; }
.perfil li b { display: block; font-size: 22px; font-weight: 600; }
.perfil li span { display: block; font-size: 17px; line-height: 1.45; color: var(--nevoa); margin-top: 2px; }
.prazos { position: absolute; left: 1250px; top: 290px; width: 560px; border-radius: 30px; padding: 38px 42px; background: linear-gradient(160deg, rgba(216, 174, 82, .18), rgba(216, 174, 82, .03)); border: 1.5px solid rgba(216, 174, 82, .6); }
.prazos h3 { font-size: 31px; font-weight: 700; color: var(--ouro-2); margin-bottom: 10px; }
.prazos div { display: grid; grid-template-columns: 1fr auto; align-items: center; padding: 18px 0; border-bottom: 1px solid rgba(255, 255, 255, .14); }
.prazos div b { font-size: 25px; font-weight: 600; }
.prazos div span { grid-column: 1; font-size: 17px; color: var(--nevoa); }
.prazos div em { grid-column: 2; grid-row: 1 / span 2; font-style: normal; font-size: 40px; font-weight: 700; color: var(--ouro-2); }
.prazos p { font-size: 18px; line-height: 1.55; color: var(--nevoa); margin-top: 22px; }
'''
html = f'''<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Sincor-GO · Portal completo</title>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700;800&display=block" rel="stylesheet">
<style>{css}{extra}</style>
</head>
<body>

''' + '\n\n'.join(S) + '\n</body>\n</html>\n'
html = html.replace("img/../../img/inicio.jpg", "../img/inicio.jpg")
(base/'painel/slides.html').write_text(html)
print(len(S), 'slides')
