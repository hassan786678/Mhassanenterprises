const CATEGORIES = [
  'All', 'Clothes', 'Gadgets', 'Mobile Accessories', 'Watches',
  'Household', 'Beauty', 'Makeup', 'Cosmetics', 'Electronics',
  'Skincare', 'Perfumes', 'Bags', 'Shoes', 'Kitchen'
];

let selectedCategory = 'All';
let productsCache = [];
let cart = JSON.parse(localStorage.getItem('mhe_cart') || '[]');

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3500);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function updateCartCount() {
  document.getElementById('cartCount').textContent = cart.reduce((s, i) => s + i.qty, 0);
}

function renderCategories() {
  const wrap = document.getElementById('categoryChips');
  wrap.innerHTML = CATEGORIES.map(c =>
    `<button class="chip ${c === selectedCategory ? 'active' : ''}" onclick="selectCategory('${c}')">${c}</button>`
  ).join('');
}

window.selectCategory = function(cat) {
  selectedCategory = cat;
  renderCategories();
  loadProducts();
};

async function loadProducts() {
  const q = encodeURIComponent(document.getElementById('searchInput').value.trim());
  const cat = encodeURIComponent(selectedCategory);
  try {
    const data = await api(`/api/store/products?q=${q}&category=${cat}`);
    productsCache = data.products || [];
    const grid = document.getElementById('productsGrid');
    grid.innerHTML = productsCache.length
      ? productsCache.map(p => `
        <div class="product-card">
          ${p.imageUrl ? `<img class="product-img" src="${p.imageUrl}" alt="${p.name}">` : `<div class="product-img">🛍️</div>`}
          <div class="product-body">
            <span class="product-meta">${p.category}</span>
            <strong>${p.name}</strong>
            <p class="product-meta">${p.description || ''}</p>
            <div style="margin-top:auto;padding-top:8px;">
              <div class="product-price" style="margin-bottom:8px;">PKR ${Number(p.price).toLocaleString()}</div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-primary btn-sm" style="flex:1;" onclick="addToCart('${p._id}')">Add to Cart</button>
                <button class="btn btn-outline btn-sm" onclick="openProductReview('${p._id}','${p.name.replace(/'/g, "\\'")}')">Review</button>
              </div>
            </div>
          </div>
        </div>
      `).join('')
      : `<div class="card" style="grid-column:1/-1;color:var(--muted);">No products found matching your search.</div>`;
  } catch (err) {
    toast(err.message);
  }
}

window.addToCart = function(id) {
  const p = productsCache.find(x => x._id === id);
  if (!p) return;
  const ex = cart.find(i => i.productId === id);
  if (ex) ex.qty += 1;
  else cart.push({ productId: p._id, name: p.name, price: p.price, qty: 1 });
  localStorage.setItem('mhe_cart', JSON.stringify(cart));
  updateCartCount();
  toast(`Added "${p.name}" to cart`);
};

