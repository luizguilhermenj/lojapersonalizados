import { addToCart, api, businessDays } from '/js/app.js';
import { ART_CATEGORIES, buildCategories, filterArts, categoryPath as pathForCategory } from '/js/art-categories.js';

const artGrid = document.getElementById('artGrid');
const themeFilters = document.getElementById('themeFilters');
const filterSummary = document.getElementById('filterSummary');
const selectedMockup = document.getElementById('selectedMockup');
const selectedArtName = document.getElementById('selectedArtName');
const selectedArtDescription = document.getElementById('selectedArtDescription');
const selectedThemeEyebrow = document.getElementById('selectedThemeEyebrow');
const totalArtsLabel = document.getElementById('totalArtsLabel');
const purchaseFeedback = document.getElementById('customizerFeedback');
const purchaseButtons = [...document.querySelectorAll('[data-add-art]')];
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
let quantity = 1;
let feedbackTimer;

const artDialog = document.createElement('dialog');
artDialog.className = 'card art-dialog';
artDialog.setAttribute('aria-labelledby', 'artDialogTitle');
artDialog.innerHTML = `
  <div class="art-dialog-heading">
    <h2 id="artDialogTitle"></h2>
    <button class="ghost-btn" type="button" data-close-art aria-label="Fechar" autofocus>×</button>
  </div>
  <img class="art-dialog-image" alt="" width="800" height="800">
  <form class="stack compact" id="artPurchaseForm">
    <div class="product-quantity">
      <button class="ghost-btn" type="button" aria-label="Diminuir quantidade">−</button>
      <label>Quantidade<input type="number" min="1" max="100" step="1" inputmode="numeric" value="1" required></label>
      <button class="ghost-btn" type="button" aria-label="Aumentar quantidade">+</button>
    </div>
    <p id="artPurchaseTotal"></p>
    <button class="primary-btn" type="submit">Adicionar ao carrinho</button>
    <p id="artPurchaseError" class="feedback error" role="alert" hidden></p>
  </form>`;
document.body.append(artDialog);
const purchaseForm = artDialog.querySelector('form');
const quantityInput = purchaseForm.querySelector('input');
const [decrease, increase] = purchaseForm.querySelectorAll('.product-quantity button');
const dialogError = document.getElementById('artPurchaseError');

function updateQuantity(value) {
  quantity = value;
  const valid = Number.isInteger(value) && value >= 1 && value <= 100;
  decrease.disabled = !valid || value === 1;
  increase.disabled = !valid || value === 100;
  document.getElementById('artPurchaseTotal').textContent = valid && baseProduct?.price != null
    ? money.format(baseProduct.price * value) : '';
  dialogError.hidden = true;
  document.dispatchEvent(new Event('artize:quantity-change'));
}

function stepQuantity(step) {
  quantityInput.value = quantity + step;
  updateQuantity(quantityInput.valueAsNumber);
}

decrease.addEventListener('click', () => stepQuantity(-1));
increase.addEventListener('click', () => stepQuantity(1));
quantityInput.addEventListener('input', () => updateQuantity(quantityInput.valueAsNumber));
artDialog.querySelector('[data-close-art]').addEventListener('click', () => artDialog.close());

function showArtDialog(art, purchase) {
  if (!art || (purchase && baseProduct?.price == null)) return;
  const keepQuantity = selectedArt?.id === art.id && Number.isInteger(quantity) && quantity >= 1 && quantity <= 100;
  selectedArt = art;
  syncSelectedArt();
  document.getElementById('artDialogTitle').textContent = artLabel(art);
  const image = artDialog.querySelector('img');
  image.src = previews[art.id]?.preview || art.image;
  image.alt = `${baseProduct.name} com ${artLabel(art)}`;
  purchaseForm.hidden = !purchase;
  if (purchase || !keepQuantity) {
    quantityInput.value = keepQuantity ? quantity : 1;
    updateQuantity(quantityInput.valueAsNumber);
  }
  artDialog.showModal();
}

let baseProduct;

let THEMES = ART_CATEGORIES;
const categoryPath = (category, subcategory = 'todos') => pathForCategory(category, subcategory, THEMES);

let arts = [];
let selectedArt = null;
let currentTheme = 'todos';
let currentSubcategory = 'todos';
const initialFilters = new URLSearchParams(location.search);
let previews = {};
const cards = new Map();
let activeCard;
const pageSize = 24;
let visibleCount = pageSize;
const loadMore = document.getElementById('loadMoreArts');

