import { addToCart } from '/js/app.js';

const artGrid = document.getElementById('artGrid');
const themeFilters = document.getElementById('themeFilters');
const filterSummary = document.getElementById('filterSummary');
const selectedMockup = document.getElementById('selectedMockup');
const selectedArtName = document.getElementById('selectedArtName');
const selectedArtDescription = document.getElementById('selectedArtDescription');
const selectedThemeEyebrow = document.getElementById('selectedThemeEyebrow');
const totalArtsLabel = document.getElementById('totalArtsLabel');
const addSelectedArtBtn = document.getElementById('addSelectedArtBtn');
const customizerFeedback = document.getElementById('customizerFeedback');

const requestedProduct = new URLSearchParams(window.location.search).get('produto');
let baseProduct = {
  id: 'caneca-ceramica',
  name: 'Caneca de Cerâmica',
  price: 34.9
};

const ceramicThemes = [
  { id: 'todos', label: 'Todas' },
  { id: 'natal', label: 'Natal' },
  { id: 'pascoa', label: 'Páscoa' },
  { id: 'maes', label: 'Dia das Mães' },
  { id: 'namorados', label: 'Dia dos Namorados' },
  { id: 'paes', label: 'Dia dos Pais' },
  { id: 'avos', label: 'Dia dos Avós' },
  { id: 'flores', label: 'Cactus e Flores' },
  { id: 'diversos', label: 'Diversas' }
];

let themes = ceramicThemes;
let arts = [];
let selectedArt = null;
let currentTheme = 'todos';

function getThemeLabel(themeId) {
  return themes.find((theme) => theme.id === themeId)?.label || 'Todas';
}

function getThemeCount(themeId) {
  if (themeId === 'todos') return arts.length;
  return arts.filter((art) => art.theme === themeId).length;
}

function getFilteredArts() {
  if (currentTheme === 'todos') return arts;
  return arts.filter((art) => art.theme === currentTheme);
}

function updateThemeUi(filteredCount) {
  if (filterSummary) {
    filterSummary.textContent = currentTheme === 'todos'
      ? `Mostrando todas as ${filteredCount} artes disponíveis.`
      : `Mostrando ${filteredCount} artes da coleção ${getThemeLabel(currentTheme)}.`;
  }

  if (selectedThemeEyebrow) {
    selectedThemeEyebrow.textContent = currentTheme === 'todos'
      ? 'Coleções temáticas'
      : `Coleção ${getThemeLabel(currentTheme)}`;
  }

  if (totalArtsLabel) {
    totalArtsLabel.textContent = currentTheme === 'todos'
      ? `${filteredCount} artes disponíveis`
      : `${filteredCount} artes em ${getThemeLabel(currentTheme)}`;
  }
}

function syncSelectedArt() {
  if (addSelectedArtBtn) addSelectedArtBtn.disabled = !selectedArt;
  if (!selectedArt) {
    selectedMockup?.removeAttribute('src');
    if (selectedArtName) selectedArtName.textContent = 'Nenhuma arte disponível';
    if (selectedArtDescription) selectedArtDescription.textContent = 'Coleção ainda indisponível nesta homologação.';
    return;
  }

  if (selectedMockup) {
    selectedMockup.src = selectedArt.image;
    selectedMockup.alt = `${baseProduct.name} com arte ${selectedArt.name}`;
  }

  if (selectedArtName) selectedArtName.textContent = selectedArt.name;
  if (selectedArtDescription) selectedArtDescription.textContent = selectedArt.description;
}

