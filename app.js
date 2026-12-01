const STORAGE_KEY = 'maryam_picks_v1';
const RECIPIENT_EMAIL = 'm.erfani@yahoo.com';

const SHORT_CATEGORY_LABELS = {
  'Plats du monde': 'Monde',
  'Plats sans riz': 'Sans riz',
};

function normalizeSearch(str) {
  if (!str) return '';
  return str
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/Æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function slugify(str) {
  return normalizeSearch(str)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function loadMenu() {
  const res = await fetch('./food.json');
  if (!res.ok) {
    throw new Error(`Impossible de charger le menu (${res.status})`);
  }
  const raw = await res.json();
  const categories = [];
  const dishes = [];

  let index = 0;
  for (const [categoryName, dishNames] of Object.entries(raw)) {
    const catSlug = slugify(categoryName);
    const catDishes = [];
    for (const dishName of dishNames) {
      const encodedFile = `${encodeURIComponent(dishName)}.jpg`;
      const dish = {
        index,
        name: dishName,
        category: categoryName,
        categorySlug: catSlug,
        thumbUrl: `./food/small/${encodedFile}`,
        fullUrl: `./food/${encodedFile}`,
        searchKey: normalizeSearch(`${dishName} ${categoryName}`),
      };
      catDishes.push(dish);
      dishes.push(dish);
      index += 1;
    }
    categories.push({
      name: categoryName,
      shortName: SHORT_CATEGORY_LABELS[categoryName] || null,
      slug: catSlug,
      dishes: catDishes,
    });
  }

  return { categories, dishes };
}

function readStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { statusByDish: {}, guestName: '', note: '' };
    const parsed = JSON.parse(raw);
    const cleanStatuses = {};
    if (parsed && typeof parsed.statusByDish === 'object' && parsed.statusByDish) {
      for (const [k, v] of Object.entries(parsed.statusByDish)) {
        if (v === 'pick' || v === 'favorite') cleanStatuses[k] = v;
      }
    }
    return {
      statusByDish: cleanStatuses,
      guestName: typeof parsed?.guestName === 'string' ? parsed.guestName : '',
      note: typeof parsed?.note === 'string' ? parsed.note : '',
    };
  } catch {
    return { statusByDish: {}, guestName: '', note: '' };
  }
}

function writeStorage(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

class SelectionStore {
  constructor() {
    this._state = readStorage();
    this._listeners = new Set();

    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        this._state = readStorage();
        this._notify();
      }
    });
  }

  _notify() {
    for (const fn of this._listeners) {
      fn();
    }
  }

  _commit(nextState) {
    this._state = nextState;
    writeStorage(this._state);
    this._notify();
  }

  subscribe(fn) {
    this._listeners.add(fn);
    fn();
    return () => this._listeners.delete(fn);
  }

  isPicked(dishName) {
    const st = this._state.statusByDish[dishName];
    return st === 'pick' || st === 'favorite';
  }

  setPicked(dishName, picked) {
    const next = { ...this._state.statusByDish };
    if (picked) next[dishName] = 'pick';
    else delete next[dishName];
    this._commit({ ...this._state, statusByDish: next });
  }

  togglePick(dishName) {
    const nextVal = !this.isPicked(dishName);
    this.setPicked(dishName, nextVal);
    return nextVal;
  }

  clear() {
    this._commit({ ...this._state, statusByDish: {} });
  }

  getGuestInfo() {
    return {
      guestName: this._state.guestName || '',
      note: this._state.note || '',
    };
  }

  setGuestInfo({ guestName, note }) {
    this._commit({
      ...this._state,
      guestName: typeof guestName === 'string' ? guestName : this._state.guestName,
      note: typeof note === 'string' ? note : this._state.note,
    });
  }

  getTotalPicked() {
    return Object.keys(this._state.statusByDish).length;
  }

  getPickedByCategory(menu) {
    const groups = [];
    for (const cat of menu.categories) {
      const items = cat.dishes.filter((dish) => this.isPicked(dish.name));
      if (items.length > 0) {
        groups.push({ category: cat.name, slug: cat.slug, items });
      }
    }
    return groups;
  }

  encodePicksToHash(menu) {
    const pickedIndices = [];
    for (const dish of menu.dishes) {
      if (this.isPicked(dish.name)) pickedIndices.push(dish.index);
    }
    if (pickedIndices.length === 0) return '';
    return `#p=${pickedIndices.join(',')}`;
  }

  importPicksFromHash(menu, hashStr = window.location.hash) {
    if (!hashStr || hashStr.length < 2) return 0;
    const raw = hashStr.startsWith('#') ? hashStr.slice(1) : hashStr;
    if (!/(^|&)(p|f)=/.test(raw)) return 0;
    const params = new URLSearchParams(raw);
    const next = { ...this._state.statusByDish };
    let imported = 0;

    for (const key of ['p', 'f']) {
      const val = params.get(key);
      if (!val) continue;
      for (const token of val.split(',')) {
        const idx = Number.parseInt(token, 10);
        if (Number.isInteger(idx) && idx >= 0 && idx < menu.dishes.length) {
          next[menu.dishes[idx].name] = 'pick';
          imported += 1;
        }
      }
    }

    if (imported > 0) {
      this._commit({ ...this._state, statusByDish: next });
    }
    return imported;
  }
}

