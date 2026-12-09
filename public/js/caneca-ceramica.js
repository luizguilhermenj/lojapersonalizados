import { canCustomizeMug, createArtworkEditor } from '/js/mug-artwork.js';
import { addToCart, getSession } from '/js/app.js';
import { ART_CATEGORIES, buildCategories, filterArts, categoryPath as pathForCategory } from '/js/art-categories.js';

const artGrid = document.getElementById('artGrid');
const themeFilters = document.getElementById('themeFilters');
const filterSummary = document.getElementById('filterSummary');
const purchaseFeedback = document.getElementById('customizerFeedback');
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
  <div class="art-dialog-stage">
    <img class="art-dialog-image" alt="" width="800" height="800">
    <svg class="mug-preview-base" viewBox="0 0 400 400" role="img" aria-label="Caneca ilustrada para prévia">
      <rect width="400" height="400" rx="22" fill="#ede8e0"/>
      <ellipse cx="187" cy="317" rx="128" ry="16" fill="#d4cabd"/>
      <path d="M265 127h22a43 43 0 0 1 0 86h-22" fill="none" stroke="#fff" stroke-width="23"/>
      <path d="M75 102h196v166c0 25-18 42-45 42H121c-28 0-46-17-46-42z" fill="#fff" stroke="#c6bcb0" stroke-width="3"/>
      <ellipse cx="173" cy="102" rx="98" ry="22" fill="#e6e0d8" stroke="white" stroke-width="5"/>
    </svg>
    <div class="art-overlay-area"><img class="art-dialog-overlay" alt="" hidden></div>
  </div>
  <p id="artSizePreview" hidden></p>
  <form class="stack compact" id="artPurchaseForm">
    <div id="artSizeField" class="stack compact" hidden>
      <label for="artSize">Tamanho</label>
      <select id="artSize" class="field"></select>
    </div>
    <div id="mugArtEditor" class="stack compact" hidden></div>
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
const sizePreview = document.getElementById('artSizePreview');
const sizeField = document.getElementById('artSizeField');
const sizeSelect = document.getElementById('artSize');
const quantityInput = purchaseForm.querySelector('input');
const [decrease, increase] = purchaseForm.querySelectorAll('.product-quantity button');
const dialogError = document.getElementById('artPurchaseError');
const artworkEditor = createArtworkEditor(artDialog);
let addingArtwork = false;

function updateQuantity(value) {
  quantity = value;
  const valid = Number.isInteger(value) && value >= 1 && value <= 100;
  decrease.disabled = !valid || value === 1;
  increase.disabled = !valid || value === 100;
  const size = baseProduct?.sizes?.find(option => option.id === sizeSelect.value);
  const price = baseProduct?.sizes ? size?.price : baseProduct?.price;
  document.getElementById('artPurchaseTotal').textContent = valid && price != null
    ? (size ? `${money.format(price)} por unidade · Total ${money.format(price * value)}` : money.format(price * value)) : '';
  dialogError.hidden = true;
}

function stepQuantity(step) {
  quantityInput.value = quantity + step;
  updateQuantity(quantityInput.valueAsNumber);
}

decrease.addEventListener('click', () => stepQuantity(-1));
increase.addEventListener('click', () => stepQuantity(1));
quantityInput.addEventListener('input', () => updateQuantity(quantityInput.valueAsNumber));
sizeSelect.addEventListener('change', () => updateQuantity(quantityInput.valueAsNumber));
const closeArt = artDialog.querySelector('[data-close-art]');
closeArt.addEventListener('click', () => artDialog.close());
artDialog.addEventListener('cancel', event => { if (addingArtwork) event.preventDefault(); });

function showArtDialog(art, purchase) {
  if ((!art && !canCustomizeMug(baseProduct)) || (purchase && baseProduct?.price == null)) return;
  const keepQuantity = art && selectedArt?.id === art.id && Number.isInteger(quantity) && quantity >= 1 && quantity <= 100;
  selectedArt = art;
  syncSelectedArt();
  const title = art ? artLabel(art) : 'Personalize com sua arte';
  document.getElementById('artDialogTitle').textContent = title;
  const image = artDialog.querySelector('.art-dialog-image');
  if (art) image.src = previews[art.id]?.preview || art.image;
  else image.removeAttribute('src');
  image.alt = `${baseProduct.name} com ${title}`;
  purchaseForm.hidden = !purchase;
  const sizes = baseProduct.sizes ?? [];
  sizePreview.hidden = purchase || !sizes.length;
  sizePreview.textContent = sizes.length ? `Tamanhos disponíveis: ${baseProduct.sizePricing
    ? sizes.map(size => `${size.label} — ${money.format(size.price)}`).join(' · ')
    : `${sizes.map(size => size.label).join(', ')} · ${money.format(baseProduct.price)} por unidade`}` : '';
  sizeField.hidden = !sizes.length;
  sizeSelect.disabled = sizeField.hidden;
  sizeSelect.required = !sizeField.hidden;
  sizeSelect.replaceChildren(new Option('Escolha o tamanho', ''), ...sizes.map(size =>
    new Option(`${size.label} — ${money.format(size.price)}`, size.id)));
  artworkEditor.configure(baseProduct, purchase, !art);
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
}

