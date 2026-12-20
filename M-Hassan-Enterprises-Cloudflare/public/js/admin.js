const TOKEN_KEY = 'mhe_admin_token';
let productsData = [];

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3500);
}

async function api(url, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const tok = localStorage.getItem(TOKEN_KEY);
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const res = await fetch(url, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function init() {
  try {
    const status = await api('/api/admin/status');
    const su = document.getElementById('signupView');
    const li = document.getElementById('loginView');
    const dash = document.getElementById('dashView');
    const out = document.getElementById('adminLogoutBtn');

    if (!status.registered) {
      su.classList.remove('hidden');
      li.classList.add('hidden');
      dash.classList.add('hidden');
      out.classList.add('hidden');
      return;
    }

    su.classList.add('hidden');
    if (localStorage.getItem(TOKEN_KEY)) {
      li.classList.add('hidden');
      dash.classList.remove('hidden');
      out.classList.remove('hidden');
      await loadDashboard();
    } else {
      li.classList.remove('hidden');
      dash.classList.add('hidden');
      out.classList.add('hidden');
    }
  } catch (err) {
    toast(err.message);
  }
}

document.getElementById('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/admin/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('suName').value.trim(),
        username: document.getElementById('suUser').value.trim(),
        email: document.getElementById('suEmail').value.trim(),
        password: document.getElementById('suPass').value
      })
    });
    localStorage.setItem(TOKEN_KEY, data.token);
    toast('Owner account created & signup permanently locked!');
    init();
  } catch (err) {
    document.getElementById('suErr').textContent = err.message;
  }
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('liUser').value.trim(),
        password: document.getElementById('liPass').value
      })
    });
    localStorage.setItem(TOKEN_KEY, data.token);
    init();
  } catch (err) {
    document.getElementById('liErr').textContent = err.message;
  }
});

document.getElementById('adminLogoutBtn').addEventListener('click', () => {
  localStorage.removeItem(TOKEN_KEY);
  init();
});

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.remove('hidden');
  });
});

async function loadDashboard() {
  try {
    const d = await api('/api/admin/dashboard');
    productsData = d.products || [];
    document.getElementById('kpiProducts').textContent = productsData.length;
    document.getElementById('kpiOrders').textContent = d.orders.length;
    document.getElementById('kpiComplaints').textContent = d.complaints.filter(c => c.status === 'Open').length;
    document.getElementById('kpiRevenue').textContent = `PKR ${d.orders.reduce((s, o) => s + Number(o.total || 0), 0).toLocaleString()}`;

    document.getElementById('ordersTable').innerHTML = d.orders.map(o => `
      <tr>
        <td><strong>${o.orderNumber}</strong><br><small>${new Date(o.createdAt).toLocaleString()}</small></td>
        <td>
          <strong>${o.customerName}</strong><br>
          Email: ${o.customerEmail}<br>
          Phone: ${o.customerPhone}<br>
          Address: ${o.customerAddress}, ${o.customerCity}
        </td>
        <td>${o.items.map(i => `${i.name} x${i.qty} (PKR ${i.lineTotal})`).join('<br>')}</td>
        <td><strong>PKR ${Number(o.total).toLocaleString()}</strong><br><small>COD</small></td>
        <td>
          <select onchange="updateOrderStatus('${o._id}', this.value)" style="width:130px;">
            ${['Pending','Confirmed','Dispatched','Delivered','Cancelled'].map(st => `<option ${o.status===st?'selected':''}>${st}</option>`).join('')}
          </select>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="5" style="color:var(--muted);">No orders yet.</td></tr>';

    document.getElementById('productsTable').innerHTML = productsData.map(p => `
      <tr>
        <td><strong>${p.name}</strong><br><small>${p.description || ''}</small></td>
        <td>${p.category}</td>
        <td>PKR ${Number(p.price).toLocaleString()}</td>
        <td>${p.stock}</td>
        <td>
          <button class="btn btn-outline btn-sm" onclick="editProduct('${p._id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteProduct('${p._id}')">Delete</button>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="5" style="color:var(--muted);">No products yet. Add your first product above!</td></tr>';

    document.getElementById('reviewsTable').innerHTML = d.reviews.map(r => `
      <tr>
        <td><strong>${r.type === 'store' ? 'Store Review' : 'Product'}</strong><br><small>${r.productName}</small></td>
        <td>${r.customerName}<br><small>${r.customerEmail || ''}</small></td>
        <td><span class="stars">${'★'.repeat(r.rating)}</span></td>
        <td>${r.comment}</td>
        <td><button class="btn btn-danger btn-sm" onclick="deleteReview('${r._id}')">Delete</button></td>
      </tr>
    `).join('') || '<tr><td colspan="5" style="color:var(--muted);">No reviews yet.</td></tr>';

    document.getElementById('complaintsTable').innerHTML = d.complaints.map(c => `
      <tr>
        <td><strong>${c.ticketNumber}</strong><br><small>${c.orderNumber || '-'}</small></td>
        <td>${c.customerName}<br><small>${c.customerEmail}<br>${c.customerPhone}</small></td>
        <td><strong>${c.subject}</strong><br>${c.message}</td>
        <td><span class="status-pill ${c.status}">${c.status}</span></td>
        <td>
          ${c.status === 'Open' ? `<button class="btn btn-success btn-sm" onclick="resolveComplaint('${c._id}')">Resolve</button>` : ''}
          <button class="btn btn-danger btn-sm" onclick="deleteComplaint('${c._id}')">Delete</button>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="5" style="color:var(--muted);">No complaints yet.</td></tr>';
  } catch (err) {
    if (err.message.toLowerCase().includes('session') || err.message.toLowerCase().includes('login')) {
      localStorage.removeItem(TOKEN_KEY);
      init();
    } else toast(err.message);
  }
}


// Product Image Upload & Compression -> Base64 Data URL
function showImagePreview(src) {
  const wrap = document.getElementById('pImagePreviewWrap');
  const img = document.getElementById('pImagePreview');
  if (src) {
    img.src = src;
    wrap.classList.remove('hidden');
  } else {
    img.src = '';
    wrap.classList.add('hidden');
  }
}

document.getElementById('pImageFile').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    toast('Please select a valid image file.');
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 800;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      document.getElementById('pImage').value = dataUrl;
      showImagePreview(dataUrl);
      toast('Image ready to upload!');
    };
    img.onerror = () => toast('Could not load the selected image.');
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

document.getElementById('pRemoveImageBtn').addEventListener('click', () => {
  document.getElementById('pImage').value = '';
  document.getElementById('pImageFile').value = '';
  showImagePreview('');
});

document.getElementById('productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('editProdId').value;
  const payload = {
    name: document.getElementById('pName').value.trim(),
    category: document.getElementById('pCategory').value,
    price: document.getElementById('pPrice').value,
    stock: document.getElementById('pStock').value,
    imageUrl: document.getElementById('pImage').value.trim(),
    description: document.getElementById('pDesc').value.trim()
  };
  try {
    if (editId) {
      await api(`/api/admin/products/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Product updated!');
    } else {
      await api('/api/admin/products', { method: 'POST', body: JSON.stringify(payload) });
      toast('Product added to store!');
    }
    resetProdForm();
    loadDashboard();
  } catch (err) { toast(err.message); }
});

