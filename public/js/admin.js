import { orderStatusMessage } from '/js/order-status-message.js';
import { orderArtwork, bindArtworkDownloads } from '/js/order-artwork.js';
import { api, getSession, escapeHtml, paymentLabel } from '/js/app.js';
import { createModal } from '/js/modal.js';
const adminOrders=document.getElementById('adminOrders');
const adminSummary=document.getElementById('adminSummary');
const feedback=document.getElementById('adminFeedback');
const statusFilters=document.getElementById('statusFilters');
const refreshBtn=document.getElementById('refreshAdminBtn');
const modal=document.getElementById('newSaleModal');
const modalText=document.getElementById('newSaleText');
const modalList=document.getElementById('newSaleList');
const ackBtn=document.getElementById('ackNewSaleBtn');
const notificationModal=createModal(modal,ackBtn);
const statuses=['todos','aguardando_pagamento','aguardando_processamento','em_producao','enviado','entregue','cancelado'];
let currentFilter='todos';
let renderRevision = 0;

function formatBRL(v){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v||0)}
function formatStatus(status){return String(status||'').replaceAll('_',' ')}
function formatDate(date){return new Date(date).toLocaleString('pt-BR')}
function pill(status){return `<span class="status-pill status-${escapeHtml(status)}">${escapeHtml(formatStatus(status))}</span>`}

