import { api, getSession } from '/js/app.js';

const mugIds = new Set(['caneca-ceramica', 'caneca-chopp']);
export const canCustomizeMug = product => mugIds.has(product?.id);

export function createArtworkEditor(dialog) {
  const container = dialog.querySelector('#mugArtEditor');
  container.innerHTML = `
    <label><input type="checkbox" name="face"> Adicionar um rosto à arte</label>
    <fieldset class="stack compact" hidden>
      <legend>Imagem da personalização</legend>
      <label>Enviar imagem<input type="file" accept="image/png,image/jpeg,image/webp"></label>
      <label>Posição horizontal<input name="x" type="range" min="0" max="100" value="50"></label>
      <label>Posição vertical<input name="y" type="range" min="0" max="100" value="50"></label>
      <label>Tamanho da imagem<input name="scale" type="range" min="10" max="100" value="24"></label>
      <a class="ghost-btn" href="/pages/login.html" target="_blank" rel="noopener" hidden>Entrar em outra aba para enviar</a>
    </fieldset>`;
  const stage = dialog.querySelector('.art-dialog-stage');
  const overlay = stage.querySelector('.art-dialog-overlay');
  const input = container.querySelector('[type="file"]');
  const face = container.querySelector('[name="face"]');
  const fields = container.querySelector('fieldset');
  const login = fields.querySelector('a');
  const [x, y, scale] = fields.querySelectorAll('[type="range"]');
  const error = dialog.querySelector('#artPurchaseError');
  let mode = null;
  let objectUrl;

  function clearImage() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    overlay.removeAttribute('src');
    overlay.hidden = true;
  }
  function position() {
    overlay.style.setProperty('--art-x', `${x.value}%`);
    overlay.style.setProperty('--art-y', `${y.value}%`);
    overlay.style.setProperty('--art-size', `${scale.value}%`);
  }
  function setMode(next) {
    mode = next;
    input.value = '';
    clearImage();
    fields.hidden = !mode;
    input.required = Boolean(mode);
    stage.dataset.personalization = mode || '';
    x.value = y.value = '50';
    scale.value = mode === 'own' ? '46' : '24';
    login.hidden = Boolean(getSession());
    position();
    error.hidden = true;
  }
  input.addEventListener('change', () => {
    clearImage();
    const file = input.files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 6 * 1024 * 1024) {
      input.value = '';
      error.textContent = 'Envie uma imagem PNG, JPEG ou WebP de até 6 MB.';
      error.hidden = false;
      return;
    }
    objectUrl = URL.createObjectURL(file);
    overlay.src = objectUrl;
    overlay.hidden = false;
    error.hidden = true;
  });
  overlay.addEventListener('error', () => {
    if (!objectUrl) return;
    clearImage();
    input.value = '';
    error.textContent = 'Não foi possível abrir esta imagem.';
    error.hidden = false;
  });
  for (const control of [x, y, scale]) control.addEventListener('input', position);
  face.addEventListener('change', () => setMode(face.checked ? 'face' : null));
  dialog.addEventListener('close', () => setMode(null));

  return {
    configure(product, purchase, own) {
      container.hidden = !purchase || !canCustomizeMug(product);
      face.closest('label').hidden = own;
      face.checked = false;
      setMode(own ? 'own' : null);
    },
    async upload() {
      if (!mode) return null;
      if (!getSession()) {
        login.hidden = false;
        login.focus();
        throw new Error('Entre na sua conta em outra aba para enviar a imagem. Sua prévia ficará aberta aqui.');
      }
      const file = input.files[0];
      if (!file) throw new Error('Selecione uma imagem para personalizar sua caneca.');
      const selection = { mode, x: x.valueAsNumber, y: y.valueAsNumber, scale: scale.valueAsNumber };
      const result = await api('/api/artwork', { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      if (!getSession()) throw new Error('Sua sessão terminou. Entre novamente para continuar.');
      return { ...selection, uploadId: result.id };
    }
  };
}
