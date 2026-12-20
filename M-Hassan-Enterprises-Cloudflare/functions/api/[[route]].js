import { createClient } from '@libsql/client/web';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
};

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: CORS_HEADERS
  });
}

// Base64URL helpers for Web Crypto JWT
function b64urlEncode(bytes) {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Secure password hashing via Web Crypto PBKDF2
async function hashPassword(password) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return `${b64urlEncode(salt)}.${b64urlEncode(new Uint8Array(bits))}`;
}

async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('.');
  if (parts.length !== 2) return false;
  const [saltB64, hashB64] = parts;
  const enc = new TextEncoder();
  const salt = b64urlDecode(saltB64);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return b64urlEncode(new Uint8Array(bits)) === hashB64;
}

// HS256 JWT via Web Crypto
async function signJwt(payload, secret) {
  const enc = new TextEncoder();
  const header = b64urlEncode(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7; // 7 days
  const body = b64urlEncode(enc.encode(JSON.stringify({ ...payload, exp })));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  return `${data}.${b64urlEncode(sig)}`;
}

async function verifyJwt(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sigB64] = parts;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('HMAC', key, b64urlDecode(sigB64), enc.encode(`${header}.${body}`));
  if (!ok) return null;
  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

let dbInitialized = false;

async function ensureSchema(db) {
  if (dbInitialized) return;
  await db.batch([
    `CREATE TABLE IF NOT EXISTS admin (
      singleton_key TEXT PRIMARY KEY DEFAULT 'OWNER',
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL,
      stock INTEGER NOT NULL DEFAULT 10,
      image_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_address TEXT NOT NULL,
      customer_city TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery',
      status TEXT NOT NULL DEFAULT 'Pending',
      total REAL NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      qty INTEGER NOT NULL,
      line_total REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL DEFAULT 'product',
      product_id INTEGER,
      product_name TEXT NOT NULL DEFAULT 'M Hassan Enterprises Store',
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL,
      comment TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      order_number TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`
  ]);
  dbInitialized = true;
}

function mapProduct(row) {
  return {
    _id: String(row.id),
    name: row.name,
    category: row.category,
    price: Number(row.price),
    stock: Number(row.stock),
    imageUrl: row.image_url || '',
    description: row.description || '',
    createdAt: row.created_at
  };
}

function mapReview(row) {
  return {
    _id: String(row.id),
    type: row.type,
    productId: row.product_id ? String(row.product_id) : null,
    productName: row.product_name,
    customerName: row.customer_name,
    customerEmail: row.customer_email || '',
    rating: Number(row.rating),
    comment: row.comment,
    createdAt: row.created_at
  };
}

function mapComplaint(row) {
  return {
    _id: String(row.id),
    ticketNumber: row.ticket_number,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    orderNumber: row.order_number || '',
    subject: row.subject,
    message: row.message,
    status: row.status,
    createdAt: row.created_at
  };
}

export async function onRequest(context) {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    const tursoUrl = env.TURSO_DATABASE_URL;
    const tursoToken = env.TURSO_AUTH_TOKEN;
    const jwtSecret = env.JWT_SECRET || 'mhe_default_secret_change_in_cloudflare';

    if (!tursoUrl) {
      return json(500, { error: 'Missing TURSO_DATABASE_URL in Cloudflare Pages Environment Variables.' });
    }

    const db = createClient({ url: tursoUrl, authToken: tursoToken });
    await ensureSchema(db);

    const url = new URL(request.url);
    let path = url.pathname.replace(/^\/api/, '');
    if (!path.startsWith('/')) path = '/' + path;
    path = path.replace(/\/+$/, '') || '/';

    let body = {};
    if (['POST', 'PUT', 'PATCH'].includes(method)) {
      try {
        body = await request.json();
      } catch {
        return json(400, { error: 'Invalid JSON body' });
      }
    }

    // ==================== STORE ROUTES ====================
    if (method === 'GET' && path === '/store/products') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const cat = (url.searchParams.get('category') || 'All').trim();
      let sql = 'SELECT * FROM products WHERE 1=1';
      const args = [];
      if (cat && cat !== 'All') {
        sql += ' AND category = ?';
        args.push(cat);
      }
      if (q) {
        sql += ' AND (LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ?)';
        const like = `%${q}%`;
        args.push(like, like, like);
      }
      sql += ' ORDER BY id DESC';
      const rs = await db.execute({ sql, args });
      return json(200, { products: rs.rows.map(mapProduct) });
    }

    if (method === 'POST' && path === '/store/orders') {
      const { customerName, customerEmail, customerPhone, customerCity, customerAddress, items } = body;
      if (!customerName || !customerEmail || !customerPhone || !customerCity || !customerAddress) {
        return json(400, { error: 'All customer details are required.' });
      }
      if (!Array.isArray(items) || items.length === 0) {
        return json(400, { error: 'Cart is empty.' });
      }
      let total = 0;
      const cleanItems = items.map(i => {
        const price = Number(i.price || 0);
        const qty = Math.max(1, Number(i.qty || 1));
        const lineTotal = price * qty;
        total += lineTotal;
        return {
          productId: i.productId ? Number(i.productId) : null,
          name: String(i.name || 'Item'),
          price,
          qty,
          lineTotal
        };
      });
      const orderNumber = 'MHE-' + Math.floor(100000 + Math.random() * 900000);
      const ordRes = await db.execute({
        sql: `INSERT INTO orders (order_number, customer_name, customer_email, customer_phone, customer_address, customer_city, payment_method, status, total)
              VALUES (?, ?, ?, ?, ?, ?, 'Cash on Delivery', 'Pending', ?)`,
        args: [orderNumber, customerName, customerEmail, customerPhone, customerAddress, customerCity, total]
      });
      const orderId = Number(ordRes.lastInsertRowid);
      for (const it of cleanItems) {
        await db.execute({
          sql: `INSERT INTO order_items (order_id, product_id, name, price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?)`,
          args: [orderId, it.productId, it.name, it.price, it.qty, it.lineTotal]
        });
      }
      return json(201, { order: { _id: String(orderId), orderNumber, total, status: 'Pending' } });
    }

    if (method === 'GET' && path === '/store/reviews') {
      const type = url.searchParams.get('type') || 'store';
      const productId = url.searchParams.get('productId');
      let rs;
      if (type === 'product' && productId) {
        rs = await db.execute({
          sql: 'SELECT * FROM reviews WHERE type = ? AND product_id = ? ORDER BY id DESC',
          args: ['product', Number(productId)]
        });
      } else {
        rs = await db.execute({
          sql: 'SELECT * FROM reviews WHERE type = ? ORDER BY id DESC',
          args: ['store']
        });
      }
      return json(200, { reviews: rs.rows.map(mapReview) });
    }

    if (method === 'POST' && path === '/store/reviews') {
      const { type = 'store', productId, customerName, customerEmail = '', rating, comment } = body;
      if (!customerName || !comment || !rating) {
        return json(400, { error: 'Name, rating, and comment are required.' });
      }
      let productName = 'M Hassan Enterprises Store';
      let pid = null;
      if (type === 'product' && productId) {
        pid = Number(productId);
        const pr = await db.execute({ sql: 'SELECT name FROM products WHERE id = ?', args: [pid] });
        if (pr.rows.length) productName = pr.rows[0].name;
      }
      const r = await db.execute({
        sql: `INSERT INTO reviews (type, product_id, product_name, customer_name, customer_email, rating, comment)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [type, pid, productName, customerName, customerEmail, Number(rating), comment]
      });
      return json(201, { review: { _id: String(r.lastInsertRowid) } });
    }

    if (method === 'POST' && path === '/store/complaints') {
      const { customerName, customerEmail, customerPhone, orderNumber = '', subject, message } = body;
      if (!customerName || !customerEmail || !customerPhone || !subject || !message) {
        return json(400, { error: 'All required complaint fields must be filled.' });
      }
      const ticketNumber = 'CMP-' + Math.floor(100000 + Math.random() * 900000);
      const r = await db.execute({
        sql: `INSERT INTO complaints (ticket_number, customer_name, customer_email, customer_phone, order_number, subject, message, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'Open')`,
        args: [ticketNumber, customerName, customerEmail, customerPhone, orderNumber, subject, message]
      });
      return json(201, { complaint: { _id: String(r.lastInsertRowid), ticketNumber } });
    }

    // ==================== ADMIN AUTH ROUTES ====================
    if (method === 'GET' && path === '/admin/status') {
      const rs = await db.execute('SELECT COUNT(*) as cnt FROM admin');
      return json(200, { registered: Number(rs.rows[0].cnt) > 0 });
    }

    if (method === 'POST' && path === '/admin/signup') {
      const rs = await db.execute('SELECT COUNT(*) as cnt FROM admin');
      if (Number(rs.rows[0].cnt) > 0) {
        return json(403, { error: 'Owner account is already registered. Signup is permanently locked.' });
      }
      const { name, username, email, password } = body;
      if (!name || !username || !email || !password || password.length < 4) {
        return json(400, { error: 'Please fill all fields (password min 4 chars).' });
      }
      const hash = await hashPassword(password);
      await db.execute({
        sql: `INSERT INTO admin (singleton_key, name, username, email, password_hash) VALUES ('OWNER', ?, ?, ?, ?)`,
        args: [name, username.toLowerCase(), email.toLowerCase(), hash]
      });
      const token = await signJwt({ role: 'admin', username: username.toLowerCase(), name }, jwtSecret);
      return json(201, { token, admin: { name, username: username.toLowerCase(), email: email.toLowerCase() } });
    }

    if (method === 'POST' && path === '/admin/login') {
      const { username, password } = body;
      if (!username || !password) return json(400, { error: 'Username and password required.' });
      const u = username.trim().toLowerCase();
      const rs = await db.execute({
        sql: 'SELECT * FROM admin WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1',
        args: [u, u]
      });
      if (!rs.rows.length) return json(401, { error: 'Invalid username or password.' });
      const admin = rs.rows[0];
      const ok = await verifyPassword(password, admin.password_hash);
      if (!ok) return json(401, { error: 'Invalid username or password.' });
      const token = await signJwt({ role: 'admin', username: admin.username, name: admin.name }, jwtSecret);
      return json(200, { token, admin: { name: admin.name, username: admin.username, email: admin.email } });
    }

    // ==================== PROTECTED ADMIN ROUTES ====================
    const authHeader = request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return json(401, { error: 'Invalid session. Please login again.' });
    }
    const adminUser = await verifyJwt(authHeader.slice(7).trim(), jwtSecret);
    if (!adminUser) {
      return json(401, { error: 'Invalid session. Please login again.' });
    }

    if (method === 'GET' && path === '/admin/dashboard') {
      const [prodRs, ordRs, itemRs, revRs, cmpRs] = await Promise.all([
        db.execute('SELECT * FROM products ORDER BY id DESC'),
        db.execute('SELECT * FROM orders ORDER BY id DESC'),
        db.execute('SELECT * FROM order_items ORDER BY id ASC'),
        db.execute('SELECT * FROM reviews ORDER BY id DESC'),
        db.execute('SELECT * FROM complaints ORDER BY id DESC')
      ]);
      const itemsByOrder = {};
      for (const it of itemRs.rows) {
        const oid = String(it.order_id);
        if (!itemsByOrder[oid]) itemsByOrder[oid] = [];
        itemsByOrder[oid].push({
          name: it.name,
          price: Number(it.price),
          qty: Number(it.qty),
          lineTotal: Number(it.line_total)
        });
      }
      const orders = ordRs.rows.map(o => ({
        _id: String(o.id),
        orderNumber: o.order_number,
        customerName: o.customer_name,
        customerEmail: o.customer_email,
        customerPhone: o.customer_phone,
        customerAddress: o.customer_address,
        customerCity: o.customer_city,
        paymentMethod: o.payment_method,
        status: o.status,
        total: Number(o.total),
        createdAt: o.created_at,
        items: itemsByOrder[String(o.id)] || []
      }));
      return json(200, {
        products: prodRs.rows.map(mapProduct),
        orders,
        reviews: revRs.rows.map(mapReview),
        complaints: cmpRs.rows.map(mapComplaint)
      });
    }

    if (method === 'POST' && path === '/admin/products') {
      const { name, category, price, stock = 10, imageUrl = '', description = '' } = body;
      if (!name || !category || !price) return json(400, { error: 'Name, category, and price are required.' });
      const r = await db.execute({
        sql: `INSERT INTO products (name, category, price, stock, image_url, description) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [name, category, Number(price), Number(stock), imageUrl, description]
      });
      return json(201, { _id: String(r.lastInsertRowid) });
    }

    const prodMatch = path.match(/^\/admin\/products\/(\d+)$/);
    if (prodMatch && method === 'PUT') {
      const id = Number(prodMatch[1]);
      const { name, category, price, stock = 10, imageUrl = '', description = '' } = body;
      await db.execute({
        sql: `UPDATE products SET name = ?, category = ?, price = ?, stock = ?, image_url = ?, description = ? WHERE id = ?`,
        args: [name, category, Number(price), Number(stock), imageUrl, description, id]
      });
      return json(200, { ok: true });
    }
    if (prodMatch && method === 'DELETE') {
      await db.execute({ sql: 'DELETE FROM products WHERE id = ?', args: [Number(prodMatch[1])] });
      return json(200, { ok: true });
    }

    const ordMatch = path.match(/^\/admin\/orders\/(\d+)\/status$/);
    if (ordMatch && method === 'PATCH') {
      await db.execute({ sql: 'UPDATE orders SET status = ? WHERE id = ?', args: [body.status, Number(ordMatch[1])] });
      return json(200, { ok: true });
    }

    const cmpMatch = path.match(/^\/admin\/complaints\/(\d+)$/);
    if (cmpMatch && method === 'PATCH') {
      await db.execute({ sql: "UPDATE complaints SET status = 'Resolved' WHERE id = ?", args: [Number(cmpMatch[1])] });
      return json(200, { ok: true });
    }
    if (cmpMatch && method === 'DELETE') {
      await db.execute({ sql: 'DELETE FROM complaints WHERE id = ?', args: [Number(cmpMatch[1])] });
      return json(200, { ok: true });
    }

    const revMatch = path.match(/^\/admin\/reviews\/(\d+)$/);
    if (revMatch && method === 'DELETE') {
      await db.execute({ sql: 'DELETE FROM reviews WHERE id = ?', args: [Number(revMatch[1])] });
      return json(200, { ok: true });
    }

    return json(404, { error: `Route not found: ${method} ${path}` });
  } catch (err) {
    return json(500, { error: err.message || 'Internal Server Error' });
  }
}