const selectionStore = new SelectionStore();

function formatSelectionText(menu, opts = {}) {
  const savedGuest = selectionStore.getGuestInfo();
  const guestName = (opts.guestName ?? savedGuest.guestName ?? '').trim();
  const note = (opts.note ?? savedGuest.note ?? '').trim();
  const groups = selectionStore.getPickedByCategory(menu);
  const total = selectionStore.getTotalPicked();

  const lines = [];
  lines.push('Bonjour Maryam,');
  lines.push('');
  lines.push(
    guestName
      ? `Voici les envies de ${guestName} pour le prochain repas (${total} plat${total > 1 ? 's' : ''}) :`
      : `Voici mes choix sur La cuisine de Maryam (${total} plat${total > 1 ? 's' : ''}) :`
  );
  lines.push('');

  for (const group of groups) {
    lines.push(`${group.category} :`);
    for (const item of group.items) {
      lines.push(`  • ${item.name}`);
    }
    lines.push('');
  }

  if (note) {
    lines.push(`Note / Précisions : ${note}`);
    lines.push('');
  }

  lines.push('Merci et à très vite !');
  return lines.join('\n');
}

function buildMailtoUrl(menu, opts = {}) {
  const savedGuest = selectionStore.getGuestInfo();
  const guestName = (opts.guestName ?? savedGuest.guestName ?? '').trim();
  const subject = guestName
    ? `Mes choix de plats — ${guestName}`
    : 'Mes choix de plats — La cuisine de Maryam';
  const body = formatSelectionText(menu, opts);
  return `mailto:${RECIPIENT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function buildRecipeMailtoUrl(dish) {
  const subject = `Demande de recette — ${dish.name}`;
  const body = [
    'Bonjour Maryam,',
    '',
    `J'aimerais beaucoup avoir ta recette pour : ${dish.name} (${dish.category}).`,
    '',
    'Merci beaucoup !',
  ].join('\n');
  return `mailto:${RECIPIENT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

async function copySelection(menu, opts = {}) {
  const text = formatSelectionText(menu, opts);
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return text;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  return text;
}

async function shareSelection(menu, opts = {}) {
  const hash = selectionStore.encodePicksToHash(menu);
  const url = `${window.location.origin}${window.location.pathname}${hash}`;
  const text = formatSelectionText(menu, opts);

  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Mes choix — La cuisine de Maryam',
        text,
        url,
      });
      return { method: 'webshare', url };
    } catch (err) {
      if (err?.name === 'AbortError') return { method: 'cancelled', url };
    }
  }

  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
  }
  return { method: 'clipboard-url', url };
}

function installDialogLightDismissFallback(dialog) {
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (event) => {
    const r = dialog.getBoundingClientRect();
    return (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    );
  };

  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) {
      dialog.close();
    }
    pressedOutside = false;
  });
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      node.className = val;
    } else if (key === 'dataset') {
      for (const [dk, dv] of Object.entries(val)) {
        node.dataset[dk] = dv;
      }
    } else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

const state = {
  menu: null,
  activeCat: 'ALL',
  pickedOnly: false,
  search: '',
  density: 'medium',
  filteredDishes: [],
  cinemaIdxInFiltered: 0,
  clearConfirmTimer: null,
};

const topbar = document.querySelector('.topbar');
const catBar = document.getElementById('cat-bar');
const searchInput = document.getElementById('search-input');
const pickedFilterBtn = document.getElementById('picked-filter-btn');
const pickedFilterCount = document.getElementById('picked-filter-count');
const galleryGrid = document.getElementById('gallery-grid');
const visibleCount = document.getElementById('visible-count');
const trayBadge = document.getElementById('tray-badge');
const floatingTrayBtn = document.getElementById('floating-tray-btn');
const floatingTrayText = document.getElementById('floating-tray-text');

const cinemaDialog = document.getElementById('cinema-dialog');
const cinemaStage = document.getElementById('cinema-stage');
const cinemaCat = document.getElementById('cinema-cat');
const cinemaCounter = document.getElementById('cinema-counter');
const cinemaTitle = document.getElementById('cinema-title');
const cinemaImg = document.getElementById('cinema-img');
const cinemaPickBtn = document.getElementById('cinema-pick-btn');
const cinemaPrev = document.getElementById('cinema-prev');
const cinemaNext = document.getElementById('cinema-next');
const cinemaStrip = document.getElementById('cinema-strip');
const cinemaRecipeBtn = document.getElementById('cinema-recipe-btn');

const trayDialog = document.getElementById('tray-dialog');
const trayTitle = document.getElementById('tray-title');
const trayBody = document.getElementById('tray-body');
const guestNameInput = document.getElementById('guest-name');
const guestNoteInput = document.getElementById('guest-note');
const sendEmailBtn = document.getElementById('send-email-btn');
const copyBtn = document.getElementById('copy-btn');
const shareBtn = document.getElementById('share-btn');
const clearBtn = document.getElementById('clear-btn');
const trayStatus = document.getElementById('tray-status');

function resetClearConfirm() {
  if (state.clearConfirmTimer) {
    clearTimeout(state.clearConfirmTimer);
    state.clearConfirmTimer = null;
  }
  clearBtn.dataset.armed = 'false';
  clearBtn.textContent = 'Vider';
}

for (const dlg of [cinemaDialog, trayDialog]) {
  installDialogLightDismissFallback(dlg);
  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    if (dlg === trayDialog) resetClearConfirm();
  });
}

function updateFloatingTrayVisibility() {
  const total = selectionStore.getTotalPicked();
  floatingTrayText.textContent = `♥ ${total} plat${total > 1 ? 's' : ''} — Voir`;
  const scrolledDown = window.scrollY > 90;
  floatingTrayBtn.hidden = !(total > 0 && scrolledDown);
}

if (topbar && !CSS.supports('container-type', 'scroll-state')) {
  let lastY = window.scrollY;
  window.addEventListener(
    'scroll',
    () => {
      const y = Math.max(
        0,
        Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight)
      );
      if (y !== lastY) {
        topbar.classList.toggle('is-hidden', y > lastY && y > topbar.offsetHeight);
        lastY = y;
      }
      updateFloatingTrayVisibility();
    },
    { passive: true }
  );
} else {
  window.addEventListener('scroll', updateFloatingTrayVisibility, { passive: true });
}

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !cinemaDialog.open && !trayDialog.open) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    e.preventDefault();
    searchInput?.focus();
  }
});

document.querySelectorAll('.density-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.density = btn.dataset.density;
    galleryGrid.dataset.density = state.density;
    document.querySelectorAll('.density-btn').forEach((b) => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
  });
});

pickedFilterBtn.addEventListener('click', () => {
  state.pickedOnly = !state.pickedOnly;
  pickedFilterBtn.setAttribute('aria-pressed', String(state.pickedOnly));
  renderGallery();
});

function computeFiltered() {
  if (!state.menu) return [];
  const q = normalizeSearch(state.search);
  return state.menu.dishes.filter((dish) => {
    if (state.pickedOnly && !selectionStore.isPicked(dish.name)) return false;
    if (state.activeCat !== 'ALL' && dish.categorySlug !== state.activeCat) return false;
    if (q && !dish.searchKey.includes(q)) return false;
    return true;
  });
}

function renderCats() {
  if (!state.menu) return;
  catBar.textContent = '';

  const items = [
    { slug: 'ALL', label: 'Tout', shortLabel: null, picked: 0 },
    ...state.menu.categories.map((c) => ({
      slug: c.slug,
      label: c.name,
      shortLabel: c.shortName,
      picked: c.dishes.filter((d) => selectionStore.isPicked(d.name)).length,
    })),
  ];

  for (const item of items) {
    const labelNode = item.shortLabel
      ? el(
          'span',
          {},
          el('span', { className: 'cat-label-full' }, item.label),
          el('span', { className: 'cat-label-short' }, item.shortLabel)
        )
      : el('span', {}, item.label);

    catBar.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'cat-chip',
          'aria-pressed': String(state.activeCat === item.slug),
          onClick: () => {
            state.activeCat = item.slug;
            renderCats();
            renderGallery();
          },
        },
        labelNode,
        item.picked > 0 ? el('span', { className: 'cat-chip__dot' }, String(item.picked)) : null
      )
    );
  }
}

function renderGallery() {
  state.filteredDishes = computeFiltered();
  galleryGrid.textContent = '';
  visibleCount.textContent = String(state.filteredDishes.length);

  if (state.filteredDishes.length === 0) {
    galleryGrid.appendChild(
      el(
        'div',
        { className: 'empty-msg' },
        el('p', {}, 'Aucun plat ne correspond à ce filtre.'),
        el(
          'button',
          {
            type: 'button',
            className: 'btn-secondary',
            onClick: () => {
              state.activeCat = 'ALL';
              state.pickedOnly = false;
              state.search = '';
              searchInput.value = '';
              pickedFilterBtn.setAttribute('aria-pressed', 'false');
              renderCats();
              renderGallery();
            },
          },
          'Réinitialiser les filtres'
        )
      )
    );
    return;
  }

  state.filteredDishes.forEach((dish, idx) => {
    const picked = selectionStore.isPicked(dish.name);

    const imgAttrs = {
      src: dish.thumbUrl,
      alt: dish.name,
      width: '250',
      height: '188',
    };
    if (idx === 0) {
      imgAttrs.fetchpriority = 'high';
    } else if (idx > 5) {
      imgAttrs.loading = 'lazy';
    }

    const openBtn = el(
      'button',
      {
        type: 'button',
        className: 'photo-card__open',
        onClick: () => openCinema(idx),
      },
      el('img', imgAttrs),
      el(
        'span',
        { className: 'photo-card__caption photo-card__caption--overlay' },
        el('span', { className: 'photo-card__cat' }, dish.category),
        el('span', { className: 'photo-card__name' }, dish.name)
      )
    );

    const heartBtn = el(
      'button',
      {
        type: 'button',
        className: 'photo-card__heart',
        'aria-pressed': String(picked),
        'aria-label': picked ? `Retirer ${dish.name}` : `Aimer ${dish.name}`,
        onClick: (e) => {
          e.stopPropagation();
          selectionStore.togglePick(dish.name);
        },
      },
      picked ? '♥' : '♡'
    );

    galleryGrid.appendChild(
      el(
        'article',
        {
          className: 'photo-card',
          dataset: { picked: picked ? 'true' : 'false' },
        },
        openBtn,
        heartBtn
      )
    );
  });
}

function syncCinema() {
  const dish = state.filteredDishes[state.cinemaIdxInFiltered];
  if (!dish) return;
  cinemaCat.textContent = dish.category;
  cinemaCounter.textContent = `${state.cinemaIdxInFiltered + 1} / ${state.filteredDishes.length}`;
  cinemaTitle.textContent = dish.name;
  cinemaImg.src = dish.fullUrl;
  cinemaImg.alt = dish.name;

  const picked = selectionStore.isPicked(dish.name);
  cinemaPickBtn.setAttribute('aria-pressed', String(picked));
  cinemaPickBtn.textContent = picked ? '♥ Sélectionné' : '♡ Choisir';
  cinemaRecipeBtn.href = buildRecipeMailtoUrl(dish);

  cinemaStrip.textContent = '';
  const sameCat = state.menu.categories.find((c) => c.slug === dish.categorySlug)?.dishes || [];
  let activeThumbBtn = null;

  for (const item of sameCat) {
    const isCurrent = item.name === dish.name;
    const btn = el(
      'button',
      {
        type: 'button',
        className: 'strip-thumb',
        'aria-current': isCurrent ? 'true' : undefined,
        title: item.name,
        onClick: () => {
          const found = state.filteredDishes.findIndex((d) => d.name === item.name);
          if (found >= 0) {
            state.cinemaIdxInFiltered = found;
          } else {
            state.activeCat = 'ALL';
            state.pickedOnly = false;
            state.search = '';
            searchInput.value = '';
            pickedFilterBtn.setAttribute('aria-pressed', 'false');
            renderCats();
            renderGallery();
            state.cinemaIdxInFiltered = state.filteredDishes.findIndex((d) => d.name === item.name);
          }
          syncCinema();
        },
      },
      el('img', { src: item.thumbUrl, alt: item.name, width: '64', height: '48' })
    );
    if (isCurrent) activeThumbBtn = btn;
    cinemaStrip.appendChild(btn);
  }

  if (activeThumbBtn) {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    activeThumbBtn.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }
}

function openCinema(filteredIdx) {
  state.cinemaIdxInFiltered = filteredIdx;
  syncCinema();
  if (!cinemaDialog.open) cinemaDialog.showModal();
}

function stepCinema(delta) {
  const len = state.filteredDishes.length;
  if (!len) return;
  state.cinemaIdxInFiltered = (state.cinemaIdxInFiltered + delta + len) % len;
  syncCinema();
}

cinemaPrev.addEventListener('click', () => stepCinema(-1));
cinemaNext.addEventListener('click', () => stepCinema(1));
cinemaPickBtn.addEventListener('click', () => {
  const dish = state.filteredDishes[state.cinemaIdxInFiltered];
  if (!dish) return;
  selectionStore.togglePick(dish.name);
  syncCinema();
});

// Touch / pointer swipe navigation inside Cinema Lightbox
let swipeStartX = 0;
let swipeStartY = 0;
let swipeActive = false;

cinemaStage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  swipeActive = true;
  swipeStartX = e.clientX;
  swipeStartY = e.clientY;
});

cinemaStage.addEventListener('pointerup', (e) => {
  if (!swipeActive) return;
  swipeActive = false;
  const dx = e.clientX - swipeStartX;
  const dy = e.clientY - swipeStartY;
  if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    stepCinema(dx < 0 ? 1 : -1);
  }
});

cinemaStage.addEventListener('pointercancel', () => {
  swipeActive = false;
});

cinemaDialog.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    stepCinema(-1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    stepCinema(1);
  } else if (e.key === ' ') {
    const tag = document.activeElement?.tagName;
    if (tag !== 'BUTTON' && tag !== 'INPUT') {
      e.preventDefault();
      cinemaPickBtn.click();
    }
  }
});

function renderTray() {
  if (!state.menu) return;
  trayBody.textContent = '';
  const total = selectionStore.getTotalPicked();
  trayTitle.textContent = total > 0 ? `Votre sélection (${total})` : 'Votre sélection';

  const groups = selectionStore.getPickedByCategory(state.menu);
  const isEmpty = groups.length === 0;

  copyBtn.disabled = isEmpty;
  shareBtn.disabled = isEmpty;
  clearBtn.disabled = isEmpty;

  if (isEmpty) {
    trayBody.appendChild(
      el('p', { className: 'empty-msg' }, 'Aucun plat choisi pour le moment. Cliquez sur ♡ sur une photo !')
    );
    sendEmailBtn.href = '#';
    sendEmailBtn.setAttribute('aria-disabled', 'true');
    return;
  }

  sendEmailBtn.removeAttribute('aria-disabled');
  sendEmailBtn.href = buildMailtoUrl(state.menu, {
    guestName: guestNameInput.value,
    note: guestNoteInput.value,
  });

  for (const group of groups) {
    const grid = el('div', { className: 'tray-grid' });
    for (const item of group.items) {
      grid.appendChild(
        el(
          'div',
          { className: 'tray-card' },
          el('img', { src: item.thumbUrl, alt: item.name, width: '150', height: '112' }),
          el(
            'div',
            { className: 'tray-card__meta' },
            el('span', { className: 'tray-card__name' }, item.name),
            el(
              'button',
              {
                type: 'button',
                className: 'tray-card__remove',
                onClick: () => selectionStore.setPicked(item.name, false),
              },
              'Retirer'
            )
          )
        )
      );
    }
    trayBody.appendChild(
      el(
        'section',
        { className: 'tray-group' },
        el('h2', {}, `${group.category} (${group.items.length})`),
        grid
      )
    );
  }
}

for (const btn of [document.getElementById('open-tray-btn'), floatingTrayBtn]) {
  btn.addEventListener('click', () => {
    trayStatus.textContent = '';
    resetClearConfirm();
    renderTray();
  });
}

sendEmailBtn.addEventListener('click', (e) => {
  if (selectionStore.getTotalPicked() === 0) {
    e.preventDefault();
    return;
  }
  trayStatus.textContent = "Ouverture de votre messagerie… Sinon, utilisez Copier ou Partager.";
});

for (const inp of [guestNameInput, guestNoteInput]) {
  inp.addEventListener('input', () => {
    selectionStore.setGuestInfo({
      guestName: guestNameInput.value,
      note: guestNoteInput.value,
    });
    if (state.menu && selectionStore.getTotalPicked() > 0) {
      sendEmailBtn.href = buildMailtoUrl(state.menu, {
        guestName: guestNameInput.value,
        note: guestNoteInput.value,
      });
    }
  });
}

copyBtn.addEventListener('click', async () => {
  if (!state.menu || selectionStore.getTotalPicked() === 0) return;
  await copySelection(state.menu, {
    guestName: guestNameInput.value,
    note: guestNoteInput.value,
  });
  trayStatus.textContent = 'Sélection copiée dans le presse-papiers !';
});

shareBtn.addEventListener('click', async () => {
  if (!state.menu || selectionStore.getTotalPicked() === 0) return;
  const res = await shareSelection(state.menu, {
    guestName: guestNameInput.value,
    note: guestNoteInput.value,
  });
  if (res.method === 'clipboard-url') {
    trayStatus.textContent = 'Lien de partage copié !';
  } else if (res.method === 'webshare') {
    trayStatus.textContent = 'Sélection partagée !';
  }
});

clearBtn.addEventListener('click', () => {
  if (selectionStore.getTotalPicked() === 0) return;
  if (clearBtn.dataset.armed !== 'true') {
    clearBtn.dataset.armed = 'true';
    clearBtn.textContent = 'Confirmer ?';
    state.clearConfirmTimer = setTimeout(resetClearConfirm, 3500);
    return;
  }
  resetClearConfirm();
  selectionStore.clear();
  trayStatus.textContent = 'Sélection vidée.';
});

searchInput.addEventListener('input', () => {
  state.search = searchInput.value;
  renderGallery();
});

async function init() {
  state.menu = await loadMenu();
  selectionStore.importPicksFromHash(state.menu);
  searchInput.placeholder = `Chercher parmi ${state.menu.dishes.length} plats...`;

  const savedGuest = selectionStore.getGuestInfo();
  guestNameInput.value = savedGuest.guestName;
  guestNoteInput.value = savedGuest.note;

  selectionStore.subscribe(() => {
    const total = selectionStore.getTotalPicked();
    trayBadge.textContent = String(total);
    pickedFilterCount.textContent = String(total);
    updateFloatingTrayVisibility();
    renderCats();
    renderGallery();
    if (cinemaDialog.open) syncCinema();
    if (trayDialog.open) renderTray();
  });
}

init().catch((err) => {
  galleryGrid.textContent = err.message;
});