function buyerContact(order) {
  const { subject, text } = orderStatusMessage(order, location.origin);
  const email = order.customer?.email;
  const phone = /^55\d{10,11}$/.test(order.customer?.phone ?? '') ? order.customer.phone : '';
  const whatsapp = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  const mailto = email && `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  return `
    ${mailto ? `<a class="ghost-btn" href="${escapeHtml(mailto)}">E-mail ao comprador</a>` : ''}
    <a class="ghost-btn" href="${escapeHtml(whatsapp)}" target="_blank" rel="noopener">WhatsApp ao comprador</a>
  `;
}

function orderPackaging(order) {
  const quoted = order.shipping?.parcels;
  const boxes = quoted?.length ? quoted : order.suggestedBoxes;
  if (!boxes?.length) return '<div><strong>Caixas</strong><div>Não foi possível sugerir uma caixa. Confira as medidas e o peso dos itens em Frete e caixas.</div></div>';
  const title = quoted?.length ? 'Volumes cotados' : 'Embalagem sugerida';
  return `<div><strong>${title}</strong><ul>${boxes.map(box => {
    const size = `${box.lengthCm} × ${box.widthCm} × ${box.heightCm} cm`;
    const contents = Object.entries(box.products ?? {}).map(([id, quantity]) =>
      `${quantity} × ${order.items.find(item => item.productId === id)?.name?.split(' • ')[0] ?? id}`).join(', ');
    const label = box.estimatedBox ? 'Caixa sugerida' : `Caixa ${box.boxId}`;
    const description = box.boxId ? `${label} · ${size} externos · ${box.weightGrams} g com embalagem`
      : `${size} internos mínimos · ${box.weightGrams} g em produtos`;
    const inner = box.estimatedBox ? `${box.innerLengthCm} × ${box.innerWidthCm} × ${box.innerHeightCm} cm internos mínimos` : null;
    return `<li>${escapeHtml([description, inner, box.fragile && 'Frágil', box.estimated && 'Medidas estimadas', contents].filter(Boolean).join(' · '))}</li>`;
  }).join('')}</ul></div>`;
}

function buildFilters(){
  statusFilters.innerHTML=statuses.map(status=>`<button type="button" class="chip ${status===currentFilter?'active':''}" aria-pressed="${status===currentFilter}" data-status="${status}">${status==='todos'?'Todos':formatStatus(status)}</button>`).join('');
  statusFilters.querySelectorAll('[data-status]').forEach(btn=>btn.onclick=()=>{currentFilter=btn.dataset.status;statusFilters.querySelectorAll('[data-status]').forEach(filter=>{const active=filter.dataset.status===currentFilter;filter.classList.toggle('active',active);filter.setAttribute('aria-pressed',String(active));});render();});
}

async function checkNewSales(){
  try{
    const info=await api('/api/admin/notifications/new-sales');
    if(!info.hasNewSales) return;
    modalText.textContent=info.count===1?'Entrou 1 novo pedido desde a última vez que você visualizou o painel.':'Entraram '+info.count+' novos pedidos desde a última vez que você visualizou o painel.';
    modalList.innerHTML=info.orders.map(order=>`<div class="modal-order"><strong>Pedido ${escapeHtml(order.id.slice(0,8))}</strong><span>${escapeHtml(order.customerName)}</span><small>${formatBRL(order.total)} • ${formatDate(order.createdAt)}</small></div>`).join('');
    notificationModal.open();
  }catch(err){console.error(err)}
}

async function acknowledgeNewSales(){
  await api('/api/admin/notifications/new-sales/ack',{method:'POST'});
  notificationModal.close();
}

async function render(){
  const session=getSession();
  if(!session){location.href='/pages/login.html'; return;}
  if(session.user?.role!=='admin'){location.href='/pages/pedidos.html'; return;}
  const revision = ++renderRevision;
  try{
    const query=currentFilter==='todos'?'':`?status=${encodeURIComponent(currentFilter)}`;
    const data=await api(`/api/admin/orders${query}`);
    if (revision !== renderRevision) return;
    const { total, approved, inProduction, gross } = data.summary;
    adminSummary.innerHTML=`
      <div class="tile"><strong>${total}</strong><span>Pedidos totais</span></div>
      <div class="tile"><strong>${approved}</strong><span>Vendas registradas</span></div>
      <div class="tile"><strong>${inProduction}</strong><span>Em produção</span></div>
      <div class="tile"><strong>${formatBRL(gross)}</strong><span>Faturamento bruto</span></div>`;

    if(!data.orders.length){
      adminOrders.innerHTML='<article class="empty-state"><strong>Nenhum pedido neste filtro.</strong><span>Troque o status acima ou aguarde novas vendas.</span></article>';
      return;
    }

    adminOrders.innerHTML=data.orders.map(order=>`<article class="order-card">      <header>        <div>          <strong>Pedido ${escapeHtml(order.id.slice(0,8))}</strong>          <div class="feedback">${escapeHtml(order.customer.name)} • ${escapeHtml(order.customer.email)}</div>        </div>        <div class="order-pill-group">${pill(order.orderStatus)} ${escapeHtml(order.paymentStatus === 'approved' && !order.paymentVerified ? 'Confirmação do pagamento pendente' : paymentLabel(order.paymentStatus))}</div>      </header>      <div class="order-meta">        <div><strong>Total</strong><div>${formatBRL(order.total)}</div></div>${order.discount ? `<div><strong>Cupom</strong><div>${escapeHtml(order.couponCode)} · − ${formatBRL(order.discount)}</div></div>` : ''}        <div><strong>Itens</strong><div>${escapeHtml(order.items.map(item=>`${item.quantity}x ${item.name}`).join(', '))}</div></div>        <div><strong>Entrega</strong><div>${escapeHtml(order.shipping?.label || '—')}</div></div>        ${orderPackaging(order)}
        ${order.shipping?.address ? `<div><strong>Endereço</strong><div>${escapeHtml([order.shipping.address.street, order.shipping.address.number, order.shipping.address.district, order.shipping.address.city, order.shipping.address.state, order.shipping.cep, order.shipping.address.complement].filter(Boolean).join(', '))}</div></div>` : ''}<div><strong>Criado em</strong><div>${formatDate(order.createdAt)}</div></div>        <div><strong>Última atualização</strong><div>${formatDate(order.updatedAt||order.createdAt)}</div></div>      </div>      ${orderArtwork(order, true)}<div class="admin-order-actions">        <select class="admin-select" aria-label="Status do pedido ${escapeHtml(order.id.slice(0,8))}" data-id="${escapeHtml(order.id)}">${statuses.filter(s=>s!=='todos').map(s=>`<option value="${s}" ${order.orderStatus===s?'selected':''}>${formatStatus(s)}</option>`).join('')}</select>        ${['pac', 'sedex'].includes(order.shipping?.id) ? `<label>Código de rastreio dos Correios<input class="field order-tracking" value="${escapeHtml(order.trackingCode || '')}" maxlength="13" placeholder="AA123456789BR"></label>` : ''}        <button class="primary-btn save-status" data-id="${escapeHtml(order.id)}">Salvar status</button>        <button class="ghost-btn sync-payment" type="button" data-id="${escapeHtml(order.id)}">Atualizar pagamento</button>        ${buyerContact(order)} ${order.whatsappUrl?`<a class="ghost-btn" href="${escapeHtml(order.whatsappUrl)}" target="_blank" rel="noopener">Notificar vendedor ativo</a>`:''}      </div>    </article>`).join('');

    bindArtworkDownloads(adminOrders, feedback);
    adminOrders.querySelectorAll('.sync-payment').forEach(button => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          const order = await api(`/api/admin/orders/${encodeURIComponent(button.dataset.id)}/sync-payment`, { method: 'POST' });
          await render();
          feedback.className = 'feedback success';
          feedback.textContent = order.paymentVerified ? paymentLabel(order.paymentStatus) : 'Pagamento ainda não confirmado.';
        } catch (error) {
          feedback.className = 'feedback error';
          feedback.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      };
    });
    adminOrders.querySelectorAll('.save-status').forEach(btn=>btn.onclick=async()=>{
      const id=btn.dataset.id;
      const select=adminOrders.querySelector(`select[data-id="${id}"]`);
      const tracking = btn.closest('.admin-order-actions').querySelector('.order-tracking');
      btn.disabled=true;
      btn.textContent='Salvando...';
      try{
        await api(`/api/admin/orders/${id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderStatus:select.value, ...(tracking && { trackingCode: tracking.value })})});
        feedback.className='feedback success';
        feedback.textContent='Status atualizado e salvo com sucesso.';
        await render();
      }catch(err){
        feedback.className='feedback error';
        feedback.textContent=err.message;
        btn.disabled=false;
        btn.textContent='Salvar status';
      }
    });
  }catch(err){
    feedback.className='feedback error';
    if (revision !== renderRevision) return;
    if (err.status === 401) return location.assign('/pages/login.html');
    feedback.textContent=err.message;
  }
}