function getThemeLabel(themeId) {
  return THEMES.find((theme) => theme.id === themeId)?.label || 'Todas';
}

function getThemeCount(themeId) {
  if (themeId === 'todos') return arts.length;
  return arts.filter((art) => art.theme === themeId).length;
}

function getFilteredArts() {
  return filterArts(arts, currentTheme, currentSubcategory);
}

function updateThemeUi(filteredCount) {
  if (filterSummary) {
    filterSummary.textContent = currentTheme === 'todos'
      ? `Mostrando todas as ${filteredCount} artes disponíveis.`
      : filteredCount ? `${categoryPath(currentTheme, currentSubcategory)} · ${filteredCount} artes disponíveis.`
      : `${categoryPath(currentTheme, currentSubcategory)} · Em breve`;
  }

  if (selectedThemeEyebrow) {
    selectedThemeEyebrow.textContent = currentTheme === 'todos'
      ? 'Coleções temáticas'
      : `Coleção ${categoryPath(currentTheme, currentSubcategory)}`;
  }

  if (totalArtsLabel) {
    totalArtsLabel.textContent = currentTheme === 'todos'
      ? `${filteredCount} artes disponíveis`
      : filteredCount ? `${filteredCount} artes em ${categoryPath(currentTheme, currentSubcategory)}` : 'Uma nova coleção está chegando';
  }
}

function artLabel(art) {
  if (shirtPage) return art.name;
  const source = art.public_id?.split('/').pop() || '';
  const number = source.match(/^(\d+)(?:[_ .-]|$)/)?.[1] || (!art.asset_id && art.id.match(/-(\d+)$/)?.[1]);
  const reference = number ? number.padStart(2, '0') : String(art.asset_id || art.id).replace(/[^a-z0-9]/gi,'').slice(0,6).toUpperCase();
  return categoryPath(art.theme, art.subcategory) + ' · Arte ' + reference;
}

function syncSelectedArt() {
  selectedMockup.hidden = !selectedArt;
  const emptyPreview = document.getElementById('previewEmpty');
  emptyPreview.hidden = Boolean(selectedArt);
  document.getElementById('previewEmptyCategory').textContent = categoryPath(currentTheme, currentSubcategory);
  document.querySelectorAll('[data-add-art]').forEach(button => button.disabled = !selectedArt || baseProduct?.price == null);
  if (!selectedArt) {
    selectedMockup?.removeAttribute('src');
    activeCard?.classList.remove('active');
    activeCard = null;
    if (selectedArtName) selectedArtName.textContent = 'Escolha outra coleção enquanto as novidades chegam';
    if (selectedArtDescription) selectedArtDescription.textContent = 'Coleção ainda indisponível nesta homologação.';
    return;
  }

  if (selectedMockup) {
    const nextImage=previews[selectedArt.id]?.preview || selectedArt.image;
    if(selectedMockup.getAttribute('src')!==nextImage)selectedMockup.src = nextImage;
    selectedMockup.width = selectedMockup.height = 800;
    selectedMockup.alt = `${baseProduct.name} com ${artLabel(selectedArt)}`;
  }

  if (selectedArtName) selectedArtName.textContent = artLabel(selectedArt);
  if (selectedArtDescription) selectedArtDescription.textContent = '';
  for (const card of new Set([activeCard,cards.get(selectedArt.id)])) {
    if(!card)continue;
    const active = card.dataset.artId === selectedArt.id;
    card.classList.toggle('active', active);
  }
  activeCard=cards.get(selectedArt.id);
}

function renderThemeFilters() {
  if (!themeFilters) return;

  themeFilters.replaceChildren();
  for (const theme of THEMES.filter(theme => theme.id === 'todos' || theme.id === 'natal' || theme.upcoming || getThemeCount(theme.id) > 0)) {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'chip'; button.classList.toggle('active', theme.id === currentTheme);
    button.setAttribute('aria-pressed', String(theme.id === currentTheme)); button.dataset.theme = theme.id;
    button.textContent = theme.label + (theme.upcoming && !getThemeCount(theme.id) ? ' · Novo' : ` (${getThemeCount(theme.id)})`);
    themeFilters.append(button);
  }

  themeFilters.querySelectorAll('.chip').forEach((button) => {
    button.addEventListener('click', () => {
      currentTheme = button.dataset.theme;
      currentSubcategory = 'todos';
      renderSubcategoryFilters();
      const filtered = getFilteredArts();

      if (!filtered.some((art) => art.id === selectedArt?.id)) {
        selectedArt = filtered[0] || null;
        syncSelectedArt();
      }

      updateThemeUi(filtered.length);
      themeFilters.querySelectorAll('[data-theme]').forEach(chip => {const active=chip.dataset.theme===currentTheme;chip.classList.toggle('active',active);chip.setAttribute('aria-pressed',String(active));});
      visibleCount = pageSize;
      renderArts();
    });
  });
}

