// Foto 3x4 tirada na hora, no cadastro do corretor: a câmera só libera o botão quando o rosto está
// centralizado, de frente, com luz e com o fundo branco (ou bem claro). É o primeiro teste facial da pessoa.
// Reaproveita a leitura do teste facial do painel (biblioteca e modelos servidos pelo próprio portal).
import { medidasDoRosto, avaliarQuadro, luzENitidez } from '/facial-captura.js';

let humano = null;
async function carregarModelo() {
  if (humano) return humano;
  const { Human } = await import('/vendor/human/human.esm.js');
  const h = new Human({
    backend: 'webgl',
    modelBasePath: '/vendor/human/models/',
    cacheSensitivity: 0,
    face: {
      enabled: true,
      detector: { maxDetected: 2, rotation: true, minConfidence: 0.6 },
      mesh: { enabled: true },
      iris: { enabled: false }, emotion: { enabled: false }, description: { enabled: false },
      antispoof: { enabled: false }, liveness: { enabled: false },
    },
    body: { enabled: false }, hand: { enabled: false }, object: { enabled: false },
    gesture: { enabled: false }, segmentation: { enabled: false },
  });
  await h.load();
  humano = h;
  return h;
}

// O fundo é medido nas laterais do quadro, longe do rosto: tem de ser claro e sem cor.
export function fundoClaro(rgba, largura, altura) {
  const faixa = Math.max(2, Math.round(largura * 0.12));
  let r = 0; let g = 0; let b = 0; let n = 0;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      if (x >= faixa && x < largura - faixa) continue;
      const i = (y * largura + x) * 4;
      r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
    }
  }
  if (!n) return false;
  const m = [r / n, g / n, b / n];
  return Math.min(...m) >= 170 && Math.max(...m) - Math.min(...m) <= 45;
}

const ESTILO = `
.foto-cam { position: fixed; inset: 0; z-index: 90; background: rgba(6, 16, 34, .92); display: grid; place-items: center; padding: 14px; font-family: inherit; }
.foto-cam .caixa { max-height: calc(100vh - 28px); overflow-y: auto; width: min(100%, 460px); background: #fff; border-radius: 24px; padding: 18px; color: #0b1a33; box-shadow: 0 30px 80px rgba(0, 0, 0, .5); }
.foto-cam h3 { margin: 0 0 6px; font-size: 1.1rem; }
.foto-cam .regras { margin: 0 0 12px; padding-left: 18px; font-size: .88rem; color: #46526a; line-height: 1.5; }
.foto-cam .visor { width: min(100%, 44vh); margin: 0 auto; position: relative; border-radius: 18px; overflow: hidden; background: #0b1a33; aspect-ratio: 3 / 4; }
.foto-cam video, .foto-cam .previa { width: 100%; height: 100%; object-fit: cover; display: block; }
.foto-cam video { transform: scaleX(-1); }
.foto-cam .oval { position: absolute; left: 50%; top: 46%; width: 62%; aspect-ratio: 3 / 4; transform: translate(-50%, -50%); border: 3px dashed rgba(255, 255, 255, .85); border-radius: 50%; box-shadow: 0 0 0 999px rgba(6, 16, 34, .28); pointer-events: none; transition: border-color .2s; }
.foto-cam .oval.bom { border: 3px solid #1a9b5b; }
.foto-cam .aviso { min-height: 2.6em; margin: 10px 0; font-weight: 700; font-size: .95rem; color: #8a5a00; }
.foto-cam .aviso.bom { color: #137a47; }
.foto-cam .acoes { display: flex; gap: 10px; flex-wrap: wrap; }
.foto-cam button { appearance: none; border: 0; border-radius: 14px; padding: 14px 18px; font: 800 .95rem inherit; cursor: pointer; background: #e7ebf2; color: #0b1a33; flex: 1; }
.foto-cam button.principal { background: #0b2a5c; color: #fff; }
.foto-cam button:disabled { opacity: .45; cursor: default; }
`;