function renderThemeFilters() {
  if (!themeFilters) return;

  themeFilters.innerHTML = themes
    .filter((theme) => theme.id === 'todos' || (themes === ceramicThemes && theme.id === 'natal') || getThemeCount(theme.id) > 0)
    .map((theme) => `
      <button
        class="chip ${theme.id === currentTheme ? 'active' : ''}"
        type="button"
        data-theme="${theme.id}"
      >
        ${theme.label} (${getThemeCount(theme.id)})
      </button>
    `)
    .join('');

  themeFilters.querySelectorAll('.chip').forEach((button) => {
    button.addEventListener('click', () => {
      currentTheme = button.dataset.theme;
      const filtered = getFilteredArts();

      if (!filtered.some((art) => art.id === selectedArt?.id)) {
        selectedArt = filtered[0] || null;
        syncSelectedArt();
      }

      updateThemeUi(filtered.length);
      renderThemeFilters();
      renderArts();
    });
  });
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function thumbnail(image) {
  try {
    const url = new URL(image);
    if (url.hostname === 'res.cloudinary.com' && url.pathname.startsWith('/etoqnuvw/image/upload/')) {
      return image.replace('/image/upload/', '/image/upload/c_limit,w_640,q_auto,f_auto/');
    }
  } catch {}
  return image;
}

function renderArts() {
  const filteredArts = getFilteredArts();
  updateThemeUi(filteredArts.length);

  if (!filteredArts.length) {
    artGrid.innerHTML = '<p class="feedback error">Nenhuma arte foi encontrada para este tema.</p>';
    return;
  }

  artGrid.innerHTML = filteredArts.map((art) => `
    <article class="art-card ${art.id === selectedArt?.id ? 'active' : ''}" data-art-id="${escapeHtml(art.id)}">
      <img src="${escapeHtml(thumbnail(art.image))}" alt="${escapeHtml(art.name)}" loading="lazy" decoding="async" width="440" height="440">
      <div class="art-body">
        <h3>${escapeHtml(art.name)}</h3>
        <p>${escapeHtml(art.description)}</p>
      </div>
      <span class="select-pill">${art.id === selectedArt?.id ? 'Selecionada' : 'Toque para escolher'}</span>
    </article>
  `).join('');

  artGrid.querySelectorAll('.art-card').forEach((card) => {
    card.addEventListener('click', () => {
      const art = arts.find((item) => item.id === card.dataset.artId);
      if (!art) return;
      selectedArt = art;
      syncSelectedArt();
      renderArts();
    });
  });
}

async function loadArtes() {
  try {
    let artsUrl = '/api/caneca-ceramica-arts';
    if (requestedProduct) {
      const response = await fetch('/api/products');
      if (!response.ok) throw new Error('Falha ao carregar produtos.');
      const products = await response.json();
      const product = products.find(item => item.id === requestedProduct && item.customizerUrl);
      if (!product) throw new Error('Produto indisponível.');

      baseProduct = product;
      document.title = `Artize | ${product.name}`;
      document.getElementById('productName').textContent = product.name;
      document.getElementById('productPrice').textContent = new Intl.NumberFormat('pt-BR', {
        style: 'currency', currency: 'BRL'
      }).format(product.price);
      document.querySelector('.summary-copy').textContent = product.description;
      document.getElementById('priceDetails').textContent = 'Inclui a arte escolhida';
      document.getElementById('summaryPoints').hidden = true;
      selectedMockup.src = product.image;
      selectedMockup.alt = product.name;
      artsUrl = `/api/products/${encodeURIComponent(product.id)}/arts`;
    }

    const response = await fetch(artsUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error('Falha ao carregar artes.');
    const payload = await response.json();

    if (!Array.isArray(payload) || !payload.length) {
      throw new Error('Nenhuma arte cadastrada.');
    }

    arts = payload;
    if (requestedProduct) {
      themes = [...new Map(arts.map(art => [art.theme, { id: art.theme, label: art.themeLabel }])).values()];
      currentTheme = themes[0].id;
      themeFilters.hidden = themes.length === 1;
    }
    selectedArt = arts[0];
    syncSelectedArt();
    renderThemeFilters();
    renderArts();
  } catch (error) {
    console.error(error);
    if (totalArtsLabel) totalArtsLabel.textContent = 'Sem artes disponíveis';
    if (filterSummary) filterSummary.textContent = 'Não foi possível carregar as artes.';
    artGrid.innerHTML = '<p class="feedback error">Nenhuma arte foi encontrada. Tente novamente mais tarde.</p>';
  }
}

addSelectedArtBtn?.addEventListener('click', () => {
  if (!selectedArt) return;

  const cartKey = `${baseProduct.id}::${selectedArt.id}`;
  addToCart({
    cartKey,
    productId: baseProduct.id,
    name: `${baseProduct.name} • ${selectedArt.name}`,
    price: baseProduct.price,
    image: selectedArt.image,
    quantity: 1,
    variation: selectedArt.name,
    variationId: selectedArt.id,
    baseName: baseProduct.name
  });

  if (customizerFeedback) {
    customizerFeedback.className = 'feedback success';
    customizerFeedback.textContent = `Perfeito! ${selectedArt.name} foi adicionada ao carrinho.`;
  }
});

window.addEventListener('load', () => {
  if (window.location.hash === '#escolha-arte') {
    const secao = document.getElementById('escolha-arte');
    if (secao) {
      setTimeout(() => {
        const stickyHeader = document.querySelector('.sub-header');
        const headerOffset = stickyHeader ? stickyHeader.offsetHeight + 6 : 6;
        const y = secao.getBoundingClientRect().top + window.pageYOffset - headerOffset;
        window.scrollTo({ top: y, behavior: 'auto' });
      }, 220);
    }
  }
});

loadArtes();
