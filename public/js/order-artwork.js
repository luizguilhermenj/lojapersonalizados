import { authHeaders, escapeHtml } from '/js/app.js';

export function orderArtwork(order, includePlacement = false) {
  const custom = order.items.filter(item => item.personalization);
  if (!custom.length) return '';
  return `<div class="stack compact"><strong>Arquivos de personalização</strong>${custom.map(item => {
    const { uploadId, mode, x, y, scale } = item.personalization;
    const url = `/api/orders/${encodeURIComponent(order.id)}/artwork/${encodeURIComponent(uploadId)}`;
    const placement = includePlacement
      ? `<small>${mode === 'face' ? 'Foto na arte do catálogo' : 'Arte própria'} · posição ${x}% × ${y}% · tamanho ${scale}%</small>` : '';
    return `<div class="stack compact"><span>${escapeHtml(item.name)}</span>${placement}
      <button type="button" class="ghost-btn" data-artwork-url="${escapeHtml(url)}">Baixar imagem enviada</button></div>`;
  }).join('')}</div>`;
}

export function bindArtworkDownloads(container, feedback) {
  container.querySelectorAll('button[data-artwork-url]').forEach(button => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        const response = await fetch(button.dataset.artworkUrl, { headers: authHeaders() });
        if (!response.ok) throw new Error('A imagem do pedido está indisponível.');
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = 'arte-personalizada.png';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        feedback.className = 'feedback error';
        feedback.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
  });
}