window.editProduct = function(id) {
  const p = productsData.find(x => x._id === id);
  if (!p) return;
  document.getElementById('editProdId').value = p._id;
  document.getElementById('pName').value = p.name;
  document.getElementById('pCategory').value = p.category;
  document.getElementById('pPrice').value = p.price;
  document.getElementById('pStock').value = p.stock;
  document.getElementById('pImage').value = p.imageUrl || '';
  document.getElementById('pImageFile').value = '';
  showImagePreview(p.imageUrl || '');
  document.getElementById('pDesc').value = p.description || '';
  document.getElementById('prodFormTitle').textContent = 'Edit Product';
  document.getElementById('pSubmitBtn').textContent = 'Save Changes';
  document.getElementById('pCancelEditBtn').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

function resetProdForm() {
  document.getElementById('productForm').reset();
  document.getElementById('editProdId').value = '';
  document.getElementById('pImage').value = '';
  document.getElementById('pImageFile').value = '';
  showImagePreview('');
  document.getElementById('prodFormTitle').textContent = 'Add New Product';
  document.getElementById('pSubmitBtn').textContent = 'Add Product';
  document.getElementById('pCancelEditBtn').classList.add('hidden');
}
document.getElementById('pCancelEditBtn').addEventListener('click', resetProdForm);

window.deleteProduct = async (id) => {
  if (!confirm('Delete this product?')) return;
  await api(`/api/admin/products/${id}`, { method: 'DELETE' });
  toast('Product deleted.');
  loadDashboard();
};
window.updateOrderStatus = async (id, status) => {
  await api(`/api/admin/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  toast(`Order marked as ${status}`);
  loadDashboard();
};
window.resolveComplaint = async (id) => {
  await api(`/api/admin/complaints/${id}`, { method: 'PATCH' });
  loadDashboard();
};
window.deleteComplaint = async (id) => {
  await api(`/api/admin/complaints/${id}`, { method: 'DELETE' });
  loadDashboard();
};
window.deleteReview = async (id) => {
  await api(`/api/admin/reviews/${id}`, { method: 'DELETE' });
  loadDashboard();
};

init();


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