// Abre a câmera. Devolve um File (JPG 3x4) ou null se a pessoa desistir ou a câmera não abrir.
export function tirarFoto() {
  return new Promise((resolver) => {
    const estilo = document.createElement('style');
    estilo.textContent = ESTILO;
    const raiz = document.createElement('div');
    raiz.className = 'foto-cam';
    raiz.setAttribute('role', 'dialog');
    raiz.setAttribute('aria-modal', 'true');
    raiz.innerHTML = `<div class="caixa"><h3>Foto 3x4</h3>
      <ul class="regras"><li>Fundo branco ou bem claro, liso.</li><li>Rosto centralizado no oval, olhando de frente.</li><li>Sem boné nem óculos escuros, com boa luz no rosto.</li></ul>
      <div class="visor"><video playsinline muted></video><canvas class="previa" hidden></canvas><div class="oval"></div></div>
      <p class="aviso" aria-live="polite">Preparando a câmera…</p>
      <div class="acoes"><button type="button" data-cancelar>Cancelar</button><button type="button" data-outra hidden>Tirar outra</button><button type="button" class="principal" data-tirar disabled>Tirar foto</button></div></div>`;
    document.head.append(estilo);
    document.body.append(raiz);
    const video = raiz.querySelector('video');
    const previa = raiz.querySelector('.previa');
    const oval = raiz.querySelector('.oval');
    const aviso = raiz.querySelector('.aviso');
    const btTirar = raiz.querySelector('[data-tirar]');
    const btOutra = raiz.querySelector('[data-outra]');
    const dizer = (texto, bom = false) => { aviso.textContent = texto; aviso.classList.toggle('bom', bom); oval.classList.toggle('bom', bom); };
    let fluxo = null;
    let vivo = true;
    let pronto = false;
    let foto = null;

    const fechar = (arquivo) => {
      vivo = false;
      fluxo?.getTracks().forEach((t) => t.stop());
      raiz.remove();
      estilo.remove();
      document.removeEventListener('keydown', aoTeclar);
      resolver(arquivo);
    };
    const aoTeclar = (e) => { if (e.key === 'Escape') fechar(null); };
    document.addEventListener('keydown', aoTeclar);
    raiz.querySelector('[data-cancelar]').addEventListener('click', () => fechar(null));

    const amostra = document.createElement('canvas');
    amostra.width = 96; amostra.height = 96;
    const fundo = document.createElement('canvas');
    fundo.width = 96; fundo.height = 128;
    let ultimo = null; // rosto do último quadro aprovado

    async function analisar() {
      const r = await humano.detect(video);
      const rosto = r.face[0];
      const q = { rostos: r.face.length, largura: video.videoWidth, altura: video.videoHeight, rosto, medidas: rosto ? medidasDoRosto(rosto.mesh) : null };
      if (rosto) {
        const [x, y, w, h] = rosto.box;
        const c = amostra.getContext('2d', { willReadFrequently: true });
        c.drawImage(video, x, y, w, h, 0, 0, 96, 96);
        Object.assign(q, luzENitidez(c.getImageData(0, 0, 96, 96).data, 96, 96));
      }
      const a = avaliarQuadro(q, { pose: 'frente' });
      if (!a.ok) return { ok: false, mensagem: a.mensagem };
      const f = fundo.getContext('2d', { willReadFrequently: true });
      f.drawImage(video, 0, 0, 96, 128);
      if (!fundoClaro(f.getImageData(0, 0, 96, 128).data, 96, 128)) return { ok: false, mensagem: 'O fundo precisa ser branco ou bem claro. Fique diante de uma parede clara.' };
      return { ok: true, rosto, mensagem: 'Perfeito. Pode tirar a foto.' };
    }

    async function ciclo() {
      while (vivo && !foto) {
        try {
          const r = await analisar();
          if (!vivo || foto) return;
          pronto = r.ok;
          ultimo = r.ok ? r.rosto : null;
          btTirar.disabled = !r.ok;
          dizer(r.mensagem, r.ok);
        } catch { /* um quadro ruim não derruba a câmera */ }
        await new Promise((ok) => setTimeout(ok, 350));
      }
    }

    function recortar() {
      const [x, y, w, h] = ultimo.box;
      const vw = video.videoWidth; const vh = video.videoHeight;
      let alto = h * 1.9; let largo = alto * 0.75;
      const f = Math.min(1, vw / largo, vh / alto);
      alto *= f; largo *= f;
      const cx = Math.min(Math.max(x + w / 2, largo / 2), vw - largo / 2);
      const cy = Math.min(Math.max(y + h / 2, alto / 2), vh - alto / 2);
      previa.width = 600; previa.height = 800;
      const c = previa.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, 600, 800);
      c.drawImage(video, cx - largo / 2, cy - alto / 2, largo, alto, 0, 0, 600, 800);
    }

    btTirar.addEventListener('click', () => {
      if (foto) { previa.toBlob((b) => fechar(b ? new File([b], 'foto-camera.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.9); return; }
      if (!pronto || !ultimo) return;
      recortar();
      foto = true;
      video.hidden = true; previa.hidden = false; oval.hidden = true;
      btTirar.textContent = 'Usar esta foto'; btTirar.disabled = false;
      btOutra.hidden = false;
      dizer('Confira a foto. O rosto está inteiro e centralizado?', true);
      oval.classList.remove('bom');
    });
    btOutra.addEventListener('click', () => {
      foto = null; pronto = false; ultimo = null;
      video.hidden = false; previa.hidden = true; oval.hidden = false; btOutra.hidden = true;
      btTirar.textContent = 'Tirar foto'; btTirar.disabled = true;
      dizer('Procurando o rosto…');
      ciclo();
    });

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem câmera');
        fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
        video.srcObject = fluxo;
        await video.play();
        dizer('Carregando a leitura do rosto…');
        await carregarModelo();
        if (!vivo) return;
        dizer('Procurando o rosto…');
        ciclo();
      } catch {
        if (!vivo) return;
        dizer('Não consegui abrir a câmera. Libere a permissão no navegador (o endereço precisa ser https) ou use “Anexar”.');
        btTirar.hidden = true;
      }
    })();
  });
}
