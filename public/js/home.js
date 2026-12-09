import { api, escapeHtml } from '/js/app.js';
import { initHeroCarousel } from '/js/hero-carousel.js';
import { createArtCarousel } from '/js/art-carousel.js';
initHeroCarousel();

const productsGrid = document.getElementById('productsGrid');
const categoryChips = document.getElementById('categoryChips');
const globalSearch = document.getElementById('globalSearch');
const sortSelect = document.getElementById('sortSelect');

let products = [];
const artsRequests = new Map();
const artCarousels = new Set();
const artObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    artObserver.unobserve(entry.target);
    startArtCarousel(entry.target);
  }
}, { rootMargin: '250px' });

function productImageMarkup(product, index) {
  if (product.customizerUrl || product.slug === 'caneca-ceramica' || product.category === 'Squeezes' || product.slug === 'relogio-azulejo' || product.slug === 'camiseta') return `
    <section class="product-art-carousel" data-product-art-carousel="${escapeHtml(product.slug)}" data-product-name="${escapeHtml(product.name)}" aria-label="Mockups de ${escapeHtml(product.name)}" aria-roledescription="carrossel">
      <img src="${product.slug === 'caneca-ceramica' ? '/img/artes/caneca-ceramica/pascoa/pascoa-01.webp' : product.image}" alt="${escapeHtml(product.name)}" width="400" height="400" loading="lazy" decoding="async">
      <div class="product-art-controls">
        <button type="button" data-art-prev aria-label="Arte anterior">‹</button>
        <button type="button" data-art-next aria-label="Próxima arte">›</button>
      </div>
    </section>`;
  return `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" width="400" height="400" loading="${index < 2 ? 'eager' : 'lazy'}" fetchpriority="${index === 0 && matchMedia('(max-width:47.99rem)').matches ? 'high' : 'auto'}" decoding="async">`;
}

async function startArtCarousel(element) {
  const slug = element.dataset.productArtCarousel;
  const endpoint = slug === 'caneca-ceramica' ? '/api/caneca-ceramica-arts' : '/api/product-arts/' + encodeURIComponent(slug);
  if (!artsRequests.has(slug)) {
    artsRequests.set(slug, api(endpoint).catch(error => { artsRequests.delete(slug); throw error; }));
  }
  try {
    const arts = await artsRequests.get(slug);
    if (!element.isConnected) return;
    if (arts.length) artCarousels.add(createArtCarousel(element, arts));
    else element.querySelector('.product-art-controls').hidden = true;
  } catch { element.querySelector('.product-art-controls').hidden = true; }
}
let currentCategory = 'Todos';
let searchText = new URLSearchParams(location.search).get('q') || '';
if (globalSearch) globalSearch.value = searchText;

const PRODUCT_ROUTES = {
  'caneca-ceramica': '/pages/caneca-ceramica.html#escolha-arte',
  'relogio-azulejo': '/pages/relogio-azulejo.html#escolha-arte',
  camiseta: '/pages/camiseta.html?categoria=natal#escolha-arte'
};

const formatBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format;

function renderChips() {
  const categories = ['Todos', ...new Set(products.map((p) => p.category))];
  categoryChips.setAttribute('aria-busy','false');
  categoryChips.innerHTML = categories
    .map((category) => `<button type="button" class="chip ${category === currentCategory ? 'active' : ''}" aria-pressed="${category === currentCategory}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`)
    .join('');

  categoryChips.querySelectorAll('.chip').forEach((button) => {
    button.onclick = () => {
      currentCategory = button.dataset.category;
      categoryChips.querySelectorAll('.chip').forEach(chip=>{const active=chip.dataset.category===currentCategory;chip.classList.toggle('active',active);chip.setAttribute('aria-pressed',String(active));});
      renderProducts();
    };
  });
}

function sortProducts(list) {
  const sorted = [...list];
  const mode = sortSelect.value;

  if (mode === 'low') sorted.sort((a, b) => a.price - b.price);
  else if (mode === 'high') sorted.sort((a, b) => b.price - a.price);
  else if (mode === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
  else sorted.sort((a, b) => Number(b.featured) - Number(a.featured));

  return sorted;
}

function productRoute(product) {
  if (product.customizerUrl) {
    try {
      const url = new URL(product.customizerUrl, location.origin);
      if (url.origin === location.origin && url.pathname.startsWith('/pages/')) return url.pathname + url.search + url.hash;
    } catch { return null; }
  }
  if (product.category === 'Squeezes') return `/pages/squeeze.html?produto=${encodeURIComponent(product.slug)}#escolha-arte`;
  return Object.hasOwn(PRODUCT_ROUTES, product.slug) ? PRODUCT_ROUTES[product.slug] : null;
}

function productActionMarkup(product) {
  return `<a class="primary-btn choose-btn" href="${escapeHtml(productRoute(product))}" aria-label="Ver + opções de ${escapeHtml(product.name)}">Ver +</a>`;
}

const fold = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function renderProducts() {
  artObserver.disconnect();
  artCarousels.forEach(carousel => carousel.destroy());
  artCarousels.clear();
  productsGrid.setAttribute('aria-busy','false');
  const term = fold(searchText.trim());
  let list = products.filter((product) => {
    const haystack = `${escapeHtml(product.name)} ${escapeHtml(product.description)} ${escapeHtml(product.category)}`.toLowerCase();
    return (currentCategory === 'Todos' || product.category === currentCategory) && fold(haystack).includes(term);
  });

  list = sortProducts(list);

  document.getElementById('productResults').textContent = `${list.length} presente${list.length === 1 ? '' : 's'} no catálogo`;
  productsGrid.innerHTML = list
    .map(
      (product, index) => `
        <article class="product-card">
          ${productImageMarkup(product, index)}
          <div class="product-body">
            <h3>${escapeHtml(product.name)}</h3>
            <p>${escapeHtml(product.description)}</p>
            <div class="product-footer">
              <div>
                <div class="price">${product.price == null ? 'Preço sob consulta' : `${product.sizePricing ? 'A partir de ' : ''}${formatBRL(product.price)}`}</div>
                <div class="meta">${escapeHtml(product.category)} • ${escapeHtml(product.meta)}</div>
              </div>
            </div>
            <div class="actions-row single-action">
              ${productActionMarkup(product)}
            </div>
          </div>
        </article>`
    )
    .join('') || '<div class="empty-state"><h3>Nenhum presente encontrado</h3><p>Tente outro termo ou selecione outra categoria.</p><button class="ghost-btn" id="clearProductFilters" type="button">Limpar filtros</button></div>';
  document.getElementById('clearProductFilters')?.addEventListener('click', () => {currentCategory='Todos';searchText='';globalSearch.value='';renderChips();renderProducts();});
  productsGrid.querySelectorAll('[data-product-art-carousel]').forEach(element => artObserver.observe(element));
}

async function init() {
  products = (await api('/api/products')).filter(product => productRoute(product));
  renderChips();
  renderProducts();
}

let searchTimer;
globalSearch?.addEventListener('input', (event) => {
  searchText = event.target.value;
  clearTimeout(searchTimer);searchTimer=setTimeout(renderProducts,120);
});

sortSelect?.addEventListener('change', renderProducts);

init().catch(() => {
  productsGrid.setAttribute('aria-busy','false');
  categoryChips.setAttribute('aria-busy','false');
  document.getElementById('productResults').textContent='Não foi possível carregar o catálogo.';
  const retry = document.createElement('button');
  retry.className = 'ghost-btn';
  retry.textContent = 'Recarregar catálogo';
  retry.addEventListener('click', () => location.reload());
  productsGrid.replaceChildren(retry);
});
