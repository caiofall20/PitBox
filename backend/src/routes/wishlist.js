import { Router } from 'express';
import { q } from '../db.js';
const r = Router();
r.get('/', async (req, res) => res.json(await q('SELECT * FROM wishlist WHERE user_id=$1 ORDER BY created_at DESC', [req.user.id])));
r.post('/', async (req, res) => {
  const d = req.body || {};
  const str = (v, max = 120) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null);
  const model = str(d.model), brand = str(d.brand, 60) || '';
  if (!model) return res.status(400).json({ error: 'Informe o modelo' });
  if ((await q('SELECT 1 FROM wishlist WHERE user_id=$1 AND lower(brand)=lower($2) AND lower(model)=lower($3)', [req.user.id, brand, model])).length) return res.status(409).json({ error: 'Já está nos seus desejos' });
  const [w] = await q('INSERT INTO wishlist (user_id, brand, model, year, series, scale) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [req.user.id, brand, model, str(d.year, 10), str(d.series), str(d.scale, 20)]); res.status(201).json(w);
});
r.delete('/:id', async (req, res) => { await q('DELETE FROM wishlist WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]); res.sendStatus(204); });
export default r;