function renderSubcategoryFilters() {
  const panel = document.getElementById('subcategoryPanel');
  const filters = document.getElementById('subcategoryFilters');
  const category = THEMES.find(theme => theme.id === currentTheme);
  panel.hidden = !category?.subcategories?.length;
  if (panel.hidden) { filters.replaceChildren(); return; }
  document.getElementById('subcategoryTitle').textContent = `Explore ${category.label}`;
  filters.replaceChildren();
  for (const subcategory of [{ id:'todos', label:`Todas de ${category.label}` }, ...category.subcategories]) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'chip subcategory-chip';
    button.dataset.subcategory = subcategory.id;
    const count = filterArts(arts, currentTheme, subcategory.id).length;
    button.textContent = subcategory.label + (getThemeCount(currentTheme) ? ` (${count})` : '');
    button.setAttribute('aria-pressed', String(currentSubcategory === subcategory.id));
    button.classList.toggle('active', currentSubcategory === subcategory.id);
    button.addEventListener('click', () => {
      currentSubcategory = subcategory.id; visibleCount = pageSize;
      const filtered = getFilteredArts();
      if (!filtered.some(art => art.id === selectedArt?.id)) selectedArt = filtered[0] || null;
      filters.querySelectorAll('button').forEach(chip => {
        const active = chip.dataset.subcategory === currentSubcategory;
        chip.classList.toggle('active', active); chip.setAttribute('aria-pressed', String(active));
      });
      renderArts();
    });
    filters.append(button);
  }
}

function thumbnail(image) {
  try {const url=new URL(image);if(url.hostname==='res.cloudinary.com' && url.pathname.startsWith('/etoqnuvw/image/upload/'))return image.replace('/image/upload/','/image/upload/c_limit,w_640,q_auto,f_auto/');} catch {}
  return image;
}
function createCard(art) {
  const card = document.createElement('article');
  card.className = 'art-card';
  card.dataset.artId = art.id;
  const image = document.createElement('img');
  const preview = previews[art.id];
  image.src = preview?.small || thumbnail(art.image);
  if (preview) {image.srcset = `${preview.small} 200w, ${preview.medium} 400w`;image.sizes = '(min-width:1024px) 240px, (min-width:768px) 30vw, 44vw';}
  image.alt = '';image.width = image.height = 400;image.loading = 'lazy';image.decoding = 'async';
  const actions = document.createElement('div');
  actions.className = 'art-card-actions';
  const previewButton = document.createElement('button');
  Object.assign(previewButton, { type: 'button', className: 'ghost-btn', textContent: 'Ver prévia' });
  previewButton.setAttribute('aria-label', `Ver prévia de ${artLabel(art)}`);
  previewButton.addEventListener('click', () => showArtDialog(art, false));
  actions.append(previewButton);
  if (baseProduct.price != null) {
    const cart = document.createElement('button');
    Object.assign(cart, { type: 'button', className: 'primary-btn art-card-buy' });
    cart.setAttribute('aria-label', `Adicionar ao carrinho: ${artLabel(art)}`);
    cart.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 7h14l1 14H4L5 7Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>';
    cart.addEventListener('click', () => showArtDialog(art, true));
    actions.append(cart);
  }
  card.append(image, actions);
  cards.set(art.id,card);return card;
}
function renderArts() {
  const filtered = getFilteredArts();
  updateThemeUi(filtered.length);
  const visible = filtered.slice(0,visibleCount);
  // Reutiliza nós entre filtros; selecionar não passa por esta função.
  artGrid.replaceChildren(...visible.map(art => cards.get(art.id) || createCard(art)));
  if (!filtered.length) {
    const empty = document.createElement('div'); empty.className = 'arts-empty';
    const title = document.createElement('h3'); title.textContent = `${categoryPath(currentTheme, currentSubcategory)}: novas artes em breve`;
    const message = document.createElement('p'); message.textContent = 'Estamos preparando esta coleção. Enquanto isso, descubra as artes das outras categorias.';
    const back = document.createElement('button'); back.type = 'button'; back.className = 'ghost-btn'; back.textContent = 'Ver todas as artes';
    back.addEventListener('click', () => { currentTheme = 'todos'; currentSubcategory = 'todos'; visibleCount = pageSize; selectedArt = arts[0] || null; renderThemeFilters(); renderSubcategoryFilters(); renderArts(); });
    empty.append(title, message, back); artGrid.append(empty);
  }
  loadMore.hidden = visible.length >= filtered.length;
  loadMore.textContent = `Mostrar mais artes (${visible.length} de ${filtered.length})`;
  syncSelectedArt();
}
loadMore.addEventListener('click', () => {const firstNew=visibleCount;visibleCount += pageSize;renderArts();const art=getFilteredArts()[firstNew];if(art)cards.get(art.id)?.querySelector('button').focus({preventScroll:true});});