function artLabel(art) {
  if (shirtPage) return art.name;
  const source = art.public_id?.split('/').pop() || '';
  const number = source.match(/^(\d+)(?:[_ .-]|$)/)?.[1] || (!art.asset_id && art.id.match(/-(\d+)$/)?.[1]);
  const reference = number ? number.padStart(2, '0') : String(art.asset_id || art.id).replace(/[^a-z0-9]/gi,'').slice(0,6).toUpperCase();
  return categoryPath(art.theme, art.subcategory) + ' · Arte ' + reference;
}

function syncSelectedArt() {
  if (!selectedArt) {
    activeCard?.classList.remove('active');
    activeCard = null;
    return;
  }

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
    cart.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M2.5 4h2.8l2.1 9.6a2 2 0 0 0 2 1.6h8.4a2 2 0 0 0 2-1.6L21 7H6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17.5" cy="19.5" r="1.4"/></svg>';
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

async function loadGalleryProduct() {
  const response = await fetch('/api/products');
  if (!response.ok) throw new Error('Catálogo indisponível.');
  const products = await response.json();
  baseProduct = products.find(product => product.slug === productSlug && (!productGallery || (customProductPage ? product.customizerUrl : clockPage || product.category === galleryCategory)));
  if (!baseProduct) throw new Error('Modelo não encontrado.');
  document.title = 'Artize | ' + baseProduct.name;
  document.getElementById('productTitle').textContent = baseProduct.name;
  if (canCustomizeMug(baseProduct) && baseProduct.price != null) {
    const button = document.createElement('button');
    Object.assign(button, { type: 'button', className: 'primary-btn', textContent: 'Personalizar com minha arte' });
    button.addEventListener('click', () => showArtDialog(null, true));
    document.querySelector('.customizer-section-head').append(button);
  }
  if (baseProduct.quoteUrl) {
    const link = document.createElement('a');
    link.className = 'ghost-btn';
    link.href = baseProduct.quoteUrl;
    link.textContent = 'Consultar preço no WhatsApp';
    link.target = '_blank';
    link.rel = 'noopener';
    document.querySelector('.customizer-section-head').append(link);
  }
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
    if (filterSummary) filterSummary.textContent = 'Não foi possível carregar as artes.';
    artGrid.innerHTML = '<p class="feedback error">Nenhuma arte foi encontrada. Tente novamente mais tarde.</p>';
  }
}

purchaseForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (addingArtwork || !purchaseForm.reportValidity()) return;
  const submit = purchaseForm.querySelector('[type="submit"]');
  const userId = getSession()?.user?.id;
  const art = selectedArt;
  const orderQuantity = quantity;
  const size = baseProduct.sizes?.find(option => option.id === sizeSelect.value);
  addingArtwork = true;
  submit.disabled = closeArt.disabled = true;
  try {
    const personalization = await artworkEditor.upload();
    if (personalization && getSession()?.user?.id !== userId) throw new Error('A conta mudou. Confira a conta e tente novamente.');
    if (!art && !personalization) return;
    const variation = art ? artLabel(art) : 'Arte própria';
    const label = personalization?.mode === 'face' ? `${variation} + foto` : variation;
    const id = personalization?.uploadId || art.id;
    const added = addToCart({
      cartKey: `${baseProduct.id}::${id}${size ? `::${size.id}` : ''}`,
      productId: baseProduct.id,
      name: [baseProduct.name, size?.label, label].filter(Boolean).join(' • '),
      price: size?.price ?? baseProduct.price,
      image: art?.image || baseProduct.image,
      quantity: orderQuantity,
      variation: label,
      ...(art && { variationId: art.id }),
      ...(size && { sizeId: size.id, sizeLabel: size.label }),
      ...(personalization && { personalization }),
      baseName: baseProduct.name
    });
    if (!added) throw new Error('Confira o limite de 100 unidades e 50 itens diferentes no carrinho.');
    // Rehabilita o botão de fechar antes de restaurar o foco do diálogo.
    closeArt.disabled = false;
    artDialog.close();
    clearTimeout(feedbackTimer);
    purchaseFeedback.className = 'feedback success art-purchase-notice';
    purchaseFeedback.textContent = orderQuantity === 1 ? '1 unidade adicionada ao carrinho.' : `${orderQuantity} unidades adicionadas ao carrinho.`;
    feedbackTimer = setTimeout(() => { purchaseFeedback.textContent = ''; }, 4500);
  } catch (error) {
    dialogError.textContent = error.message;
    dialogError.hidden = false;
  } finally {
    addingArtwork = false;
    submit.disabled = closeArt.disabled = false;
  }
});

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
