import { api } from '/js/app.js';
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

function productImageMarkup(product, index) {
  if (product.customizerUrl || product.slug === 'caneca-ceramica' || product.category === 'Squeezes' || product.slug === 'relogio-azulejo' || product.slug === 'camiseta') return `
    <section class="product-art-carousel" data-product-art-carousel="${product.slug}" data-product-name="${product.name}" aria-label="Mockups de ${product.name}" aria-roledescription="carrossel">
      <img src="${product.slug === 'caneca-ceramica' ? '/img/artes/caneca-ceramica/pascoa/pascoa-01.webp' : product.image}" alt="${product.name}" width="400" height="400" loading="lazy" decoding="async">
      <div class="product-art-controls">
        <button type="button" data-art-prev aria-label="Arte anterior">‹</button>
        <button type="button" data-art-next aria-label="Próxima arte">›</button>
      </div>
    </section>`;
  return `<img src="${product.image}" alt="${product.name}" width="400" height="400" loading="${index < 2 ? 'eager' : 'lazy'}" fetchpriority="${index === 0 && matchMedia('(max-width:47.99rem)').matches ? 'high' : 'auto'}" decoding="async">`;
}

async function startArtCarousel(element) {
  const slug = element.dataset.productArtCarousel;
  const endpoint = slug === 'caneca-ceramica' ? '/api/caneca-ceramica-arts' : '/api/product-arts/' + slug;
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

function formatBRL(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

function renderChips() {
  const categories = ['Todos', ...new Set(products.map((p) => p.category))];
  categoryChips.setAttribute('aria-busy','false');
  categoryChips.innerHTML = categories
    .map((category) => `<button type="button" class="chip ${category === currentCategory ? 'active' : ''}" aria-pressed="${category === currentCategory}" data-category="${category}">${category}</button>`)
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

function productActionMarkup(product) {
  const route = product.customizerUrl ?? (product.category === 'Squeezes' ? '/pages/squeeze.html?produto=' + product.slug + '#escolha-arte' : PRODUCT_ROUTES[product.slug]);
  if (route) {
    return `<a class="primary-btn choose-btn" href="${route}">${product.slug === 'camiseta' ? 'Ver estampas' : 'Quero esta'}</a>`;
  }
  return `<button class="ghost-btn soon-btn" type="button" data-name="${product.name}">Em breve</button>`;
}

const fold = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function renderProducts() {
  artCarousels.forEach(carousel => carousel.destroy());
  artCarousels.clear();
  productsGrid.setAttribute('aria-busy','false');
  let list = products.filter((product) => {
    const haystack = `${product.name} ${product.description} ${product.category}`.toLowerCase();
    return (currentCategory === 'Todos' || product.category === currentCategory) && fold(haystack).includes(fold(searchText.trim()));
  });

  list = sortProducts(list);

  document.getElementById('productResults').textContent = `${list.length} presente${list.length === 1 ? '' : 's'} no catálogo`;
  productsGrid.innerHTML = list
    .map(
      (product, index) => `
        <article class="product-card">
          ${productImageMarkup(product, index)}
          <div class="product-body">
            <h3>${product.name}</h3>
            <p>${product.description}</p>
            <div class="product-footer">
              <div>
                <div class="price">${product.price == null ? 'Preço sob consulta' : formatBRL(product.price)}</div>
                <div class="meta">${product.category} • ${product.meta}</div>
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
  productsGrid.querySelectorAll('[data-product-art-carousel]').forEach(startArtCarousel);

  productsGrid.querySelectorAll('.soon-btn').forEach((button) => {
    button.onclick = () => {
      button.textContent = 'Logo teremos';
      window.setTimeout(() => {
        button.textContent = 'Em breve';
      }, 1300);
    };
  });
}

async function init() {
  products = await api('/api/products');
  renderChips();
  renderProducts();
}

let searchTimer;
globalSearch?.addEventListener('input', (event) => {
  searchText = event.target.value;
  clearTimeout(searchTimer);searchTimer=setTimeout(renderProducts,120);
});

sortSelect?.addEventListener('change', renderProducts);

init().catch((error) => {
  productsGrid.setAttribute('aria-busy','false');
  categoryChips.setAttribute('aria-busy','false');
  document.getElementById('productResults').textContent='Não foi possível carregar o catálogo.';
  productsGrid.innerHTML = `<p class="feedback error">${error.message}</p>`;
});