const shirtPage = document.body.hasAttribute('data-shirt-page');
const clockPage = document.body.hasAttribute('data-clock-page');
const customProductPage = document.body.hasAttribute('data-custom-product-page');
const productGallery = customProductPage || shirtPage || clockPage || document.body.hasAttribute('data-squeeze-page');
const galleryCategory = shirtPage ? 'Camisetas' : clockPage ? 'Relógios' : 'Squeezes';
const productSlug = !productGallery ? 'caneca-ceramica' : shirtPage ? 'camiseta' : clockPage ? 'relogio-azulejo' : initialFilters.get('produto') || (customProductPage ? '' : 'squeeze-aluminio');

function addPurchaseDetails(product) {
  const section = document.createElement('div');
  section.className = 'stack compact';
  const details = document.createElement('p');
  const specs = [
    ['Material', product.specifications?.material],
    ['Capacidade', product.specifications?.capacity],
    ['Dimensões', product.specifications?.dimensions]
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join(' · ');
  details.textContent = [specs || product.meta, product.productionDays
    ? `Produção em até ${businessDays(product.productionDays)} após confirmação do pagamento.`
    : 'Prazo de produção a confirmar com a loja.'].filter(Boolean).join(' · ');
  section.append(details);
  if (product.price != null) {
    const form = document.createElement('form');
    form.className = 'stack compact';
    const label = document.createElement('label');
    label.textContent = 'CEP para simular o frete';
    const cep = document.createElement('input');
    Object.assign(cep, { className: 'field', inputMode: 'numeric', autocomplete: 'postal-code',
      placeholder: '00000-000', maxLength: 9, pattern: '[0-9]{5}-?[0-9]{3}', required: true });
    label.append(cep);
    const button = document.createElement('button');
    Object.assign(button, { className: 'ghost-btn', type: 'submit', textContent: 'Simular frete' });
    const result = document.createElement('div');
    result.setAttribute('role', 'status');
    form.append(label, button, result);
    let revision = 0;
    function clearFreightQuote() {
      revision++;
      result.textContent = '';
      button.disabled = false;
    }
    cep.addEventListener('input', clearFreightQuote);
    document.addEventListener('artize:quantity-change', clearFreightQuote);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        result.textContent = 'Informe uma quantidade de 1 a 100 unidades.';
        return;
      }
      const current = ++revision;
      button.disabled = true;
      result.textContent = 'Consultando frete…';
      try {
        const quote = await api('/api/shipping/quote', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cep: cep.value, items: [{ productId: product.id, quantity }] })
        });
        if (revision !== current) return;
        const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
        result.replaceChildren(...quote.options.map(option => {
          const line = document.createElement('div');
          line.textContent = option.id === 'pickup' ? option.regionLabel
            : `${option.label} · ${money.format(option.price)} · até ${businessDays(option.days)} após postagem`;
          return line;
        }));
        if (quote.notice) result.append(document.createTextNode(quote.notice));
      } catch (error) {
        if (revision === current) result.textContent = error.message;
      } finally {
        if (revision === current) button.disabled = false;
      }
    });
    section.append(form);
  } else if (product.quoteUrl) {
    const link = document.createElement('a');
    link.className = 'ghost-btn';
    link.href = product.quoteUrl;
    link.textContent = 'Consultar preço no WhatsApp';
    link.target = '_blank';
    link.rel = 'noopener';
    section.append(link);
  }
  document.querySelector('.summary-price-row').after(section);
}