function renderCart() {
  const list = document.getElementById('cartItemsList');
  if (!cart.length) {
    list.innerHTML = '<p style="color:var(--muted);">Your cart is empty.</p>';
    document.getElementById('cartTotalText').textContent = '';
    return;
  }
  const total = cart.reduce((s, i) => s + i.price * i.qty, 0);
  list.innerHTML = cart.map((i, idx) => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;">
      <span><strong>${i.name}</strong> x${i.qty}</span>
      <span>PKR ${(i.price * i.qty).toLocaleString()}
        <button class="btn btn-outline btn-sm" style="padding:2px 7px;margin-left:6px;" onclick="removeCart(${idx})">&times;</button>
      </span>
    </div>
  `).join('');
  document.getElementById('cartTotalText').textContent = `Total: PKR ${total.toLocaleString()} (Cash on Delivery)`;
}

window.removeCart = function(idx) {
  cart.splice(idx, 1);
  localStorage.setItem('mhe_cart', JSON.stringify(cart));
  updateCartCount();
  renderCart();
};

document.getElementById('orderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!cart.length) return toast('Your cart is empty.');
  try {
    const data = await api('/api/store/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: document.getElementById('ordName').value.trim(),
        customerEmail: document.getElementById('ordEmail').value.trim(),
        customerPhone: document.getElementById('ordPhone').value.trim(),
        customerCity: document.getElementById('ordCity').value.trim(),
        customerAddress: document.getElementById('ordAddress').value.trim(),
        items: cart
      })
    });
    cart = [];
    localStorage.setItem('mhe_cart', '[]');
    updateCartCount();
    e.target.reset();
    document.getElementById('cartModal').classList.add('hidden');
    toast(`Order ${data.order.orderNumber} placed successfully! (Cash on Delivery)`);
  } catch (err) {
    toast(err.message);
  }
});

// Product Reviews
window.openProductReview = async function(id, name) {
  document.getElementById('prProductId').value = id;
  document.getElementById('prModalTitle').textContent = `Review: ${name}`;
  document.getElementById('productReviewModal').classList.remove('hidden');
  try {
    const data = await api(`/api/store/reviews?type=product&productId=${id}`);
    document.getElementById('prExistingList').innerHTML = data.reviews.length
      ? data.reviews.map(r => `
        <div class="review-item">
          <span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
          <strong>${r.customerName}</strong>
          <p style="font-size:13px;">${r.comment}</p>
        </div>
      `).join('')
      : '<p style="color:var(--muted);font-size:13px;">No reviews for this item yet.</p>';
  } catch {}
};

document.getElementById('productReviewForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/store/reviews', {
      method: 'POST',
      body: JSON.stringify({
        type: 'product',
        productId: document.getElementById('prProductId').value,
        customerName: document.getElementById('prName').value.trim(),
        customerEmail: document.getElementById('prEmail').value.trim(),
        rating: document.getElementById('prRating').value,
        comment: document.getElementById('prComment').value.trim()
      })
    });
    e.target.reset();
    document.getElementById('productReviewModal').classList.add('hidden');
    toast('Thank you! Your item review has been posted.');
  } catch (err) { toast(err.message); }
});

// Store Reviews
async function loadStoreReviews() {
  try {
    const data = await api('/api/store/reviews?type=store');
    document.getElementById('storeReviewsList').innerHTML = data.reviews.length
      ? data.reviews.map(r => `
        <div class="review-item">
          <span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
          <strong>${r.customerName}</strong>
          <p style="font-size:13px;">${r.comment}</p>
        </div>
      `).join('')
      : '<p style="color:var(--muted);">No store reviews yet. Be the first to review!</p>';
  } catch (err) { toast(err.message); }
}

document.getElementById('storeReviewForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/store/reviews', {
      method: 'POST',
      body: JSON.stringify({
        type: 'store',
        customerName: document.getElementById('srName').value.trim(),
        customerEmail: document.getElementById('srEmail').value.trim(),
        rating: document.getElementById('srRating').value,
        comment: document.getElementById('srComment').value.trim()
      })
    });
    e.target.reset();
    toast('Thank you for reviewing M Hassan Enterprises!');
    loadStoreReviews();
  } catch (err) { toast(err.message); }
});

// Complaint Form
document.getElementById('complaintForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/store/complaints', {
      method: 'POST',
      body: JSON.stringify({
        customerName: document.getElementById('cmpName').value.trim(),
        customerEmail: document.getElementById('cmpEmail').value.trim(),
        customerPhone: document.getElementById('cmpPhone').value.trim(),
        orderNumber: document.getElementById('cmpOrder').value.trim(),
        subject: document.getElementById('cmpSubject').value.trim(),
        message: document.getElementById('cmpMessage').value.trim()
      })
    });
    e.target.reset();
    document.getElementById('complaintModal').classList.add('hidden');
    toast(`Complaint ${data.complaint.ticketNumber} submitted.`);
  } catch (err) { toast(err.message); }
});

// Navigation & Modals
document.getElementById('navStoreBtn').addEventListener('click', () => {
  document.getElementById('reviewsView').classList.add('hidden');
  document.getElementById('storeView').classList.remove('hidden');
});
document.getElementById('navReviewsBtn').addEventListener('click', () => {
  document.getElementById('storeView').classList.add('hidden');
  document.getElementById('reviewsView').classList.remove('hidden');
  loadStoreReviews();
});
document.getElementById('navCartBtn').addEventListener('click', () => { renderCart(); document.getElementById('cartModal').classList.remove('hidden'); });
document.getElementById('closeCartBtn').addEventListener('click', () => document.getElementById('cartModal').classList.add('hidden'));
document.getElementById('navComplaintBtn').addEventListener('click', () => document.getElementById('complaintModal').classList.remove('hidden'));
document.getElementById('closeComplaintBtn').addEventListener('click', () => document.getElementById('complaintModal').classList.add('hidden'));
document.getElementById('closePrModalBtn').addEventListener('click', () => document.getElementById('productReviewModal').classList.add('hidden'));
document.getElementById('searchBtn').addEventListener('click', loadProducts);
document.getElementById('searchInput').addEventListener('keypress', (e) => { if (e.key === 'Enter') loadProducts(); });

updateCartCount();
renderCategories();
loadProducts();


// Dark / Light Mode Toggle (persisted in localStorage)
(function initTheme() {
  const THEME_KEY = 'mhe_theme';
  const btn = document.getElementById('themeToggleBtn');
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    if (btn) btn.textContent = t === 'dark' ? '☀️' : '🌙';
  }
  const saved = localStorage.getItem(THEME_KEY) || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(saved);
  if (btn) {
    btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }
})();