refreshBtn?.addEventListener('click', render);
ackBtn?.addEventListener('click', async()=>{try{await acknowledgeNewSales();}catch(err){feedback.className='feedback error'; feedback.textContent=err.message;}});
buildFilters();
await render();
await checkNewSales();

const syncArtsBtn = document.getElementById('syncArtsBtn');
const syncArtsFeedback = document.getElementById('syncArtsFeedback');
try {
  const status = await api('/api/admin/arts/status');
  document.getElementById('syncArtsNotice').textContent = status.message;
  syncArtsBtn.disabled = !status.enabled;
} catch {
  document.getElementById('syncArtsNotice').textContent = 'Não foi possível verificar a disponibilidade da sincronização.';
}
syncArtsBtn?.addEventListener('click', async () => {
  syncArtsBtn.disabled = true;
  syncArtsBtn.textContent = 'Sincronizando...';
  syncArtsFeedback.className = 'feedback';
  syncArtsFeedback.textContent = 'Descobrindo categorias e consultando as imagens da coleção...';
  try {
    const result = await api('/api/admin/arts/sync', { method: 'POST' });
    syncArtsFeedback.className = 'feedback success';
    syncArtsFeedback.textContent = `${result.added} novas, ${result.updated} atualizadas, ${result.unchanged} sem alterações. Total sincronizado: ${result.total}.`;
    try { document.getElementById('syncArtsNotice').textContent = (await api('/api/admin/arts/status')).message; } catch { /* A saved sync remains successful if status refresh fails. */ }
  } catch (error) {
    syncArtsFeedback.className = 'feedback error';
    syncArtsFeedback.textContent = error.message;
  } finally {
    syncArtsBtn.disabled = false;
    syncArtsBtn.textContent = 'Sincronizar artes';
  }
});