async function loadGalleryProduct() {
  const response = await fetch('/api/products');
  if (!response.ok) throw new Error('Catálogo indisponível.');
  const products = await response.json();
  baseProduct = products.find(product => product.slug === productSlug && (!productGallery || (customProductPage ? product.customizerUrl : clockPage || product.category === galleryCategory)));
  if (!baseProduct) throw new Error('Modelo não encontrado.');
  const price = baseProduct.price == null ? 'Preço sob consulta' : new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(baseProduct.price);
  document.title = 'Artize | ' + baseProduct.name;
  document.querySelector('h1').textContent = baseProduct.name;
  document.querySelector('.summary-price-row strong').textContent = price;
  if (customProductPage) document.querySelector('.summary-copy').textContent = baseProduct.description;
  purchaseButtons.forEach(button => { button.hidden = baseProduct.price == null; });
  addPurchaseDetails(baseProduct);
}

async function loadArtes() {
  try {
    const [response, thumbnails] = await Promise.all([
      fetch(productGallery ? '/api/product-arts/' + encodeURIComponent(productSlug) : '/api/caneca-ceramica-arts', { cache:'no-store' }),
      productGallery ? null : fetch('/data/art-previews.json').catch(() => null),
      loadGalleryProduct()
    ]);
    if (!response.ok) throw new Error('Falha ao carregar artes.');
    const payload = await response.json();

    if (!Array.isArray(payload) || !payload.length) {
      throw new Error('Nenhuma arte cadastrada.');
    }

    try {if(thumbnails?.ok)previews = await thumbnails.json();} catch { /* Originais continuam disponíveis se os derivados falharem. */ }
    arts = payload;
    THEMES = buildCategories(arts, productGallery ? [{id:'todos', label:'Todas'}] : undefined);
    const initialCategory = THEMES.find(category => category.id === initialFilters.get('categoria'));
    if (initialCategory) {
      currentTheme = initialCategory.id;
      currentSubcategory = initialCategory.subcategories?.find(category => category.id === initialFilters.get('subcategoria'))?.id || 'todos';
    }
    selectedArt = getFilteredArts()[0] || null;
    syncSelectedArt();
    renderThemeFilters();
    renderSubcategoryFilters();
    renderArts();
  } catch (error) {
    console.error(error);
    if (totalArtsLabel) totalArtsLabel.textContent = 'Sem artes disponíveis';
    if (filterSummary) filterSummary.textContent = 'Não foi possível carregar as artes.';
    artGrid.innerHTML = '<p class="feedback error">Nenhuma arte foi encontrada. Tente novamente mais tarde.</p>';
  }
}

purchaseForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!selectedArt || !purchaseForm.reportValidity()) return;
  const added = addToCart({
    cartKey: `${baseProduct.id}::${selectedArt.id}`,
    productId: baseProduct.id,
    name: `${baseProduct.name} • ${artLabel(selectedArt)}`,
    price: baseProduct.price,
    image: selectedArt.image,
    quantity,
    variation: artLabel(selectedArt),
    variationId: selectedArt.id,
    baseName: baseProduct.name
  });
  if (!added) {
    dialogError.textContent = 'Não foi possível adicionar. Confira o limite de 100 unidades e 50 itens diferentes no carrinho.';
    dialogError.hidden = false;
    return;
  }
  artDialog.close();
  clearTimeout(feedbackTimer);
  purchaseFeedback.className = 'feedback success art-purchase-notice';
  purchaseFeedback.textContent = quantity === 1 ? '1 unidade adicionada ao carrinho.' : `${quantity} unidades adicionadas ao carrinho.`;
  feedbackTimer = setTimeout(() => { purchaseFeedback.textContent = ''; }, 4500);
});
purchaseButtons.forEach(button => button.addEventListener('click', () => showArtDialog(selectedArt, true)));

window.addEventListener('load', () => {
  if (window.location.hash === '#escolha-arte') {
    const secao = document.getElementById('escolha-arte');
    if (secao) {
      setTimeout(() => {
        const stickyHeader = document.querySelector('.site-header');
        const headerOffset = stickyHeader ? stickyHeader.offsetHeight + 6 : 6;
        const y = secao.getBoundingClientRect().top + window.pageYOffset - headerOffset;
        window.scrollTo({ top: y, behavior: 'auto' });
      }, 220);
    }
  }
});

loadArtes();
