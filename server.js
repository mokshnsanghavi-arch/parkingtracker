const express = require('express');
const Database = require('better-sqlite3');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ── Database setup ────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'parking.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    name     TEXT NOT NULL,
    phone    TEXT NOT NULL UNIQUE,
    vehicle  TEXT NOT NULL,
    pass     TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS slots (
    id     INTEGER PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'avail',
    type   TEXT
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id TEXT NOT NULL,
    user_name  TEXT NOT NULL,
    phone      TEXT NOT NULL,
    slot_id    INTEGER NOT NULL,
    type       TEXT NOT NULL,
    duration   INTEGER NOT NULL,
    cost       INTEGER NOT NULL,
    date       TEXT NOT NULL
  );
`);

// Seed 20 slots if the table is empty
const slotCount = db.prepare('SELECT COUNT(*) AS c FROM slots').get().c;
if (slotCount === 0) {
  const insert = db.prepare('INSERT INTO slots (id, status, type) VALUES (?, ?, ?)');
  const seed = db.transaction(() => {
    const initial = [
      { id:1,  status:'avail', type:null },
      { id:2,  status:'occup', type:'Car'  },
      { id:3,  status:'avail', type:null },
      { id:4,  status:'occup', type:'Bike' },
      { id:5,  status:'avail', type:null },
      { id:6,  status:'avail', type:null },
      { id:7,  status:'occup', type:'Car'  },
      { id:8,  status:'avail', type:null },
      { id:9,  status:'occup', type:'Car'  },
      { id:10, status:'avail', type:null },
      { id:11, status:'avail', type:null },
      { id:12, status:'occup', type:'Bike' },
      { id:13, status:'avail', type:null },
      { id:14, status:'avail', type:null },
      { id:15, status:'occup', type:'Car'  },
      { id:16, status:'avail', type:null },
      { id:17, status:'avail', type:null },
      { id:18, status:'avail', type:null },
      { id:19, status:'occup', type:'Bike' },
      { id:20, status:'avail', type:null },
    ];
    for (const s of initial) insert.run(s.id, s.status, s.type);
  });
  seed();
}

// ── Auth endpoints ────────────────────────────────────────────

// POST /api/register
app.post('/api/register', (req, res) => {
  const { name, phone, vehicle, pass } = req.body;
  if (!name || !phone || !vehicle || !pass) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  if (!/^\d{10}$/.test(phone)) {
    return res.status(400).json({ error: 'Enter a valid 10-digit phone number' });
  }
  if (pass.length < 4) {
    return res.status(400).json({ error: 'Password must be at least 4 characters' });
  }
  try {
    db.prepare('INSERT INTO users (name, phone, vehicle, pass) VALUES (?, ?, ?, ?)')
      .run(name, phone, vehicle.toUpperCase(), pass);
    res.json({ ok: true });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Phone already registered. Please login.' });
    }
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/login
app.post('/api/login', (req, res) => {
  const { phone, pass } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (!user) return res.status(401).json({ error: 'Phone number not registered' });
  if (user.pass !== pass) return res.status(401).json({ error: 'Wrong password' });
  res.json({ ok: true, name: user.name, phone: user.phone });
});

// ── Slots endpoints ───────────────────────────────────────────

// GET /api/slots
app.get('/api/slots', (req, res) => {
  const slots = db.prepare('SELECT * FROM slots ORDER BY id').all();
  res.json(slots);
});

// POST /api/book
app.post('/api/book', (req, res) => {
  const { phone, userName, slotId, type, duration } = req.body;
  const rates = { Car: 20, Bike: 10 };
  const cost = duration * (rates[type] || 20);

  const slot = db.prepare('SELECT * FROM slots WHERE id = ?').get(slotId);
  if (!slot) return res.status(404).json({ error: 'Slot not found' });
  if (slot.status !== 'avail') return res.status(409).json({ error: 'Slot already taken' });

  const bookingId = 'BK' + Date.now().toString(36).toUpperCase();
  const date = new Date().toISOString();

  const book = db.transaction(() => {
    db.prepare('UPDATE slots SET status = ?, type = ? WHERE id = ?').run('occup', type, slotId);
    db.prepare(`
      INSERT INTO bookings (booking_id, user_name, phone, slot_id, type, duration, cost, date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(bookingId, userName, phone, slotId, type, duration, cost, date);
  });
  book();

  res.json({ ok: true, bookingId, cost });
});

// ── Admin endpoints ───────────────────────────────────────────

// GET /api/admin/bookings
app.get('/api/admin/bookings', (req, res) => {
  const bookings = db.prepare('SELECT * FROM bookings ORDER BY id DESC').all();
  res.json(bookings);
});

// POST /api/admin/toggle-slot
app.post('/api/admin/toggle-slot', (req, res) => {
  const { slotId } = req.body;
  const slot = db.prepare('SELECT * FROM slots WHERE id = ?').get(slotId);
  if (!slot) return res.status(404).json({ error: 'Slot not found' });

  if (slot.status === 'avail') {
    db.prepare('UPDATE slots SET status = ?, type = ? WHERE id = ?').run('occup', 'Car', slotId);
  } else {
    db.prepare('UPDATE slots SET status = ?, type = ? WHERE id = ?').run('avail', null, slotId);
  }
  res.json({ ok: true });
});

// POST /api/admin/free-all
app.post('/api/admin/free-all', (req, res) => {
  db.prepare('UPDATE slots SET status = ?, type = ?').run('avail', null);
  res.json({ ok: true });
});

// Serve index.html for root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`SmartPark server running at http://localhost:${PORT}`);
});
